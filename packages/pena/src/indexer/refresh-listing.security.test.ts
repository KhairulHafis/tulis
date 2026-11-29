import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import { diffTrees, parseDiffTree } from "../git/diff-tree.js";
import { findGit, type GitExecutable } from "../git/find-git.js";
import { createGitRunner } from "../git/git-runner.js";
import { refreshListing } from "./refresh-listing.js";

const T = 30_000;
const ZERO = "0".repeat(40);
const ID = "a".repeat(40);

function rec(newMode: string, path: string): string {
  return `:000000 ${newMode} ${ZERO} ${ID} A\0${path}\0`;
}

let git: GitExecutable;
const repos: TestRepo[] = [];

beforeAll(async () => {
  git = await findGit();
});

afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.cleanup();
  }
});

describe("refreshListing with untrusted paths", () => {
  it("never makes a doc of an unsafe path, and warns instead", () => {
    const diff = parseDiffTree(
      rec("100644", "a/../b.md") +
        rec("100644", "x\\y.md") +
        rec("100644", ".GIT/c.md") +
        rec("100644", "ok.md"),
    );
    const result = refreshListing(
      { files: new Map(), warnings: [] },
      diff,
      DEFAULT_CONFIG,
    );
    expect(result.docs.map((d) => d.path)).toEqual(["ok.md"]);
    expect(result.warnings.map((w) => [w.kind, w.path])).toEqual([
      ["skipped-entry", ".GIT/c.md"],
      ["skipped-entry", "a/../b.md"],
      ["skipped-entry", "x\\y.md"],
    ]);
  });

  it("treats odd names as plain data", () => {
    const names = [
      "__proto__.md",
      "constructor.md",
      "line\nbreak.md",
      `${String.fromCodePoint(0x202e)}rtl.md`,
    ];
    const diff = parseDiffTree(names.map((n) => rec("100644", n)).join(""));
    const result = refreshListing(
      { files: new Map(), warnings: [] },
      diff,
      DEFAULT_CONFIG,
    );
    expect(result.docs.map((d) => d.path).sort()).toEqual([...names].sort());
    expect(Object.keys(result)).toEqual(["docs", "warnings"]);
  });

  it(
    "ignores a deleted unsafe entry that plain git reports",
    async () => {
      const repo = await createTestRepo();
      repos.push(repo);
      writeFileSync(join(repo.dir, "payload.txt"), "p");
      const blobId = (
        await repo.git(["hash-object", "-w", "--", "payload.txt"])
      ).trim();
      const makeCommit = async (
        names: readonly string[],
        parent?: string,
      ): Promise<string> => {
        const raw = Buffer.from(blobId, "hex");
        const tree = Buffer.concat(
          names.flatMap((n) => [Buffer.from(`100644 ${n}\0`), raw]),
        );
        writeFileSync(join(repo.dir, "tree.bin"), tree);
        const treeId = (
          await repo.git([
            "hash-object",
            "-t",
            "tree",
            "-w",
            "--literally",
            "--",
            "tree.bin",
          ])
        ).trim();
        const args = ["commit-tree", "-m", "raw"];
        if (parent !== undefined) {
          args.push("-p", parent);
        }
        return (await repo.git([...args, treeId])).trim();
      };
      const c1 = await makeCommit([".git", "ok.md"]);
      const c2 = await makeCommit(["ok.md"], c1);

      // Control: plain git reports the deleted entry.
      const plain = await repo.git(["diff-tree", "-r", "--name-only", c1, c2]);
      expect(plain.trim()).toBe(".git");

      const diff = await diffTrees(createGitRunner(git, repo.dir), c1, c2);
      expect(diff.paths).toEqual([".git"]);
      expect(diff.skipped).toEqual([]);
      const result = refreshListing(
        { files: new Map([["ok.md", blobId]]), warnings: [] },
        diff,
        DEFAULT_CONFIG,
      );
      expect(result.docs.map((d) => d.path)).toEqual(["ok.md"]);
      expect(result.warnings).toEqual([]);
    },
    T,
  );
});
