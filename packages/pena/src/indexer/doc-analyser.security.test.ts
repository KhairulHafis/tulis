import { Worker } from "node:worker_threads";
import { afterEach, describe, expect, it } from "vitest";
import { createDocAnalyserWith, type DocAnalyser } from "./doc-analyser.js";

const open: DocAnalyser[] = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((analyser) => analyser.close()));
});

const SKIPPED_REPLY = `
  parentPort.postMessage({ type: "result", id: m.id,
    result: { kind: "skipped", syntax: m.syntax, reason: "non-english",
      message: undefined, line: undefined, column: undefined } });
`;

function fakeWorker(body: string): () => Worker {
  const prefix = `const { parentPort } = require("node:worker_threads");\n`;
  return () => new Worker(prefix + body, { eval: true });
}

function analyserWith(
  startWorker: () => Worker,
  limits: { timeLimitMs?: number; startUpLimitMs?: number } = {},
): DocAnalyser {
  const analyser = createDocAnalyserWith({
    timeLimitMs: limits.timeLimitMs ?? 2000,
    startUpLimitMs: limits.startUpLimitMs ?? 5000,
    startWorker,
  });
  open.push(analyser);
  return analyser;
}

const ANSWERS = `
  parentPort.postMessage({ type: "ready" });
  parentPort.on("message", (m) => { ${SKIPPED_REPLY} });
`;

describe("worker failures", () => {
  it("gives time-limit for a slow doc, then the next doc works", async () => {
    let starts = 0;
    const silent = fakeWorker(`
      parentPort.postMessage({ type: "ready" });
      parentPort.on("message", () => {});
    `);
    const answering = fakeWorker(ANSWERS);
    const analyser = analyserWith(
      () => {
        starts += 1;
        return starts === 1 ? silent() : answering();
      },
      { timeLimitMs: 100 },
    );
    expect(await analyser.analyse("Secret.\n", "mdx")).toEqual({
      kind: "skipped",
      syntax: "mdx",
      reason: "time-limit",
      message: undefined,
      line: undefined,
      column: undefined,
    });
    expect(await analyser.analyse("Next.\n", "markdown")).toMatchObject({
      reason: "non-english",
    });
    expect(starts).toBe(2);
  });

  it("gives preparation-error when the worker crashes, then recovers", async () => {
    let starts = 0;
    const crashing = fakeWorker(`
      parentPort.postMessage({ type: "ready" });
      parentPort.on("message", () => { process.exit(1); });
    `);
    const answering = fakeWorker(ANSWERS);
    const analyser = analyserWith(() => {
      starts += 1;
      return starts === 1 ? crashing() : answering();
    });
    expect(await analyser.analyse("Secret.\n", "markdown")).toEqual({
      kind: "skipped",
      syntax: "markdown",
      reason: "preparation-error",
      message: undefined,
      line: undefined,
      column: undefined,
    });
    expect(await analyser.analyse("Next.\n", "mdx")).toMatchObject({
      reason: "non-english",
      syntax: "mdx",
    });
  });

  it("rejects with the start-up error when the worker never becomes ready", async () => {
    const analyser = analyserWith(fakeWorker(`setInterval(() => {}, 1000);`), {
      startUpLimitMs: 150,
    });
    await expect(analyser.analyse("Secret.\n", "markdown")).rejects.toThrow(
      "The analysis worker could not start.",
    );
  });
});

describe("worker data", () => {
  it.each([
    ["an invalid group", { groups: [{ id: "x", kind: "nope" }] }],
    ["no group list", {}],
    ["invalid product names", { groups: [], productNames: [1] }],
  ])("fails to start with %s", async (_name, workerData) => {
    const analyser = analyserWith(
      () =>
        new Worker(new URL("./analysis-worker.js", import.meta.url), {
          workerData,
        }),
      { startUpLimitMs: 20_000 },
    );
    await expect(analyser.analyse("Text.\n", "markdown")).rejects.toThrow(
      "The analysis worker could not start.",
    );
  });
});

describe("untrusted messages", () => {
  it("ignores malformed result messages", async () => {
    const analyser = analyserWith(
      fakeWorker(`
        parentPort.postMessage({ type: "ready" });
        parentPort.on("message", (m) => {
          parentPort.postMessage({ type: "result", id: m.id, result: "nope" });
          parentPort.postMessage({ type: "result", id: m.id, result: { kind: "prepared" } });
          parentPort.postMessage({ type: "result", id: m.id + 1000,
            result: { kind: "analysed" } });
          parentPort.postMessage({ type: "result", result: { kind: "analysed" } });
          parentPort.postMessage(null);
          parentPort.postMessage("text");
          ${SKIPPED_REPLY}
        });
      `),
    );
    expect(await analyser.analyse("Text.\n", "markdown")).toEqual({
      kind: "skipped",
      syntax: "markdown",
      reason: "non-english",
      message: undefined,
      line: undefined,
      column: undefined,
    });
  });
});
