import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
  include: ["docs/**/*.md", "notes.md"],
  docTypes: { frontmatterKey: "type", rules: [] },
};
const GROUPS: VariantGroup[] = [
  {
    id: "sign-in",
    kind: "synonym",
    variants: ["sign in", "log in"],
    source: "team",
  },
];

const TERM = "term.sign-in";
const H1 = "heading.case.h1";

function repoReq(dimension: string, value: string): EvidenceRequest {
  return { scope: { kind: "repo" }, dimension, value };
}
function typeReq(
  type: string,
  dimension: string,
  value: string,
): EvidenceRequest {
  return { scope: { kind: "doc-type", type }, dimension, value };
}

let git: GitExecutable;
const repos: TestRepo[] = [];

afterAll(() => {
  for (const repo of repos) repo.cleanup();
});

async function setup(
  files: Readonly<Record<string, string>>,
  config: TulisConfig = CONFIG,
): Promise<{ runner: GitRunner; index: BuiltIndex }> {
  const repo = await createTestRepo();
  repos.push(repo);
  await repo.commit({ message: "docs", files });
  const runner = createGitRunner(git, repo.dir);
  const index = await buildIndex({
    runner,
    config,
    groups: GROUPS,
    workers: 1,
  });
  return { runner, index };
}

function guide(extra: string): string {
  return `---\ntype: guide\n---\n\n# Guide doc\n\n${extra}\n`;
}
function ref(extra: string): string {
  return `---\ntype: ref\n---\n\n# Ref doc\n\n${extra}\n`;
}

const MIXED = {
  "docs/guides/a.md": guide("You log in first."),
  "docs/guides/b.md": guide("Text here.\n\nYou sign in later."),
  "docs/guides/c.md": guide("You log in.\n\nYou log in again."),
  "docs/ref/d.md": ref("\nYou log in here."),
  "notes.md": "# Notes doc\n\nYou log in too.\n",
};

// Tests that only read share one indexed repo: indexing costs about two
// seconds per repo (worker start-up), so it is done once.
let mixed: { runner: GitRunner; index: BuiltIndex };

beforeAll(async () => {
  git = await findGit();
  mixed = await setup(MIXED);
}, T);

