import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import type { VariantGroup } from "../config/variants-types.js";
import { findGit } from "../git/find-git.js";
import { createGitRunner } from "../git/git-runner.js";
import { buildIndex, type BuiltIndex } from "../indexer/build-index.js";
import { MAX_IGNORE_WARNINGS } from "../markdown/ignored-ranges.js";
import { checkPage, type PageCheck } from "./check-page.js";

// The tests index a real repo through a worker thread; give each 60 seconds.
const T = 60_000;

const GROUPS: VariantGroup[] = [
  {
    id: "sign-in",
    kind: "synonym",
    variants: ["log in", "login"],
    source: "team",
  },
];

const TITLES = [
  "Install the agent",
  "Upgrade the agent",
  "Remove the agent",
  "Configure the agent",
  "Monitor the agent",
  "Back up the agent",
];

const FILES: Record<string, string> = {};
TITLES.forEach((title, n) => {
  FILES[`guides/doc${String(n)}.md`] =
    `# ${title}\n\n## Next steps\n\nYou log in first.\n`;
});

const BOM = String.fromCodePoint(0xfeff);

let repo: TestRepo;
let index: BuiltIndex;

beforeAll(async () => {
  repo = await createTestRepo();
  await repo.commit({ message: "docs", files: FILES });
  index = await buildIndex({
    runner: createGitRunner(await findGit(), repo.dir),
    config: DEFAULT_CONFIG,
    groups: GROUPS,
    workers: 1,
  });
}, T);

afterAll(() => {
  repo.cleanup();
});

type Checked = Extract<PageCheck, { kind: "checked" }>;

function check(text: string): Checked {
  const result = checkPage({
    index,
    config: DEFAULT_CONFIG,
    groups: GROUPS,
    path: "guides/new.md",
    text,
    syntax: "markdown",
  });
  if (result.kind !== "checked") throw new Error("expected a checked page");
  return result;
}

describe("checkPage ignore warnings", () => {
  it(
    "returns a malformed comment and an unclosed start with their lines",
    {
      timeout: T,
    },
    () => {
      const text = [
        "# Install it",
        "",
        "<!-- tulis-ignore passive-voice -->",
        "",
        "Some text here.",
        "",
        "<!-- tulis-ignore-start -->",
        "",
        "More text here.",
        "",
      ].join("\n");
      const result = check(text);
      expect(result.ignoreWarnings).toEqual([
        { code: "bad-check-id", line: 3, column: 1 },
        { code: "unclosed-start", line: 7, column: 1 },
      ]);
      expect(result.moreIgnoreWarnings).toBe(0);
    },
  );

  it("returns none for a clean page", () => {
    const result = check("# Install it\n\nSome text here.\n");
    expect(result.ignoreWarnings).toEqual([]);
    expect(result.moreIgnoreWarnings).toBe(0);
  });

  it("keeps the cap and counts the rest", () => {
    const extra = 7;
    const comment = "<!-- tulis-ignore passive-voice -->\n\nText.\n\n";
    const text =
      "# Install it\n\n" + comment.repeat(MAX_IGNORE_WARNINGS + extra);
    const result = check(text);
    expect(result.ignoreWarnings).toHaveLength(MAX_IGNORE_WARNINGS);
    expect(result.moreIgnoreWarnings).toBe(extra);
  });

  it("counts a first-line warning column in the text as given with a BOM", () => {
    const result = check(
      BOM + "<!-- tulis-ignore passive-voice -->\n\nText here.\n",
    );
    expect(result.ignoreWarnings).toEqual([
      { code: "bad-check-id", line: 1, column: 2 },
    ]);
  });
});
