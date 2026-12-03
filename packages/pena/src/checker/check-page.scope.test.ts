import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCacheKey } from "../cache/cache-key.js";
import { findCacheLocation } from "../cache/cache-location.js";
import { openCache, type OpenCache } from "../cache/open-cache.js";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import type { TulisConfig } from "../config/config-types.js";
import type { VariantGroup } from "../config/variants-types.js";
import { findGit } from "../git/find-git.js";
import { createGitRunner, type GitRunner } from "../git/git-runner.js";
import { buildIndex, type BuiltIndex } from "../indexer/build-index.js";
import { findChangedLines } from "./changed-lines.js";
import type { CheckFlag } from "./check-model.js";
import { checkPage, type PageCheck } from "./check-page.js";
import { loadProdCopy } from "./prod-copy.js";
import type { ChangedLines } from "./scope-model.js";

// Each test reads a real repo through git; give each 30 seconds.
const T = 30_000;
// Indexing starts a worker thread.
const SETUP_TIMEOUT = 60_000;

const CONFIG: TulisConfig = { ...DEFAULT_CONFIG };
const GROUPS: VariantGroup[] = [];

const SENTENCE = [
  "Install the agent",
  "Upgrade the agent",
  "Remove the agent",
  "Configure the agent",
  "Monitor the agent",
  "Back up the agent",
];
const TITLE = [
  "Command Line Tools",
  "Config File Format",
  "Error Code List",
  "Rate Limit Table",
  "Plugin Hook Names",
];

function plain(title: string): string {
  return `# ${title}\n\n## Next steps\n\nSome text here.\n`;
}

/** Line 3 is the heading the writer edits. Line 7 is old drift, line 9 a heading skip. */
function guide(thirdLine: string, before = ""): string {
  return [
    "# Install the agent",
    "",
    ...(before === "" ? [] : [before]),
    thirdLine,
    "",
    "Some text here.",
    "",
    "## Rate Limit Table",
    "",
    "#### Deep detail",
    "",
    "More text here.",
    "",
  ].join("\n");
}

const PROD_G0 = guide("## Next steps");
const EDITED = guide("## Plugin Hook Names");
const IGNORED = guide(
  "## Plugin Hook Names",
  "<!-- tulis-ignore heading.case.h2plus -->",
);
const PATH = "guides/g0.md";

const FILES: Record<string, string> = { [PATH]: PROD_G0 };
SENTENCE.slice(1).forEach((title, n) => {
  FILES[`guides/g${String(n + 1)}.md`] = plain(title);
});
SENTENCE.slice(0, 5).forEach((title, n) => {
  FILES[`faq/f${String(n)}.md`] = plain(title);
});
TITLE.forEach((title, n) => {
  FILES[`reference/r${String(n)}.md`] = plain(title);
});

let repo: TestRepo;
let runner: GitRunner;
let cache: OpenCache;
let index: BuiltIndex;

beforeAll(async () => {
  repo = await createTestRepo({ config: { "core.autocrlf": "true" } });
  await repo.commit({ message: "prod", files: FILES });
  runner = createGitRunner(await findGit(), repo.dir);
  index = await buildIndex({
    runner,
    config: CONFIG,
    groups: GROUPS,
    workers: 1,
  });
  cache = await openCache(
    await findCacheLocation(runner),
    createCacheKey(GROUPS),
  );
  // The writer's branch edits one existing page and adds another.
  await repo.createBranch("writer");
  await repo.checkout("writer");
  await repo.commit({
    message: "writer",
    files: { [PATH]: EDITED, "guides/fresh.md": EDITED },
  });
}, SETUP_TIMEOUT);

afterAll(() => {
  repo.cleanup();
});

interface Run {
  readonly mode: "changed" | "whole";
  readonly copy?: boolean;
}

/** loadProdCopy, findChangedLines and checkPage together, as the CLI will. */
async function run(path: string, text: string, how: Run): Promise<PageCheck> {
  let changedLines: ChangedLines | undefined;
  if (how.mode === "changed") {
    changedLines = await findChangedLines({
      runner,
      prodCommit: index.prod.commit,
      path,
      text,
      maxFileSize: CONFIG.maxFileSize,
    });
  }
  const loaded =
    how.copy === false
      ? undefined
      : await loadProdCopy({
          index,
          cache,
          runner,
          config: CONFIG,
          groups: GROUPS,
          path,
        });
  return checkPage({
    index,
    config: CONFIG,
    groups: GROUPS,
    path,
    text,
    syntax: "markdown",
    ...(loaded?.kind === "found" ? { prodCopy: loaded.copy } : {}),
    ...(changedLines === undefined ? {} : { changedLines }),
  });
}

function flagsOf(result: PageCheck): CheckFlag[] {
  if (result.kind !== "checked") throw new Error("expected checked");
  return [...result.outcome.flags];
}

