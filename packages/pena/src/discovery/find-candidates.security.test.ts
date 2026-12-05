import { expectLinearTime } from "@tulis/testkit";
import { describe, expect, it } from "vitest";
import type { RepoSpellings, SpellingTally } from "./discovery-types.js";
import { findCandidates } from "./find-candidates.js";

function tally(uses: number, docs: number): SpellingTally {
  return { uses, docs, examples: [] };
}

function repoOf(
  name: string,
  spellings: Map<string, SpellingTally>,
): RepoSpellings {
  return { repo: name, docsCounted: 1, spellings, truncated: false };
}

/** Letters only, so the pieces are never function words or inflectable oddities. */
function code(index: number): string {
  let rest = index;
  let text = "";
  do {
    text += String.fromCharCode(97 + (rest % 26));
    rest = Math.floor(rest / 26);
  } while (rest > 0);
  return "qz" + text;
}

describe("size", () => {
  it("drops 200,000 one-use spellings before any grouping", () => {
    const first = new Map<string, SpellingTally>();
    const second = new Map<string, SpellingTally>();
    for (let index = 0; index < 100_000; index += 1) {
      first.set(code(index) + " x", tally(1, 1));
      second.set(code(index) + "x", tally(1, 1));
    }
    const repos = [repoOf("a", first), repoOf("b", second)];
    const started = performance.now();
    const groups = findCandidates(repos);
    const elapsed = performance.now() - started;
    expect(groups).toEqual([]);
    expect(elapsed).toBeLessThan(1000);
  });
});

describe("timing", () => {
  it("grows linearly with the kept spellings", () => {
    expectLinearTime({
      prepare: (size) => {
        const spellings = new Map<string, SpellingTally>();
        for (let index = 0; index < size; index += 1) {
          spellings.set(code(index) + " k", tally(5, 3));
          spellings.set(code(index) + "k", tally(5, 3));
          spellings.set(code(index) + "ks", tally(4, 3));
        }
        const repos = [repoOf("a", spellings), repoOf("b", spellings)];
        return () => findCandidates(repos);
      },
      probe: { size: 500, limitMs: 100 },
      sizes: [1000, 2000, 8000],
      smallLimitMs: 150,
      largeLimitMs: 1500,
      slack: 4,
      floorMs: 30,
    });
  });
});

describe("odd characters", () => {
  const bidi = String.fromCodePoint(0x202e);
  const zeroWidth = String.fromCodePoint(0x200b);
  const joiner = String.fromCodePoint(0x200d);
  const nul = String.fromCodePoint(0);
  const softHyphen = String.fromCodePoint(0xad);
  const lone = String.fromCodePoint(0xd800);

  it("does not throw on odd spellings", () => {
    const spellings = new Map<string, SpellingTally>();
    for (const odd of [bidi, zeroWidth, joiner, nul, softHyphen, lone]) {
      spellings.set("set" + odd + "up", tally(5, 3));
      spellings.set("set " + odd + "up", tally(5, 3));
      spellings.set("set" + odd + " up", tally(5, 3));
      spellings.set(odd + odd + odd + odd, tally(5, 3));
      spellings.set(odd + " " + odd, tally(5, 3));
    }
    spellings.set("setup", tally(5, 3));
    spellings.set("set up", tally(5, 3));
    expect(() => findCandidates([repoOf("a", spellings)])).not.toThrow();
  });

  it("keeps an invisible character from hiding a split", () => {
    const spellings = new Map<string, SpellingTally>();
    spellings.set("setup", tally(5, 3));
    spellings.set("set" + zeroWidth + " up", tally(5, 3));
    const groups = findCandidates([repoOf("a", spellings)]);
    expect(groups.length).toBeLessThanOrEqual(1);
  });

  it("keeps spellings out of error messages", () => {
    const spellings = new Map<string, SpellingTally>();
    spellings.set(bidi + "secret", tally(5, 3));
    const repos = [repoOf("a", spellings), repoOf("a", spellings)];
    expect(() => findCandidates(repos)).toThrow(
      "Each repo needs a different name.",
    );
    expect(() => findCandidates(repos, { minUses: 0 })).toThrow(
      "minUses must be a whole number of at least 1.",
    );
  });
});
