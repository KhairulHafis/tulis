import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import type { TulisConfig } from "../config/config-types.js";
import { findGit, type GitExecutable } from "../git/find-git.js";
import { createGitRunner, type GitRunner } from "../git/git-runner.js";
import { buildIndex, type BuiltIndex, type IndexStats } from "./build-index.js";

// Each test indexes a real repo through worker threads; Ubuntu CI is slow.
const T = 60_000;

const CONFIG: TulisConfig = {
  ...DEFAULT_CONFIG,
  include: ["docs/**/*.md", "docs/**/*.mdx"],
  maxFileSize: 2000,
  docTypes: { frontmatterKey: "type", rules: [] },
};

const SHARED = "# Shared page\n\nYou log in first.\n";
const SAME_BYTES = "# Same bytes\n\nYou log in again.\n";

const FILES: Readonly<Record<string, string>> = {
  "docs/tasks/a.md": "# Alpha task\n\nRun the alpha job.\n",
  "docs/tasks/b.md": "# Bravo task\n\nRun the bravo job.\n",
  "docs/misc/t.md": "---\ntype: task\n---\n\n# Task page\n\nRun a task.\n",
  "docs/tasks/c1.md": SHARED,
  "docs/tasks/c2.md": SHARED,
  "docs/same.md": SAME_BYTES,
  "docs/same.mdx": SAME_BYTES,
  "docs/big.md": `# Big\n\n${"word ".repeat(1000)}\n`,
};

let git: GitExecutable;
let repos: TestRepo[] = [];

beforeAll(async () => {
  git = await findGit();
});

afterEach(() => {
  for (const repo of repos) repo.cleanup();
  repos = [];
});

async function makeRepo(): Promise<{ repo: TestRepo; runner: GitRunner }> {
  const repo = await createTestRepo();
  repos.push(repo);
  await repo.commit({ message: "docs", files: FILES });
  return { repo, runner: createGitRunner(git, repo.dir) };
}

function run(
  runner: GitRunner,
  refresh: "auto" | "full" = "auto",
): Promise<BuiltIndex> {
  return buildIndex({
    runner,
    config: CONFIG,
    groups: [],
    workers: 1,
    refresh,
  });
}

function accounted(stats: IndexStats): number {
  return (
    stats.analysed +
    stats.fromCache +
    stats.tooLarge +
    stats.missing +
    stats.sameContent
  );
}

describe("merged plural folder types", () => {
  it(
    "shows the merged type in docs, counts and the saved index",
    { timeout: T },
    async () => {
      const { runner } = await makeRepo();
      const first = await run(runner);
      const types = new Map(
        first.docs.map((doc) => [doc.path, doc.docType] as const),
      );
      expect(types.get("docs/tasks/a.md")).toEqual({
        from: "folder",
        type: "task",
      });
      expect(types.get("docs/misc/t.md")).toEqual({
        from: "frontmatter",
        type: "task",
      });
      expect(types.get("docs/same.md")).toEqual({ from: "none" });
      expect([...first.counts.docTypes.keys()]).toEqual(["task"]);
      const task = first.counts.docTypes.get("task");
      expect(task?.docs).toBe(5);
      expect(task?.assignedBy.frontmatter).toBe(1);
      expect(task?.assignedBy.folder).toBe(4);

      // The saved index answers the second run.
      const second = await run(runner);
      expect(second.freshness).toBe("unchanged");
      expect(second.docs).toEqual(first.docs);
      expect(second.counts).toEqual(first.counts);
    },
  );

  it(
    "keeps a plural folder type when no doc has the singular",
    { timeout: T },
    async () => {
      const repo = await createTestRepo();
      repos.push(repo);
      await repo.commit({
        message: "docs",
        files: { "docs/tasks/a.md": "# Alpha task\n\nRun the alpha job.\n" },
      });
      const index = await run(createGitRunner(git, repo.dir));
      expect(index.docs[0]?.docType).toEqual({ from: "folder", type: "tasks" });
      expect([...index.counts.docTypes.keys()]).toEqual(["tasks"]);
    },
  );
});

describe("stats add up", () => {
  it(
    "on a full run, an incremental run and an unchanged run",
    { timeout: T },
    async () => {
      const { repo, runner } = await makeRepo();
      const full = await run(runner);
      expect(full.freshness).toBe("full");
      expect(full.stats).toMatchObject({
        docs: 8,
        blobs: 6,
        analysed: 5,
        fromCache: 0,
        tooLarge: 1,
        sameContent: 2,
      });
      expect(accounted(full.stats)).toBe(full.stats.docs);

      await repo.commit({
        message: "more",
        files: {
          "docs/tasks/d.md": "# Delta task\n\nRun the delta job.\n",
          "docs/tasks/a2.md": FILES["docs/tasks/a.md"] ?? "",
          "docs/big2.md": FILES["docs/big.md"] ?? "",
        },
      });
      const incremental = await run(runner);
      expect(incremental.freshness).toBe("incremental");
      expect(incremental.stats.docs).toBe(11);
      // The new doc, and the blob shared by .md and .mdx, whose entry holds
      // one syntax only, so the other path is analysed again each run.
      expect(incremental.stats.analysed).toBe(2);
      expect(incremental.stats.tooLarge).toBe(2);
      expect(incremental.stats.sameContent).toBe(3);
      expect(accounted(incremental.stats)).toBe(incremental.stats.docs);

      const unchanged = await run(runner);
      expect(unchanged.freshness).toBe("unchanged");
      expect(unchanged.stats.sameContent).toBe(3);
      expect(unchanged.stats.analysed).toBe(0);
      expect(accounted(unchanged.stats)).toBe(unchanged.stats.docs);

      const again = await run(runner, "full");
      expect(accounted(again.stats)).toBe(again.stats.docs);
      expect(again.stats.analysed).toBe(1);
      expect(again.stats.sameContent).toBe(3);
    },
  );
});

describe("stats add up with skipped docs", () => {
  it(
    "counts a skipped doc that shares its content with another path",
    { timeout: T },
    async () => {
      const repo = await createTestRepo();
      repos.push(repo);
      const ja = "---\nlang: ja\n---\n\nText.\n";
      await repo.commit({
        message: "docs",
        files: {
          "docs/a.md": ja,
          "docs/b.md": ja,
          "docs/c.md": "---\nlang: fr\n---\n\nText.\n",
          "docs/d.md": "# Plain\n\nRun the job.\n",
        },
      });
      const runner = createGitRunner(git, repo.dir);
      const full = await run(runner);
      expect(full.stats).toMatchObject({
        docs: 4,
        skipped: 3,
        nonEnglish: 3,
        sameContent: 1,
      });
      expect(accounted(full.stats)).toBe(4);
      const unchanged = await run(runner);
      expect(unchanged.freshness).toBe("unchanged");
      expect(unchanged.stats.sameContent).toBe(1);
      expect(accounted(unchanged.stats)).toBe(4);
    },
  );
});