function summary(flags: readonly CheckFlag[]): string[] {
  return flags.map(
    (flag) =>
      `${flag.observation.dimension}@${String(flag.observation.line)}=${flag.observation.value}`,
  );
}

describe("checkPage with changed lines, the prod copy and ignore comments", () => {
  it("indexes the fixture as designed", () => {
    expect(index.docs).toHaveLength(16);
    expect(index.counts.docTypes.get("guides")?.docs).toBe(6);
    expect(index.counts.docTypes.get("faq")?.docs).toBe(5);
  });

  it("flags only the new drift in changed mode", { timeout: T }, async () => {
    const result = await run(PATH, EDITED, { mode: "changed" });
    expect(summary(flagsOf(result))).toEqual(["heading.case.h2plus@3=title"]);
    expect(flagsOf(result)[0]?.winner).toBe("sentence");
  });

  it(
    "shows the old drift and the shape flag when the whole file is checked",
    { timeout: T },
    async () => {
      const flags = summary(
        flagsOf(await run(PATH, EDITED, { mode: "whole" })),
      );
      expect(flags).toContain("heading.case.h2plus@3=title");
      expect(flags).toContain("heading.case.h2plus@7=title");
      expect(flags.some((flag) => flag.startsWith("shape."))).toBe(true);
    },
  );

  it(
    "shows everything, shape flags included, for a page added on the branch",
    { timeout: T },
    async () => {
      const changed = await findChangedLines({
        runner,
        prodCommit: index.prod.commit,
        path: "guides/fresh.md",
        text: EDITED,
        maxFileSize: CONFIG.maxFileSize,
      });
      expect(changed.kind).toBe("new-file");
      const added = summary(
        flagsOf(await run("guides/fresh.md", EDITED, { mode: "changed" })),
      );
      const whole = summary(
        flagsOf(await run("guides/fresh.md", EDITED, { mode: "whole" })),
      );
      expect(added).toEqual(whole);
      expect(added).toContain("heading.case.h2plus@3=title");
      expect(added).toContain("heading.case.h2plus@7=title");
      expect(added.some((flag) => flag.startsWith("shape."))).toBe(true);
    },
  );

  it(
    "hides the new drift behind an ignore comment that names the check",
    { timeout: T },
    async () => {
      const changed = summary(
        flagsOf(await run(PATH, IGNORED, { mode: "changed" })),
      );
      expect(changed).toEqual([]);
      // Control: the old drift is still there when the whole page is checked.
      const whole = summary(
        flagsOf(await run(PATH, IGNORED, { mode: "whole" })),
      );
      expect(whole).toContain("heading.case.h2plus@8=title");
      expect(whole).not.toContain("heading.case.h2plus@4=title");
    },
  );

  it("gives the same flags for a CRLF checkout", { timeout: T }, async () => {
    const lf = await run(PATH, EDITED, { mode: "changed" });
    repo.writeFile(PATH, EDITED.replaceAll("\n", "\r\n"));
    const crlfText = repo.readFile(PATH).toString("utf8");
    expect(crlfText).toContain("\r\n");
    const crlf = await run(PATH, crlfText, { mode: "changed" });
    expect(summary(flagsOf(crlf))).toEqual(summary(flagsOf(lf)));
    expect(summary(flagsOf(crlf))).toEqual(["heading.case.h2plus@3=title"]);
    const crlfWhole = await run(PATH, crlfText, { mode: "whole" });
    expect(summary(flagsOf(crlfWhole))).toEqual(
      summary(flagsOf(await run(PATH, EDITED, { mode: "whole" }))),
    );
  });

  it(
    "lets the subtracted prod copy change the verdict on the changed line",
    { timeout: T },
    async () => {
      const path = "faq/f0.md";
      const text = plain("Command Line Tools");
      const withoutCopy = await run(path, text, {
        mode: "changed",
        copy: false,
      });
      const flag = flagsOf(withoutCopy)[0];
      expect(summary(flagsOf(withoutCopy))).toEqual([
        "heading.case.h1@1=title",
      ]);
      expect(flag?.verdict.scope).toEqual({ kind: "doc-type", docType: "faq" });

      // The copy was one of the five faq docs; without it the repo decides.
      const withCopy = await run(path, text, { mode: "changed" });
      expect(flagsOf(withCopy)).toEqual([]);
      if (withCopy.kind !== "checked") throw new Error("expected checked");
      const undecided = withCopy.outcome.noClearConvention.find(
        (entry) => entry.verdict.dimension === "heading.case.h1",
      );
      expect(undecided?.verdict.scope).toEqual({
        kind: "repo",
        reason: "too-few-docs-in-doc-type",
      });
      expect(undecided?.observations.map((o) => o.line)).toEqual([1]);
    },
  );
});
