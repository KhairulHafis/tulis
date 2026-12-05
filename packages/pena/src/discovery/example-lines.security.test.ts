import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { findGit, type GitExecutable } from "../git/find-git.js";
import { createGitRunner } from "../git/git-runner.js";
import { exampleKey, readExampleLines } from "./example-lines.js";

let git: GitExecutable;
let repos: TestRepo[] = [];

beforeAll(async () => {
  git = await findGit();
});

afterEach(() => {
  for (const repo of repos) repo.cleanup();
  repos = [];
});

async function blobIdOf(repo: TestRepo, path: string): Promise<string> {
  return (await repo.git(["rev-parse", `HEAD:${path}`])).trim();
}

describe("readExampleLines against a real repo", () => {
  it("cleans bidi and zero-width characters out of a line", async () => {
    const bidi = String.fromCodePoint(0x202e);
    const zeroWidth = String.fromCodePoint(0x200b);
    const bom = String.fromCodePoint(0xfeff);
    const repo = await createTestRepo();
    repos.push(repo);
    await repo.commit({
      message: "docs",
      files: {
        "docs/a.md": `${bom}Intro\r\nUse${bidi}the${zeroWidth}setup${bom}here\r\n`,
      },
    });
    const runner = createGitRunner(git, repo.dir);
    const blobId = await blobIdOf(repo, "docs/a.md");
    const at = (line: number) => ({
      path: "docs/a.md",
      blobId,
      line,
      column: 1,
    });
    const refs = [at(1), at(2), at(3)];
    const lines = await readExampleLines(runner, refs, 1_000_000);
    expect(lines.get(exampleKey(at(1)))).toBe("Intro Use the setup here");
    expect(lines.get(exampleKey(at(2)))).toBe("Use the setup here");
    expect(lines.has(exampleKey(at(3)))).toBe(false);
  });

  it("gives no entry for a blob over the size limit or not in the repo", async () => {
    const repo = await createTestRepo();
    repos.push(repo);
    await repo.commit({
      message: "docs",
      files: { "docs/a.md": "x".repeat(500) + "\n" },
    });
    const runner = createGitRunner(git, repo.dir);
    const blobId = await blobIdOf(repo, "docs/a.md");
    const absent = "e".repeat(40);
    const present = { path: "docs/a.md", blobId, line: 1, column: 1 };
    const gone = { path: "docs/gone.md", blobId: absent, line: 1, column: 1 };
    expect((await readExampleLines(runner, [present, gone], 100)).size).toBe(0);
    const wide = await readExampleLines(runner, [present, gone], 1000);
    expect([...wide.keys()]).toEqual([exampleKey(present)]);
  });
});
