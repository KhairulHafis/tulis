import { afterEach, describe, expect, it } from "vitest";
import type { TestRepo } from "@tulis/testkit";
import { runCli } from "./run-cli.js";
import { capture, repoWithDocs } from "./test-support.js";

const repos: TestRepo[] = [];
afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.cleanup();
  }
});

async function makeRepo(
  count?: number,
  extra?: Readonly<Record<string, string>>,
): Promise<TestRepo> {
  const repo = await repoWithDocs(count, extra);
  repos.push(repo);
  return repo;
}

const SUMMARY_LINE =
  /^Indexed 7 docs from main at [0-9a-f]{7} \(prod as of 3 days ago\) in \d+\.\d s: \d+ read, \d+ reused from the cache, \d+ skipped\.\n$/;

describe("tulis index", () => {
  // Builds a real index in a worker; Ubuntu CI is about 7 times slower.
  it(
    "prints one summary line on stdout and nothing else",
    { timeout: 30_000 },
    async () => {
      const repo = await makeRepo();
      const run = capture(repo.dir);
      expect(await runCli(["index"], run.io)).toBe(0);
      expect(run.stdout()).toMatch(SUMMARY_LINE);
      // A fresh repo has no cache yet, so Pena reports a new cache.
      expect(run.stderr()).toBe(
        "Tulis started a new cache, so every doc is read this time.\n",
      );
      expect(run.stderr()).not.toContain("Reading docs");
    },
  );

  // Builds a real index in a worker; Ubuntu CI is about 7 times slower.
  it(
    "shows progress only on a TTY, and clears it before the summary",
    { timeout: 30_000 },
    async () => {
      const repo = await makeRepo();
      const run = capture(repo.dir, { tty: true });
      expect(await runCli(["index"], run.io)).toBe(0);
      const writes = run.stderrWrites();
      expect(run.stderr()).toContain("Reading docs");
      const progressWrites = writes.filter((text) => text.startsWith("\r"));
      expect(progressWrites[progressWrites.length - 1]).toBe("\r\u001b[K");
      const clearAt = writes.lastIndexOf("\r\u001b[K");
      expect(clearAt).toBeGreaterThan(0);
      expect(writes.slice(clearAt + 1).join("")).not.toContain("\r");
      expect(run.stdout()).toMatch(SUMMARY_LINE);
    },
  );

  // Builds a real index in a worker; Ubuntu CI is about 7 times slower.
  it("works from a folder inside the repo", { timeout: 30_000 }, async () => {
    const repo = await makeRepo();
    const run = capture(`${repo.dir}/docs`);
    expect(await runCli(["index"], run.io)).toBe(0);
    expect(run.stdout()).toMatch(SUMMARY_LINE);
  });
});

describe("tulis report", () => {
  // Builds a real index in a worker; Ubuntu CI is about 7 times slower.
  it(
    "prints Markdown on stdout and the summary last on stderr",
    { timeout: 30_000 },
    async () => {
      const repo = await makeRepo();
      const run = capture(repo.dir);
      expect(await runCli(["report"], run.io)).toBe(0);
      const out = run.stdout();
      expect(out.startsWith("# House style report")).toBe(true);
      expect(out.endsWith("\n")).toBe(true);
      expect(out.endsWith("\n\n")).toBe(false);
      const lines = run.stderr().trimEnd().split("\n");
      expect(lines[lines.length - 1]).toMatch(
        /^Report from 7 docs at main \([0-9a-f]{7}, prod as of 3 days ago\) in \d+\.\d s: /,
      );
      expect(run.stderr()).toContain("Built the index: 7 docs read");
    },
  );

  // Builds a real index in a worker; Ubuntu CI is about 7 times slower.
  it(
    "clears the progress line before the report summary",
    { timeout: 30_000 },
    async () => {
      const repo = await makeRepo();
      const run = capture(repo.dir, { tty: true });
      expect(await runCli(["report"], run.io)).toBe(0);
      const writes = run.stderrWrites();
      expect(run.stderr()).toContain("Reading docs");
      const clearAt = writes.lastIndexOf("\r\u001b[K");
      expect(clearAt).toBeGreaterThan(0);
      expect(writes.slice(clearAt + 1).join("")).not.toContain("\r");
      expect(writes[writes.length - 1]).toContain("Report from 7 docs");
    },
  );

  // Builds a real index in a worker; Ubuntu CI is about 7 times slower.
  it(
    "prints JSON with --format json and keeps stderr out of stdout",
    { timeout: 30_000 },
    async () => {
      const repo = await makeRepo();
      const run = capture(repo.dir);
      expect(await runCli(["report", "--format", "json"], run.io)).toBe(0);
      const parsed: unknown = JSON.parse(run.stdout());
      expect(parsed).toMatchObject({ schemaVersion: 1 });
      expect(parsed).toHaveProperty("prodCommitDate");
      expect(run.stdout()).not.toContain("Report from");
      expect(run.stdout().endsWith("\n")).toBe(true);
      expect(run.stdout().endsWith("\n\n")).toBe(false);
      expect(run.stderr()).toContain("Report from 7 docs");
    },
  );

  // Builds a real index in a worker; Ubuntu CI is about 7 times slower.
  it(
    "prints no refresh line when the index is unchanged",
    { timeout: 30_000 },
    async () => {
      const repo = await makeRepo();
      expect(await runCli(["report"], capture(repo.dir).io)).toBe(0);
      const second = capture(repo.dir);
      expect(await runCli(["report"], second.io)).toBe(0);
      expect(second.stderr()).not.toContain("the index");
      expect(second.stderr().trimEnd().split("\n")).toHaveLength(1);
    },
  );
});
