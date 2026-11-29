import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { CacheError } from "../cache/cache-error.js";
import { createCacheKey } from "../cache/cache-key.js";
import { findCacheLocation } from "../cache/cache-location.js";
import { openCache } from "../cache/open-cache.js";
import { readSavedIndex } from "../cache/saved-indexes.js";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import type { TulisConfig } from "../config/config-types.js";
import type { VariantGroup } from "../config/variants-types.js";
import { findGit, type GitExecutable } from "../git/find-git.js";
import { createGitRunner, type GitRunner } from "../git/git-runner.js";
import { buildIndex } from "./build-index.js";
import { parseSavedIndex } from "./saved-index.js";

// Each test indexes a real repo through a worker thread.
const T = 60_000;

const CONFIG: TulisConfig = {
  ...DEFAULT_CONFIG,
  include: ["docs/**/*.md"],
};
const GROUPS: VariantGroup[] = [
  {
    id: "sign-in",
    kind: "synonym",
    variants: ["sign in", "log in"],
    source: "team",
  },
];
const FILES = {
  "docs/a.md": "# Alpha guide\n\nYou log in with Kubernetes.\n",
  "docs/b.md": "# Bravo guide\n\nYou log in with Kubernetes.\n",
};

let git: GitExecutable;
let repos: TestRepo[] = [];
let outsides: string[] = [];

beforeAll(async () => {
  git = await findGit();
});

afterEach(() => {
  for (const repo of repos) repo.cleanup();
  for (const outside of outsides) rmSync(outside, { recursive: true });
  repos = [];
  outsides = [];
});

async function makeRepo(): Promise<{
  repo: TestRepo;
  runner: GitRunner;
  commit: string;
}> {
  const repo = await createTestRepo();
  repos.push(repo);
  const commit = await repo.commit({ message: "docs", files: FILES });
  return { repo, runner: createGitRunner(git, repo.dir), commit };
}

function run(runner: GitRunner) {
  return buildIndex({ runner, config: CONFIG, groups: GROUPS, workers: 1 });
}

function indexFile(repo: TestRepo, commit: string): string {
  return join(repo.dir, ".git", "tulis", "cache", "indexes", `${commit}.json`);
}

async function readIndex(runner: GitRunner, commit: string) {
  const cache = await openCache(
    await findCacheLocation(runner),
    createCacheKey(GROUPS),
  );
  return readSavedIndex(cache, commit, parseSavedIndex);
}

interface SavedFile {
  commit: string;
  data: { docs: { path: string }[] };
}

describe("saved indexes are not trusted", () => {
  it(
    "refuses a link at the indexes folder and writes nothing through it",
    { timeout: T },
    async () => {
      const { repo, runner } = await makeRepo();
      await run(runner);
      const folder = join(repo.dir, ".git", "tulis", "cache", "indexes");
      rmSync(folder, { recursive: true });
      const outside = mkdtempSync(join(tmpdir(), "tulis-outside-"));
      outsides.push(outside);
      // A junction needs no admin rights on Windows.
      symlinkSync(outside, folder, "junction");

      await expect(run(runner)).rejects.toBeInstanceOf(CacheError);
      expect(readdirSync(outside)).toEqual([]);

      // Control: a plain write through the same link lands outside.
      writeFileSync(join(folder, "plain.txt"), "x");
      expect(readdirSync(outside)).toEqual(["plain.txt"]);
    },
  );

  it(
    "reads a saved index that names another commit as not found",
    { timeout: T },
    async () => {
      const { repo, runner, commit } = await makeRepo();
      const first = await run(runner);
      const file = indexFile(repo, commit);
      const saved = JSON.parse(readFileSync(file, "utf8")) as SavedFile;
      saved.commit = "f".repeat(40);
      writeFileSync(file, JSON.stringify(saved));

      const read = await readIndex(runner, commit);
      expect(read.kind).toBe("bad");
      const second = await run(runner);
      expect(second.freshness).not.toBe("unchanged");
      expect(second.docs).toEqual(first.docs);
    },
  );

  it(
    "reads a saved index with a doc path outside the rules as not found",
    { timeout: T },
    async () => {
      const { repo, runner, commit } = await makeRepo();
      await run(runner);
      const file = indexFile(repo, commit);
      const saved = JSON.parse(readFileSync(file, "utf8")) as SavedFile;
      const first = saved.data.docs[0];
      expect(first).toBeDefined();
      if (first !== undefined) first.path = "../x.md";
      writeFileSync(file, JSON.stringify(saved));

      expect((await readIndex(runner, commit)).kind).toBe("bad");
      const second = await run(runner);
      expect(second.freshness).not.toBe("unchanged");
      expect(second.docs.map((d) => d.path)).toEqual([
        "docs/a.md",
        "docs/b.md",
      ]);
      // The bad file was replaced by a good one.
      expect(existsSync(file)).toBe(true);
      expect((await readIndex(runner, commit)).kind).toBe("found");
    },
  );
});
