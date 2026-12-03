import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import type { TulisConfig } from "../config/config-types.js";
import type { VariantGroup } from "../config/variants-types.js";
import { findGit } from "../git/find-git.js";
import { createGitRunner } from "../git/git-runner.js";
import { buildIndex, type BuiltIndex } from "../indexer/build-index.js";
import { checkPage } from "./check-page.js";

// The tests index a real repo through a worker thread; give each 60 seconds.
const T = 60_000;

const CONFIG: TulisConfig = { ...DEFAULT_CONFIG };
const GROUPS: VariantGroup[] = [
  {
    id: "sign-in",
    kind: "synonym",
    variants: ["log in", "login"],
    source: "team",
  },
];

/** A page with sentence case h2 headings, a mention of Acme and a sign-in word. */
function page(title: string, signIn: "log in" | "login"): string {
  return [
    `# ${title}`,
    "",
    "## Next steps",
    "",
    "Open Acme now.",
    "",
    `You ${signIn} first.`,
    "",
  ].join("\n");
}

function files(
  folder: string,
  count: number,
  title: (n: number) => string,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (let n = 0; n < count; n += 1) {
    // Half the docs of each folder say "log in", the other half "login".
    result[`${folder}/doc${String(n)}.md`] = page(
      title(n),
      n % 2 === 0 ? "log in" : "login",
    );
  }
  return result;
}

const SENTENCE_TITLES = [
  "Install the agent",
  "Upgrade the agent",
  "Remove the agent",
  "Configure the agent",
  "Monitor the agent",
  "Back up the agent",
];
const TITLE_TITLES = [
  "Command Line Tools",
  "Config File Format",
  "Error Code List",
  "Rate Limit Table",
  "Plugin Hook Names",
  "Release Channel Names",
];

const FILES: Readonly<Record<string, string>> = {
  ...files("guides", 6, (n) => SENTENCE_TITLES[n] ?? "Fallback title here"),
  ...files("reference", 6, (n) => TITLE_TITLES[n] ?? "Fallback Title Here"),
};

let repo: TestRepo;
let index: BuiltIndex;

beforeAll(async () => {
  repo = await createTestRepo();
  await repo.commit({ message: "docs", files: FILES });
  index = await buildIndex({
    runner: createGitRunner(await findGit(), repo.dir),
    config: CONFIG,
    groups: GROUPS,
    workers: 1,
  });
}, T);

afterAll(() => {
  repo.cleanup();
});

function flagged(path: string, text: string, dimension: string): boolean {
  const result = checkPage({
    index,
    config: CONFIG,
    groups: GROUPS,
    path,
    text,
    syntax: path.endsWith(".mdx") ? "mdx" : "markdown",
  });
  if (result.kind !== "checked") throw new Error("expected a checked page");
  return result.outcome.flags.some(
    (flag) => flag.observation.dimension === dimension,
  );
}

const TITLE_PAGE = page("Command Line Tools", "log in");

describe("checkPage with ignore comments that name checks", () => {
  it("flags the title heading without a comment", { timeout: T }, () => {
    expect(flagged("guides/new.md", TITLE_PAGE, "heading.case.h1")).toBe(true);
  });

  it("does not flag it when the comment names the check", () => {
    const text = "<!-- tulis-ignore heading.case.h1 -->\n" + TITLE_PAGE;
    expect(flagged("guides/new.md", text, "heading.case.h1")).toBe(false);
  });

  it("still flags it when the comment names another check", () => {
    const text = "<!-- tulis-ignore heading.end-punct -->\n" + TITLE_PAGE;
    expect(flagged("guides/new.md", text, "heading.case.h1")).toBe(true);
  });

  it("does not match by prefix", () => {
    const text = "<!-- tulis-ignore heading.case -->\n" + TITLE_PAGE;
    expect(flagged("guides/new.md", text, "heading.case.h1")).toBe(true);
  });

  it("works in mdx and with a range comment", () => {
    const mdx = "{/* tulis-ignore heading.case.h1: legacy */}\n" + TITLE_PAGE;
    expect(flagged("guides/new.mdx", mdx, "heading.case.h1")).toBe(false);
    const range =
      "<!-- tulis-ignore-start heading.case.h1 -->\n\n" +
      TITLE_PAGE +
      "\n<!-- tulis-ignore-end -->\n";
    expect(flagged("guides/new.md", range, "heading.case.h1")).toBe(false);
  });
});
