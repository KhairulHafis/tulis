import { Worker } from "node:worker_threads";
import { afterEach, describe, expect, it } from "vitest";
import { countSpellings } from "./count-spellings.js";
import { prepareDoc } from "../prepare/prepare-doc.js";
import {
  createSpellingCounter,
  createSpellingCounterWith,
  type SpellingCounter,
} from "./spelling-counter.js";

const open: SpellingCounter[] = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((counter) => counter.close()));
});

function fakeWorker(body: string): () => Worker {
  const prefix = `const { parentPort } = require("node:worker_threads");\n`;
  return () => new Worker(prefix + body, { eval: true });
}

const ANSWERS = `
  parentPort.postMessage({ type: "ready" });
  parentPort.on("message", (m) => {
    parentPort.postMessage({ type: "result", id: m.id,
      result: { kind: "counted", spellings: { spellings: [], truncated: false } } });
  });
`;

describe("createSpellingCounter", () => {
  // The real worker takes about a second to load, so this test gets 60 seconds.
  it(
    "counts a doc like countSpellings and reports a skipped doc",
    { timeout: 60_000 },
    async () => {
      const counter = createSpellingCounter();
      open.push(counter);
      const text = "Set up the setup.\n";
      const doc = prepareDoc(text, "markdown");
      if (doc.kind !== "prepared") throw new Error("not prepared");
      expect(await counter.count(text, "markdown")).toEqual({
        kind: "counted",
        spellings: countSpellings(doc),
      });
      expect(await counter.count("<div", "mdx")).toEqual({
        kind: "skipped",
        reason: "invalid-mdx",
      });
    },
  );

  it("closes twice and rejects count after close", async () => {
    const counter = createSpellingCounterWith({
      timeLimitMs: 2000,
      startUpLimitMs: 5000,
      startWorker: fakeWorker(ANSWERS),
    });
    await counter.count("Text.\n", "markdown");
    await counter.close();
    await counter.close();
    await expect(counter.count("Text.\n", "markdown")).rejects.toThrow(
      /closed/,
    );
  });
});

describe("spelling counter worker failures", () => {
  it("gives time-limit for a slow doc, then the next doc works", async () => {
    let starts = 0;
    const silent = fakeWorker(`
      parentPort.postMessage({ type: "ready" });
      parentPort.on("message", () => {});
    `);
    const answering = fakeWorker(ANSWERS);
    const counter = createSpellingCounterWith({
      timeLimitMs: 100,
      startUpLimitMs: 5000,
      startWorker: () => {
        starts += 1;
        return starts === 1 ? silent() : answering();
      },
    });
    open.push(counter);
    expect(await counter.count("Text.\n", "markdown")).toEqual({
      kind: "skipped",
      reason: "time-limit",
    });
    expect(await counter.count("Next.\n", "markdown")).toMatchObject({
      kind: "counted",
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
    const counter = createSpellingCounterWith({
      timeLimitMs: 2000,
      startUpLimitMs: 5000,
      startWorker: () => {
        starts += 1;
        return starts === 1 ? crashing() : answering();
      },
    });
    open.push(counter);
    expect(await counter.count("Text.\n", "markdown")).toEqual({
      kind: "skipped",
      reason: "preparation-error",
    });
    expect(await counter.count("Next.\n", "markdown")).toMatchObject({
      kind: "counted",
    });
  });

  it("ignores an answer of the wrong shape, so the doc times out", async () => {
    const counter = createSpellingCounterWith({
      timeLimitMs: 300,
      startUpLimitMs: 5000,
      startWorker: fakeWorker(`
        parentPort.postMessage({ type: "ready" });
        parentPort.on("message", (m) => {
          parentPort.postMessage({ type: "result", id: m.id,
            result: { kind: "counted", spellings: 5 } });
        });
      `),
    });
    open.push(counter);
    expect(await counter.count("Text.\n", "markdown")).toEqual({
      kind: "skipped",
      reason: "time-limit",
    });
  });
});
