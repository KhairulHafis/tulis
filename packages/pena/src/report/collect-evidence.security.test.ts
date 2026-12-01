import {
  copyFileSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import type { TulisConfig } from "../config/config-types.js";
import type { VariantGroup } from "../config/variants-types.js";
import { findGit, type GitExecutable } from "../git/find-git.js";
import { createGitRunner, type GitRunner } from "../git/git-runner.js";
import { buildIndex, type BuiltIndex } from "../indexer/build-index.js";
import { collectEvidence } from "./collect-evidence.js";
import type { EvidenceRequest } from "./report-model.js";

// Each test indexes a real repo through a worker thread; give it 60 seconds.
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

const REQUEST: EvidenceRequest = {
  scope: { kind: "repo" },
  dimension: "term.sign-in",
  value: "log in",
};

const SECRET = "Zebra sentence that must never be copied";

const FILES = {
  "docs/a.md": `# Alpha doc\n\nYou log in first. ${SECRET}.\n`,
  "docs/b.md": "# Beta doc\n\nYou log in later.\n",
  "docs/c.md": "# Gamma doc\n\nYou log in again.\n",
};

let git: GitExecutable;
const repos: TestRepo[] = [];

interface Setup {
  readonly repo: TestRepo;
  readonly runner: GitRunner;
  readonly index: BuiltIndex;
}

async function setup(): Promise<Setup> {
  const repo = await createTestRepo();
  repos.push(repo);
  await repo.commit({ message: "docs", files: FILES });
  const runner = createGitRunner(git, repo.dir);
  const index = await buildIndex({
    runner,
    config: CONFIG,
    groups: GROUPS,
    workers: 1,
  });
  return { repo, runner, index };
}

// Indexing costs about two seconds per repo (worker start-up), so the damage
// tests share one repo and put each entry back after the test.
let shared: Setup;
let backups: { readonly file: string; readonly bytes: Buffer }[] = [];

beforeAll(async () => {
  git = await findGit();
  shared = await setup();
}, T);

afterEach(() => {
  for (const { file, bytes } of backups) writeFileSync(file, bytes);
  backups = [];
});

afterAll(() => {
  for (const repo of repos) repo.cleanup();
});

/** Remembers an entry file so afterEach can restore it. */
function backUp(file: string): string {
  backups.push({ file, bytes: readFileSync(file) });
  return file;
}

function entryFile(repo: TestRepo, blobId: string): string {
  return join(
    repo.dir,
    ".git",
    "tulis",
    "cache",
    "blobs",
    blobId.slice(0, 2),
    `${blobId}.json`,
  );
}

function blobOf(index: BuiltIndex, path: string): string {
  const doc = index.docs.find((d) => d.path === path);
  if (doc === undefined) throw new Error(`no doc ${path}`);
  return doc.blobId;
}

async function collect(
  { runner, index }: Setup,
  groups: readonly VariantGroup[] = GROUPS,
) {
  const evidence = await collectEvidence({
    runner,
    groups,
    index,
    requests: [REQUEST],
  });
  return { files: evidence.get(REQUEST).map((p) => p.file), evidence };
}

describe("damaged cache entries", () => {
  it(
    "control: undamaged entries give a pointer for every doc",
    { timeout: T },
    async () => {
      const s = shared;
      const { files, evidence } = await collect(s);
      expect(files).toEqual(["docs/a.md", "docs/b.md", "docs/c.md"]);
      expect(evidence.unavailableDocs).toBe(0);
    },
  );

  it("counts a deleted entry as unavailable", { timeout: T }, async () => {
    const s = shared;
    rmSync(backUp(entryFile(s.repo, blobOf(s.index, "docs/b.md"))));
    const { files, evidence } = await collect(s);
    expect(files).toEqual(["docs/a.md", "docs/c.md"]);
    expect(evidence.unavailableDocs).toBe(1);
  });

  it("counts a truncated entry as unavailable", { timeout: T }, async () => {
    const s = shared;
    truncateSync(backUp(entryFile(s.repo, blobOf(s.index, "docs/b.md"))), 20);
    const { files, evidence } = await collect(s);
    expect(files).toEqual(["docs/a.md", "docs/c.md"]);
    expect(evidence.unavailableDocs).toBe(1);
  });

  it(
    "counts an entry swapped for another blob's as unavailable",
    { timeout: T },
    async () => {
      const s = shared;
      // b's entry now holds a's analysis, which also has the value.
      copyFileSync(
        entryFile(s.repo, blobOf(s.index, "docs/a.md")),
        backUp(entryFile(s.repo, blobOf(s.index, "docs/b.md"))),
      );
      const { files, evidence } = await collect(s);
      expect(files).toEqual(["docs/a.md", "docs/c.md"]);
      expect(evidence.unavailableDocs).toBe(1);
    },
  );

  it(
    "gives nothing and counts every analysed path when the cache key changed",
    { timeout: T },
    async () => {
      const s = await setup();
      const other: VariantGroup[] = [
        {
          id: "other",
          kind: "synonym",
          variants: ["a b", "c d"],
          source: "team",
        },
      ];
      const { files, evidence } = await collect(s, other);
      expect(files).toEqual([]);
      expect(evidence.unavailableDocs).toBe(3);
    },
  );
});

describe("what the result holds", () => {
  it("holds only file and line, never doc text", { timeout: T }, async () => {
    const s = shared;
    // Control: the stored entry really holds the text.
    const raw = readFileSync(
      entryFile(s.repo, blobOf(s.index, "docs/a.md")),
      "utf8",
    );
    expect(raw).toContain("Zebra");
    const { evidence } = await collect(s);
    const pointers = evidence.get(REQUEST);
    expect(pointers.length).toBe(3);
    for (const pointer of pointers) {
      expect(Object.keys(pointer).sort()).toEqual(["file", "line"]);
    }
    expect(JSON.stringify(pointers)).not.toContain("Zebra");
    expect(JSON.stringify(pointers)).not.toContain("log in");
    expect(Object.keys(evidence).sort()).toEqual([
      "get",
      "getSpelling",
      "unavailableDocs",
    ]);
  });
});
