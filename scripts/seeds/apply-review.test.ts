import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderReviewFile } from "@tulis/pena";
import type { ProposedGroup, Review, ReviewDecision } from "@tulis/pena";
import { runSeedApply } from "./apply-review.ts";

const SEED_TEXT = `# Seeds.
version: 1
groups: []
`;

const SIGN_IN: ProposedGroup = {
  id: "sign-in",
  kind: "synonym",
  variants: ["sign in", "log in"],
};
const SET_UP: ProposedGroup = {
  id: "set-up",
  kind: "verb-noun",
  noun: "setup",
  verb: "set up",
};

function candidate(group: ProposedGroup, decision: ReviewDecision | undefined) {
  return {
    key: group.id,
    decision,
    group,
    reposWithVariation: 1,
    reposUsing: 1,
    uses: 2,
    spellings: [],
    notFound: false,
  };
}

/** Review file text from the real renderer, so the tests follow the real format. */
function reviewText(review: Partial<Review>): string {
  return renderReviewFile(
    { repos: [], candidates: [], added: [], ...review },
    { generatedOn: "2026-12-05" },
  );
}

let dir: string;
let lines: string[];
let seedPath: string;
let reviewPath: string;

function run(path = reviewPath, seed = seedPath): Promise<number> {
  return runSeedApply({
    reviewPath: path,
    seedPath: seed,
    out: (line) => {
      lines.push(line);
    },
  });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tulis-seeds-"));
  lines = [];
  seedPath = join(dir, "variants.yaml");
  reviewPath = join(dir, "review.yaml");
  writeFileSync(seedPath, SEED_TEXT);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("runSeedApply", () => {
  it("writes the accepted groups and says what was added", async () => {
    writeFileSync(
      reviewPath,
      reviewText({
        candidates: [candidate(SIGN_IN, "accept"), candidate(SET_UP, "reject")],
        added: [{ ...SET_UP, id: "set-up-2", noun: "setup2" }],
      }),
    );
    expect(await run()).toBe(0);
    expect(lines).toEqual([
      "Added 2 groups to the seed list: sign-in, set-up-2.",
    ]);
    const written = readFileSync(seedPath, "utf8");
    expect(written.startsWith("# Seeds.\nversion: 1\ngroups:\n")).toBe(true);
    expect(written).toContain('variants: ["sign in", "log in"]');
    expect(readdirSync(dir).sort()).toEqual(["review.yaml", "variants.yaml"]);
  });

  it("says group in the singular for one group", async () => {
    writeFileSync(
      reviewPath,
      reviewText({ candidates: [candidate(SIGN_IN, "accept")] }),
    );
    expect(await run()).toBe(0);
    expect(lines).toEqual(["Added 1 group to the seed list: sign-in."]);
  });

  it.skipIf(process.platform === "win32")(
    "keeps the seed file's mode",
    async () => {
      chmodSync(seedPath, 0o640);
      writeFileSync(
        reviewPath,
        reviewText({ candidates: [candidate(SIGN_IN, "accept")] }),
      );
      expect(await run()).toBe(0);
      expect(statSync(seedPath).mode & 0o777).toBe(0o640);
    },
  );

  it("lists skipped groups", async () => {
    writeFileSync(
      seedPath,
      SEED_TEXT.replace(
        "groups: []",
        "groups:\n  - id: sign-in\n    kind: synonym\n    variants: [a, b]\n",
      ),
    );
    writeFileSync(
      reviewPath,
      reviewText({
        candidates: [
          candidate(SIGN_IN, "accept"),
          candidate({ ...SET_UP, id: "other" }, "accept"),
          candidate(
            { ...SET_UP, id: "same-as-b", noun: "B", verb: "A" },
            "accept",
          ),
        ],
      }),
    );
    expect(await run()).toBe(0);
    expect(lines).toEqual([
      "Added 1 group to the seed list: other.",
      "Skipped sign-in: the seed list already has a group with this id.",
      "Skipped same-as-b: the seed list already has a group with these words.",
    ]);
  });

  it("leaves the seed file untouched when nothing is new", async () => {
    writeFileSync(
      reviewPath,
      reviewText({
        candidates: [
          candidate(SIGN_IN, "reject"),
          candidate(SET_UP, undefined),
        ],
      }),
    );
    expect(await run()).toBe(0);
    expect(lines).toEqual(["Nothing new to add to the seed list."]);
    expect(readFileSync(seedPath, "utf8")).toBe(SEED_TEXT);
  });

  it("leaves the seed file alone and shows line numbers when the review file has problems", async () => {
    const good = reviewText({ candidates: [candidate(SIGN_IN, "accept")] });
    writeFileSync(reviewPath, good.replace("version: 1", "version: 99"));
    const before = readFileSync(seedPath);
    expect(await run()).toBe(1);
    expect(lines[0]).toBe(
      "The review file has problems, so the seed list was not changed:",
    );
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines.slice(1)) {
      expect(line).toMatch(/^ {2}(Line \d+: )?\S/);
    }
    expect(readFileSync(seedPath).equals(before)).toBe(true);
  });

  it("says so when the review file is missing", async () => {
    const missing = join(dir, "nope.yaml");
    expect(await run(missing)).toBe(1);
    expect(lines).toEqual([`No review file at ${missing}.`]);
    expect(readFileSync(seedPath, "utf8")).toBe(SEED_TEXT);
  });

  it.skipIf(process.platform === "win32")(
    "refuses a review path that is a link",
    async () => {
      const real = join(dir, "real-review.yaml");
      writeFileSync(
        real,
        reviewText({ candidates: [candidate(SIGN_IN, "accept")] }),
      );
      symlinkSync(real, reviewPath);
      expect(await run()).toBe(1);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/^Could not read the review file: \S/);
      expect(readFileSync(seedPath, "utf8")).toBe(SEED_TEXT);
    },
  );

  it.skipIf(process.platform === "win32")(
    "refuses a seed path that is a link",
    async () => {
      const real = join(dir, "real-seeds.yaml");
      writeFileSync(real, SEED_TEXT);
      const link = join(dir, "link-seeds.yaml");
      symlinkSync(real, link);
      writeFileSync(
        reviewPath,
        reviewText({ candidates: [candidate(SIGN_IN, "accept")] }),
      );
      expect(await run(reviewPath, link)).toBe(1);
      expect(lines).toEqual([
        `The seed list at ${link} is a link, so it was not changed.`,
      ]);
      expect(lstatSync(link).isSymbolicLink()).toBe(true);
      expect(readFileSync(real, "utf8")).toBe(SEED_TEXT);
    },
  );

  it("says so when the seed list is missing", async () => {
    writeFileSync(
      reviewPath,
      reviewText({ candidates: [candidate(SIGN_IN, "accept")] }),
    );
    const missing = join(dir, "none.yaml");
    expect(await run(reviewPath, missing)).toBe(1);
    expect(lines).toEqual([`No seed list at ${missing}.`]);
  });

  it("reports a broken seed list without changing it", async () => {
    writeFileSync(seedPath, "version: 2\ngroups: []\n");
    writeFileSync(
      reviewPath,
      reviewText({ candidates: [candidate(SIGN_IN, "accept")] }),
    );
    expect(await run()).toBe(1);
    expect(lines[0]).toMatch(/^The built-in seed list is invalid: /);
    expect(readFileSync(seedPath, "utf8")).toBe("version: 2\ngroups: []\n");
  });
});
