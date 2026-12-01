import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import type { TulisConfig } from "../config/config-types.js";
import type { VariantGroup } from "../config/variants-types.js";
import { findGit, type GitExecutable } from "../git/find-git.js";
import {
  createGitRunner,
  type GitProcess,
  type GitRunner,
} from "../git/git-runner.js";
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
    "gives pointers from distinct docs, one per folder first, with the right line",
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
        // One doc per top section first ("docs" and the root), then one per folder.
        { file: "docs/guides/a.md", line: 7 },
        { file: "notes.md", line: 3 },
        // A doc with the value twice gives its first line only.
        { file: "docs/guides/c.md", line: 7 },
        { file: "docs/ref/d.md", line: 8 },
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
    "spreads pointers: top sections, then folders, then the rest in path order",
    { timeout: T },
    async () => {
      const files: Record<string, string> = {};
      for (const path of [
        "docs/a/1.md",
        "docs/a/2.md",
        "docs/a/3.md",
        "docs/b/1.md",
        "docs/c/1.md",
        "docs/c/2.md",
        "docs/c/3.md",
      ]) {
        files[path] = guide("You log in.");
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
        "docs/a/1.md",
        "docs/b/1.md",
        "docs/c/1.md",
        // Then one more doc per folder among the rest.
        "docs/a/2.md",
        "docs/c/2.md",
      ]);
    },
  );

  const K8S = "content/en/docs";

  it(
    "spreads over the top sections below the docs root first",
    { timeout: T },
    async () => {
      const files: Record<string, string> = {};
      for (const path of [
        `${K8S}/concepts/a/1.md`,
        `${K8S}/concepts/a/2.md`,
        `${K8S}/concepts/b/1.md`,
        `${K8S}/tasks/1.md`,
        `${K8S}/tutorials/1.md`,
      ]) {
        files[path] = guide("You log in.");
      }
      const { runner, index } = await setup(files, {
        ...CONFIG,
        include: ["content/**/*.md"],
      });
      const request = repoReq(TERM, "log in");
      const evidence = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [request],
      });
      const files5 = evidence.get(request).map((p) => p.file);
      expect(files5.slice(0, 3)).toEqual([
        `${K8S}/concepts/a/1.md`,
        `${K8S}/tasks/1.md`,
        `${K8S}/tutorials/1.md`,
      ]);
      // Then one per folder among the rest, then path order; no doc twice.
      expect(files5).toEqual([
        `${K8S}/concepts/a/1.md`,
        `${K8S}/tasks/1.md`,
        `${K8S}/tutorials/1.md`,
        `${K8S}/concepts/a/2.md`,
        `${K8S}/concepts/b/1.md`,
      ]);
      expect(new Set(files5).size).toBe(files5.length);
    },
  );

  it(
    "takes the prefix from the docs of the request's scope",
    { timeout: T },
    async () => {
      const typed = (type: string, extra: string): string =>
        `---\ntype: ${type}\n---\n\n# Doc\n\n${extra}\n`;
      const { runner, index } = await setup({
        "docs/a/x.md": typed("other", "You log in."),
        "docs/b/y.md": typed("other", "You log in."),
        "docs/g/deep/one/1.md": typed("guide", "You log in."),
        "docs/g/deep/one/2.md": typed("guide", "You log in."),
        "docs/g/deep/two/1.md": typed("guide", "You log in."),
        "docs/g/deep/two/2.md": typed("guide", "You log in."),
        "docs/g/deep/three.md": typed("guide", "You log in."),
      });
      const guideRequest = typeReq("guide", TERM, "log in");
      const repoRequest = repoReq(TERM, "log in");
      const evidence = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [guideRequest, repoRequest],
      });
      // Guide prefix is docs/g/deep: sections one, two and "" (three.md).
      expect(evidence.get(guideRequest).map((p) => p.file)).toEqual([
        "docs/g/deep/one/1.md",
        "docs/g/deep/three.md",
        "docs/g/deep/two/1.md",
        "docs/g/deep/one/2.md",
        "docs/g/deep/two/2.md",
      ]);
      // Repo prefix is docs: sections a, b and g.
      expect(evidence.get(repoRequest).map((p) => p.file)).toEqual([
        "docs/a/x.md",
        "docs/b/y.md",
        "docs/g/deep/one/1.md",
        "docs/g/deep/one/2.md",
        "docs/g/deep/three.md",
      ]);
    },
  );

  it(
    "uses a later doc of a folder only after every folder has one",
    { timeout: T },
    async () => {
      const { runner, index } = await setup({
        "docs/a/1.md": guide("You log in."),
        "docs/a/2.md": guide("You sign in."),
        "docs/b/1.md": guide("You sign in."),
        "docs/b/2.md": guide("You log in."),
      });
      const request = repoReq(TERM, "log in");
      const evidence = await collectEvidence({
        runner,
        groups: GROUPS,
        index,
        requests: [request],
      });
      expect(evidence.get(request).map((p) => p.file)).toEqual([
        "docs/a/1.md",
        "docs/b/2.md",
      ]);
    },
  );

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

const SYNTAX = "admonition.syntax";

function noteDoc(body: string): string {
  return `# Note doc\n\n${body}\n`;
}

