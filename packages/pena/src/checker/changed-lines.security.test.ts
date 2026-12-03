import { describe, expect, it } from "vitest";
import { DEFAULT_MAX_FILE_SIZE } from "../config/file-size.js";
import type { GitRunner } from "../git/git-runner.js";
import { SafePathError } from "../paths/safe-path.js";
import { changedLineNumbers, findChangedLines } from "./changed-lines.js";

/** A runner that fails the test if git is asked to do anything. */
const NEVER_RUNS: GitRunner = {
  git: { path: "/unused/git", version: { major: 2, minor: 50, patch: 0 } },
  repoDir: "/unused",
  run: () => {
    throw new Error("git must not run for a bad path");
  },
  start: () => {
    throw new Error("git must not start for a bad path");
  },
};

const BAD_PATHS: readonly [string, string][] = [
  ["a parent segment", "../a.md"],
  ["an absolute path", "/a.md"],
  ["an empty segment", "a//b.md"],
  ["a backslash", "a\\b.md"],
  ["a control character", `a${String.fromCodePoint(1)}b.md`],
];

describe("findChangedLines path check", () => {
  it.each(BAD_PATHS)("refuses %s before git runs", async (_name, path) => {
    await expect(
      findChangedLines({
        runner: NEVER_RUNS,
        prodCommit: "a".repeat(40),
        path,
        text: "x\n",
        maxFileSize: DEFAULT_MAX_FILE_SIZE,
      }),
    ).rejects.toBeInstanceOf(SafePathError);
  });
});

describe("changedLineNumbers limit", () => {
  it("gives up quickly on two completely different files at the default size", () => {
    const base = "a\n".repeat(DEFAULT_MAX_FILE_SIZE / 2);
    const page = "b\n".repeat(DEFAULT_MAX_FILE_SIZE / 2);
    const started = performance.now();
    const result = changedLineNumbers(base, page);
    const elapsed = performance.now() - started;
    expect(result).toBeUndefined();
    // About 150 ms on a Mac; ten times that for slower CI machines.
    expect(elapsed).toBeLessThan(2000);
  });
});