describe("collectEvidence", () => {
  it(
    "gives pointers from distinct docs in path order with the right line",
    { timeout: T },
    async () => {
      const { runner, index } = mixed;
      const request = repoReq(TERM, "log in");
      const evidence = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [request],
      });
      expect(evidence.unavailableDocs).toBe(0);
      expect(evidence.get(request)).toEqual([
        { file: "docs/guides/a.md", line: 7 },
        // A doc with the value twice gives its first line only.
        { file: "docs/guides/c.md", line: 7 },
        { file: "docs/ref/d.md", line: 8 },
        { file: "notes.md", line: 3 },
      ]);
      const other = repoReq(TERM, "sign in");
      const again = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [other],
      });
      expect(again.get(other)).toEqual([{ file: "docs/guides/b.md", line: 9 }]);
    },
  );

  it("keeps at most five pointers", { timeout: T }, async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 8; i += 1) {
      files[`docs/guides/g${String(i)}.md`] = guide("You log in.");
    }
    const { runner, index } = await setup(files);
    const request = repoReq(TERM, "log in");
    const evidence = await collectEvidence({
      runner,
      groups: GROUPS,
      index,
      requests: [request],
    });
    expect(evidence.get(request).map((p) => p.file)).toEqual([
      "docs/guides/g0.md",
      "docs/guides/g1.md",
      "docs/guides/g2.md",
      "docs/guides/g3.md",
      "docs/guides/g4.md",
    ]);
  });

  it(
    "picks different docs for repo and doc type scopes",
    { timeout: T },
    async () => {
      const { runner, index } = mixed;
      const repoRequest = repoReq(TERM, "log in");
      const refRequest = typeReq("ref", TERM, "log in");
      const guideRequest = typeReq("guide", TERM, "log in");
      const noneRequest = typeReq("none", TERM, "log in");
      const evidence = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [repoRequest, refRequest, guideRequest, noneRequest],
      });
      expect(evidence.get(refRequest)).toEqual([
        { file: "docs/ref/d.md", line: 8 },
      ]);
      expect(evidence.get(guideRequest).map((p) => p.file)).toEqual([
        "docs/guides/a.md",
        "docs/guides/c.md",
      ]);
      // The untyped doc is in repo evidence only.
      expect(evidence.get(repoRequest).map((p) => p.file)).toContain(
        "notes.md",
      );
      expect(evidence.get(noneRequest)).toEqual([]);
    },
  );

  it(
    "returns [] for a key that was not asked for",
    { timeout: T },
    async () => {
      const { runner, index } = mixed;
      const asked = repoReq(TERM, "log in");
      const evidence = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [asked],
      });
      expect(evidence.get(repoReq(TERM, "sign in"))).toEqual([]);
      expect(evidence.get(typeReq("guide", TERM, "log in"))).toEqual([]);
      expect(evidence.get(repoReq(TERM, "nothing"))).toEqual([]);
      // Asked for, but found nothing.
      const none = typeReq("guide", TERM, "nothing");
      const second = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [none],
      });
      expect(second.get(none)).toEqual([]);
    },
  );

  it(
    "applies learned proper nouns to title headings",
    { timeout: T },
    async () => {
      const { runner, index } = await setup({
        "docs/guides/install.md": guide(
          "You sign in with Kubernetes. Then run Kubernetes again. We like Kubernetes.",
        ).replace("# Guide doc", "# Install Kubernetes"),
        "docs/guides/upgrade.md": guide(
          "You log in with Kubernetes. Then upgrade Kubernetes.",
        ).replace("# Guide doc", "# Upgrade Agent Pools"),
      });
      expect(index.properNouns.has("kubernetes")).toBe(true);
      const request = repoReq(H1, "title");
      const evidence = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [request],
      });
      // Only the heading with words that are not all proper nouns stays.
      expect(evidence.get(request)).toEqual([
        { file: "docs/guides/upgrade.md", line: 5 },
      ]);
    },
  );

  it(
    "gives a pointer for each path of a shared blob",
    { timeout: T },
    async () => {
      const text = guide("You log in.");
      const { runner, index } = await setup({
        "docs/guides/one.md": text,
        "docs/guides/two.md": text,
      });
      expect(index.stats.blobs).toBe(1);
      const request = repoReq(TERM, "log in");
      const evidence = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [request],
      });
      expect(evidence.get(request)).toEqual([
        { file: "docs/guides/one.md", line: 7 },
        { file: "docs/guides/two.md", line: 7 },
      ]);
      expect(evidence.unavailableDocs).toBe(0);
    },
  );

  it(
    "gives the same evidence when the index came from the saved index",
    { timeout: T },
    async () => {
      const { runner, index } = mixed;
      const request = repoReq(TERM, "log in");
      const first = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [request],
      });
      const again = await buildIndex({
        runner,
        config: CONFIG,
        groups: GROUPS,
        workers: 1,
      });
      expect(again.freshness).toBe("unchanged");
      const second = await collectEvidence({
        runner,
        groups: GROUPS,
        index: again,
        requests: [request],
      });
      expect(second.get(request)).toEqual(first.get(request));
      expect(second.get(request).length).toBeGreaterThan(0);
      expect(second.unavailableDocs).toBe(0);
    },
  );

  it(
    "counts the path whose syntax differs from the stored entry as unavailable",
    { timeout: T },
    async () => {
      // One blob at a .md and an .mdx path: the entry keeps the first syntax.
      const text = guide("You log in.");
      const { runner, index } = await setup(
        { "docs/guides/one.md": text, "docs/guides/two.mdx": text },
        { ...CONFIG, include: ["docs/**/*.md", "docs/**/*.mdx"] },
      );
      expect(index.stats.blobs).toBe(1);
      const request = repoReq(TERM, "log in");
      const evidence = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [request],
      });
      expect(evidence.get(request)).toEqual([
        { file: "docs/guides/one.md", line: 7 },
      ]);
      expect(evidence.unavailableDocs).toBe(1);
    },
  );

  it("handles empty requests", { timeout: T }, async () => {
    const { runner, index } = mixed;
    const evidence = await collectEvidence({
      runner,
      groups: GROUPS,
      index,
      requests: [],
    });
    expect(evidence.get(repoReq(TERM, "log in"))).toEqual([]);
    expect(evidence.unavailableDocs).toBe(0);
  });
});
