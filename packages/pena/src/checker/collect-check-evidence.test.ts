import {
  rmSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { cloneTestRepo, createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import type { TulisConfig } from "../config/config-types.js";
import type { VariantGroup } from "../config/variants-types.js";
import { findGit, type GitExecutable } from "../git/find-git.js";
import { createGitRunner, type GitRunner } from "../git/git-runner.js";
import { buildIndex, type BuiltIndex } from "../indexer/build-index.js";
import { checkPage } from "./check-page.js";
import { collectCheckEvidence } from "./collect-check-evidence.js";
import type { CheckEvidenceRequest, EvidenceLine } from "./evidence-model.js";
import { evidenceRequestsFor } from "./pick-evidence.js";

// Each test indexes a real repo through a worker thread; give it 60 seconds.
const T = 60_000;

const CONFIG: TulisConfig = {
  ...DEFAULT_CONFIG,
  docTypes: { frontmatterKey: "type", rules: [] },
};
const GROUPS: VariantGroup[] = [];
const H2 = "heading.case.h2plus";

let git: GitExecutable;
const repos: TestRepo[] = [];

beforeAll(async () => {
  git = await findGit();
});

afterAll(() => {
  for (const repo of repos) repo.cleanup();
});

/** A doc with a front matter type and one h2; `pad` blank-separated lines come before it. */
function doc(type: string | undefined, h2: string, pad = 0): string {
  const front = type === undefined ? "" : `---\ntype: ${type}\n---\n\n`;
  const filler = "Some text here.\n\n".repeat(pad);
  return `${front}# Title\n\n${filler}## ${h2}\n`;
}

interface Commit {
  readonly day: number;
  readonly files: Readonly<Record<string, string>>;
}

async function makeRepo(commits: readonly Commit[]): Promise<TestRepo> {
  const repo = await createTestRepo();
  repos.push(repo);
  for (const [n, commit] of commits.entries()) {
    await repo.commit({
      message: `c${String(n + 1)}`,
      files: commit.files,
      date: new Date(Date.UTC(2026, 1, commit.day)),
    });
  }
  return repo;
}

async function indexRepo(
  repo: TestRepo,
  runner: GitRunner = createGitRunner(git, repo.dir),
): Promise<{ runner: GitRunner; index: BuiltIndex }> {
  const index = await buildIndex({
    runner,
    config: CONFIG,
    groups: GROUPS,
    workers: 1,
  });
  return { runner, index };
}

/** checkPage on a page text, then the evidence request for the flag on `dimension`. */
function requestFor(
  index: BuiltIndex,
  path: string,
  text: string,
): CheckEvidenceRequest {
  const result = checkPage({
    index,
    config: CONFIG,
    groups: GROUPS,
    path,
    text,
    syntax: "markdown",
  });
  if (result.kind !== "checked") throw new Error("expected checked");
  const request = evidenceRequestsFor(result.outcome).find(
    (r) => r.dimension === H2,
  );
  if (request === undefined) throw new Error("expected an h2 flag");
  return request;
}

function files(lines: readonly EvidenceLine[]): string[] {
  return lines.map((line) => line.file);
}

// Sentence-case prod. Days give the commit dates (higher is newer).
const PAGE = "learn/page.md";
const PAGE_BODY = doc("guide", "Page heading", 1);
const MAIN: readonly Commit[] = [
  { day: 1, files: { "learn/g1.md": doc("guide", "Install agent", 1) } },
  { day: 2, files: { "learn/g2.md": doc("guide", "Upgrade agent", 2) } },
  { day: 3, files: { [PAGE]: PAGE_BODY } },
  { day: 4, files: { "faq/f1.md": doc("ref", "Faq one") } },
  { day: 5, files: { "faq/f2.md": doc("guide", "Faq two", 3) } },
  { day: 6, files: { "ref/r1.md": doc("ref", "Ref one") } },
  { day: 7, files: { "ref/r2.md": doc("ref", "Ref two") } },
  { day: 8, files: { "ref/r3.md": doc("ref", "Ref three", 1) } },
  { day: 9, files: { "faq/f3.md": doc("guide", "Faq three") } },
  // The same bytes as the page, under another path.
  { day: 10, files: { "other/copy.md": PAGE_BODY } },
];

const DRIFT_TYPED = doc("guide", "Plugin Hook Names");
const DRIFT_UNTYPED = doc(undefined, "Plugin Hook Names");

describe("collectCheckEvidence", () => {
  let repo: TestRepo;
  let runner: GitRunner;
  let index: BuiltIndex;
  let typed: CheckEvidenceRequest;
  let untyped: CheckEvidenceRequest;

  beforeAll(async () => {
    repo = await makeRepo(MAIN);
    ({ runner, index } = await indexRepo(repo));
    typed = requestFor(index, PAGE, DRIFT_TYPED);
    untyped = requestFor(index, PAGE, DRIFT_UNTYPED);
  }, T);

  const options = (
    request: CheckEvidenceRequest,
    extra: { runner?: GitRunner; index?: BuiltIndex } = {},
  ): Parameters<typeof collectCheckEvidence>[0] => ({
    runner: extra.runner ?? runner,
    groups: GROUPS,
    index: extra.index ?? index,
    pagePath: PAGE,
    requests: [request],
  });

  it("decides the typed page on doc-type counts and the untyped one on repo counts", () => {
    expect(typed.scope).toEqual({ kind: "doc-type", docType: "guide" });
    expect(untyped.scope).toEqual({
      kind: "repo",
      reason: "doc-type-not-in-prod",
    });
    expect(typed.value).toBe("sentence");
  });

  it(
    "takes only the doc type's docs: same folder first even when older, then the newest",
    { timeout: T },
    async () => {
      const evidence = await collectCheckEvidence(options(typed));
      expect(evidence.get(typed)).toEqual([
        { file: "learn/g2.md", line: 11, text: "Upgrade agent" },
        { file: "learn/g1.md", line: 9, text: "Install agent" },
        { file: "other/copy.md", line: 9, text: "Page heading" },
        { file: "faq/f3.md", line: 7, text: "Faq three" },
        { file: "faq/f2.md", line: 13, text: "Faq two" },
      ]);
      expect(evidence.unavailableDocs).toBe(0);
      expect(evidence.datesStatus).toBe("complete");
    },
  );

  it(
    "takes docs of any type, at most 5, when the check fell back to repo counts",
    { timeout: T },
    async () => {
      const evidence = await collectCheckEvidence(options(untyped));
      expect(files(evidence.get(untyped))).toEqual([
        "learn/g2.md",
        "learn/g1.md",
        "other/copy.md",
        "faq/f3.md",
        "ref/r3.md",
      ]);
      expect(evidence.get(untyped)[4]).toEqual({
        file: "ref/r3.md",
        line: 9,
        text: "Ref three",
      });
    },
  );

  it(
    "never uses the page's own prod copy, but can use another path with the same content",
    { timeout: T },
    async () => {
      const evidence = await collectCheckEvidence(options(untyped));
      expect(files(evidence.get(untyped))).not.toContain(PAGE);
      expect(files(evidence.get(untyped))).toContain("other/copy.md");
      // Control: the page's copy is evidence for any other page path.
      const other = await collectCheckEvidence({
        ...options(untyped),
        pagePath: "learn/new.md",
      });
      expect(files(other.get(untyped))).toContain(PAGE);
    },
  );

  it(
    "skips a doc whose entry is gone, counts it, and the next doc takes its place",
    { timeout: T },
    async () => {
      const gone = index.docs.find((d) => d.path === "learn/g2.md");
      if (gone === undefined) throw new Error("fixture doc missing");
      const file = join(
        repo.dir,
        ".git",
        "tulis",
        "cache",
        "blobs",
        gone.blobId.slice(0, 2),
        `${gone.blobId}.json`,
      );
      const backup = join(repo.dir, ".git", "g2-entry.backup");
      copyFileSync(file, backup);
      rmSync(file);
      try {
        const evidence = await collectCheckEvidence(options(untyped));
        expect(files(evidence.get(untyped))).toEqual([
          "learn/g1.md",
          "other/copy.md",
          "faq/f3.md",
          "ref/r3.md",
          "ref/r2.md",
        ]);
        expect(evidence.unavailableDocs).toBe(1);
      } finally {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, readFileSync(backup));
      }
    },
  );

  it(
    "orders by folder then the spread rule, with datesStatus unavailable, when the history fails",
    { timeout: T },
    async () => {
      const failing: GitRunner = {
        ...runner,
        start: (command, args, startOptions) => {
          if (command !== "log")
            return runner.start(command, args, startOptions);
          return {
            stdin: new PassThrough(),
            stdout: new PassThrough(),
            exited: Promise.resolve({
              exitCode: 128,
              signal: null,
              stderr: "",
            }),
            stop: () => undefined,
          };
        },
      };
      const evidence = await collectCheckEvidence(
        options(untyped, { runner: failing }),
      );
      expect(evidence.datesStatus).toBe("unavailable");
      expect(files(evidence.get(untyped))).toEqual([
        "learn/g1.md",
        "learn/g2.md",
        "faq/f1.md",
        "other/copy.md",
        "ref/r1.md",
      ]);
      const typedEvidence = await collectCheckEvidence(
        options(typed, { runner: failing }),
      );
      expect(files(typedEvidence.get(typed))).toEqual([
        "learn/g1.md",
        "learn/g2.md",
        "other/copy.md",
        "faq/f2.md",
        "faq/f3.md",
      ]);
    },
  );

  it(
    "gives the same unavailable order when the prod commit is not in the history",
    { timeout: T },
    async () => {
      const lost: BuiltIndex = {
        ...index,
        prod: { ...index.prod, commit: "f".repeat(40) },
      };
      const evidence = await collectCheckEvidence(
        options(untyped, { index: lost }),
      );
      expect(evidence.datesStatus).toBe("unavailable");
      expect(files(evidence.get(untyped))).toEqual([
        "learn/g1.md",
        "learn/g2.md",
        "faq/f1.md",
        "other/copy.md",
        "ref/r1.md",
      ]);
    },
  );

  it(
    "runs no git and opens no cache when there are no requests",
    { timeout: T },
    async () => {
      const calls: string[] = [];
      const watching: GitRunner = {
        ...runner,
        run: (command, args, runOptions) => {
          calls.push(command);
          return runner.run(command, args, runOptions);
        },
        start: (command, args, startOptions) => {
          calls.push(command);
          return runner.start(command, args, startOptions);
        },
      };
      const evidence = await collectCheckEvidence({
        runner: watching,
        // A key that differs from the saved one would rebuild the cache if it were opened.
        groups: [
          {
            id: "x",
            kind: "synonym",
            variants: ["a b", "c d"],
            source: "team",
          },
        ],
        index,
        pagePath: PAGE,
        requests: [],
      });
      expect(calls).toEqual([]);
      expect(evidence.datesStatus).toBe("complete");
      expect(evidence.unavailableDocs).toBe(0);
      expect(evidence.get(untyped)).toEqual([]);
      // The saved cache is still in place: same-key reading still finds lines.
      const after = await collectCheckEvidence(options(untyped));
      expect(after.get(untyped)).toHaveLength(5);
    },
  );

  it(
    "orders by the spread rule with datesStatus complete in a depth 1 clone",
    { timeout: T },
    async () => {
      const clone = await cloneTestRepo(repo, { depth: 1 });
      repos.push(clone);
      const cloned = await indexRepo(clone);
      const evidence = await collectCheckEvidence({
        runner: cloned.runner,
        groups: GROUPS,
        index: cloned.index,
        pagePath: PAGE,
        requests: [untyped],
      });
      expect(evidence.datesStatus).toBe("complete");
      expect(files(evidence.get(untyped))).toEqual([
        "learn/g1.md",
        "learn/g2.md",
        "faq/f1.md",
        "other/copy.md",
        "ref/r1.md",
      ]);
    },
  );

  // Last in this block: it empties the shared cache.
  it(
    "counts every doc as unavailable when the cache was rebuilt",
    { timeout: T },
    async () => {
      const evidence = await collectCheckEvidence({
        runner,
        groups: [
          {
            id: "x",
            kind: "synonym",
            variants: ["a b", "c d"],
            source: "team",
          },
        ],
        index,
        pagePath: PAGE,
        requests: [untyped],
      });
      expect(evidence.get(untyped)).toEqual([]);
      expect(evidence.unavailableDocs).toBe(9);
      expect(evidence.datesStatus).toBe("complete");
    },
  );
});

describe("collectCheckEvidence and heading case", () => {
  it(
    "does not show a heading as title-case evidence when a learned proper noun makes it sentence case",
    { timeout: T },
    async () => {
      const acme = "Open Acme now.\n\n";
      const page = (type: string | undefined, h2: string): string =>
        `${acme}${doc(type, h2)}`;
      const repo = await makeRepo([
        {
          day: 1,
          files: { "docs/a.md": page(undefined, "Plugin Hook Names") },
        },
        {
          day: 2,
          files: { "docs/b.md": page(undefined, "Config File Format") },
        },
        { day: 3, files: { "docs/c.md": page(undefined, "Error Code List") } },
        { day: 4, files: { "docs/d.md": page(undefined, "Rate Limit Table") } },
        {
          day: 5,
          files: { "docs/e.md": page(undefined, "Command Line Tools") },
        },
        {
          day: 6,
          files: { "docs/page.md": page(undefined, "Command Line Tools") },
        },
        // Newest and in the page's folder, so it would come first if shown.
        { day: 7, files: { "docs/acme.md": page(undefined, "Open Acme") } },
      ]);
      const { runner, index } = await indexRepo(repo);
      expect(index.properNouns.has("acme")).toBe(true);
      const request = requestFor(
        index,
        "docs/page.md",
        page(undefined, "Next steps"),
      );
      expect(request.value).toBe("title");
      const evidence = await collectCheckEvidence({
        runner,
        groups: GROUPS,
        index,
        pagePath: "docs/page.md",
        requests: [request],
      });
      expect(evidence.get(request).map((l) => [l.file, l.text])).toEqual([
        ["docs/e.md", "Command Line Tools"],
        ["docs/d.md", "Rate Limit Table"],
        ["docs/c.md", "Error Code List"],
        ["docs/b.md", "Config File Format"],
        ["docs/a.md", "Plugin Hook Names"],
      ]);
      expect(evidence.unavailableDocs).toBe(0);
    },
  );
});