describe("collectEvidence note spelling", () => {
  let notes: { runner: GitRunner; index: BuiltIndex };

  beforeAll(async () => {
    notes = await setup({
      "docs/alert/a.md": noteDoc("> [!warning]\n> Careful."),
      "docs/hugo/a.md": noteDoc("{{% note %}}\nText\n{{% /note %}}"),
      "docs/hugo/b.md": noteDoc("{{< tip >}}\nText\n{{< /tip >}}"),
      "docs/dir/a.md": noteDoc(":::tip\nText\n:::"),
      "docs/params/a.md": noteDoc(
        '{{< warning title="x" >}}\nText\n{{< /warning >}}',
      ),
      "docs/label/a.md": noteDoc("> **Note:** Text"),
    });
  }, T);

  async function spellingOf(
    value: string,
    runner = notes.runner,
    index = notes.index,
  ): Promise<{ pointers: number; spelling: string | undefined }> {
    const request = repoReq(SYNTAX, value);
    const evidence = await collectEvidence({
      runner,
      groups: GROUPS,
      index,
      requests: [request],
    });
    return {
      pointers: evidence.get(request).length,
      spelling: evidence.getSpelling(request),
    };
  }

  it(
    "reads the marker as written at the first pointer",
    { timeout: T },
    async () => {
      expect(await spellingOf("github-alert")).toEqual({
        pointers: 1,
        spelling: "> [!warning]",
      });
      // The first pointer, in the order picked, decides: docs/hugo/a.md.
      expect((await spellingOf("hugo-shortcode")).spelling).toBe(
        "{{% note %}}",
      );
      expect((await spellingOf("directive")).spelling).toBe(":::tip");
    },
  );

  it(
    "keeps the fixed label when no marker matches",
    { timeout: T },
    async () => {
      // Shortcode parameters do not match the strict pattern.
      const params = await setup({
        "docs/params/a.md": noteDoc(
          '{{< warning title="x" >}}\nText\n{{< /warning >}}',
        ),
      });
      expect(
        await spellingOf("hugo-shortcode", params.runner, params.index),
      ).toEqual({
        pointers: 1,
        spelling: undefined,
      });
    },
  );

  it(
    "gives no spelling for other syntaxes or values without evidence",
    { timeout: T },
    async () => {
      expect(await spellingOf("blockquote-label")).toEqual({
        pointers: 1,
        spelling: undefined,
      });
      expect(await spellingOf("paragraph-label")).toEqual({
        pointers: 0,
        spelling: undefined,
      });
      const other = repoReq("heading.case.h1", "directive");
      const evidence = await collectEvidence({
        runner: notes.runner,
        groups: GROUPS,
        index: notes.index,
        requests: [other],
      });
      expect(evidence.getSpelling(other)).toBeUndefined();
    },
  );

  it(
    "reads one reader's worth, closes it, and survives a failing reader",
    { timeout: T },
    async () => {
      const started: GitProcess[] = [];
      const watching: GitRunner = {
        ...notes.runner,
        start: (command, args, options) => {
          const process = notes.runner.start(command, args, options);
          started.push(process);
          return process;
        },
      };
      const requests = [
        repoReq(SYNTAX, "github-alert"),
        repoReq(SYNTAX, "directive"),
        typeReq("none", SYNTAX, "directive"),
      ];
      const evidence = await collectEvidence({
        runner: watching,
        groups: GROUPS,
        index: notes.index,
        requests,
      });
      expect(evidence.getSpelling(requests[0] as EvidenceRequest)).toBe(
        "> [!warning]",
      );
      expect(started).toHaveLength(1);
      // close() ends git's input, so the process exits. An open reader never
      // exits, so wait a short time and then fail cleanly instead of hanging.
      let timer: NodeJS.Timeout | undefined;
      const exitedInTime = await Promise.race([
        Promise.all(started.map((process) => process.exited)).then(() => true),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => {
            resolve(false);
          }, 5000);
        }),
      ]);
      clearTimeout(timer);
      for (const process of started) process.stop();
      expect(exitedInTime).toBe(true);

      const failing: GitRunner = {
        ...notes.runner,
        start: () => {
          throw new Error("no git");
        },
      };
      const request = repoReq(SYNTAX, "github-alert");
      const again = await collectEvidence({
        runner: failing,
        groups: GROUPS,
        index: notes.index,
        requests: [request],
      });
      expect(again.get(request)).toHaveLength(1);
      expect(again.getSpelling(request)).toBeUndefined();
    },
  );

  it(
    "keeps the fixed label when the blob is over the reader's size limit",
    { timeout: T },
    async () => {
      // The config allows a bigger file than the blob reader reads (1 MiB).
      const big = await setup(
        {
          "docs/big.md": `${noteDoc("> [!warning]\n> Careful.")}\n\`\`\`\n${"x".repeat(1_100_000)}\n\`\`\`\n`,
        },
        { ...CONFIG, maxFileSize: 2 * 1024 * 1024 },
      );
      expect(big.index.docs[0]?.outcome).toBe("analysed");
      expect(await spellingOf("github-alert", big.runner, big.index)).toEqual({
        pointers: 1,
        spelling: undefined,
      });
    },
  );

  it(
    "does not start a reader when no note syntax is asked for",
    { timeout: T },
    async () => {
      const started: string[] = [];
      const watching: GitRunner = {
        ...notes.runner,
        start: (command, args, options) => {
          started.push(command);
          return notes.runner.start(command, args, options);
        },
      };
      await collectEvidence({
        runner: watching,
        groups: GROUPS,
        index: notes.index,
        requests: [repoReq(SYNTAX, "blockquote-label")],
      });
      expect(started).toEqual([]);
    },
  );
});
