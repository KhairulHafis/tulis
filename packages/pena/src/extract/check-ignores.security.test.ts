import { expectLinearTime } from "@tulis/testkit";
import { describe, expect, it } from "vitest";
import type { IgnoredRange } from "../markdown/ignored-ranges.js";
import { dropIgnoredObservations } from "./check-ignores.js";
import type { Observation } from "./observation.js";

function obs(dimension: string, start: number, end: number): Observation {
  return { dimension, value: "v", range: { start, end }, line: 1, text: "t" };
}

function ignore(start: number, end: number, ...checks: string[]): IgnoredRange {
  return { start, end, checks, kind: "range", reason: undefined, line: 1 };
}

/** `size` observations and `size` ranges of one ID, none of which overlap. */
function manyOfOneCheck(size: number): () => unknown {
  const observations: Observation[] = [];
  const ranges: IgnoredRange[] = [];
  for (let n = 0; n < size; n += 1) {
    // Ranges cover [10n, 10n + 4); observations sit in the gaps.
    ranges.push(ignore(10 * n, 10 * n + 4, "a.b"));
    observations.push(obs("a.b", 10 * n + 5, 10 * n + 6));
  }
  return () => dropIgnoredObservations(observations, ranges);
}

describe("dropIgnoredObservations is bounded on hostile input", () => {
  it("many observations against many ranges of one check", () => {
    expectLinearTime({
      prepare: manyOfOneCheck,
      probe: { size: 10000, limitMs: 100 },
      sizes: [2000, 8000, 32000],
      smallLimitMs: 50,
      largeLimitMs: 200,
      slack: 4,
      floorMs: 100,
    });
  });

  it("many different checks", () => {
    expectLinearTime({
      prepare: (size) => {
        const observations: Observation[] = [];
        const ranges: IgnoredRange[] = [];
        for (let n = 0; n < size; n += 1) {
          ranges.push(ignore(10 * n, 10 * n + 4, "c" + String(n) + ".x"));
          observations.push(
            obs("c" + String(n) + ".x", 10 * n + 5, 10 * n + 6),
          );
        }
        return () => dropIgnoredObservations(observations, ranges);
      },
      probe: { size: 10000, limitMs: 150 },
      sizes: [2000, 8000, 32000],
      smallLimitMs: 80,
      largeLimitMs: 300,
      slack: 4,
      floorMs: 100,
    });
  });
});

describe("dropIgnoredObservations uses maps for names", () => {
  it("works with names that exist on Object.prototype", () => {
    const names = ["__proto__", "constructor", "toString"];
    const ranges = names.map((name, n) => ignore(10 * n, 10 * n + 5, name));
    const list = names.flatMap((name, n) => [
      obs(name, 10 * n + 1, 10 * n + 2),
      obs(name, 10 * n + 6, 10 * n + 7),
    ]);
    const result = dropIgnoredObservations(list, ranges);
    expect(result).toEqual([list[1], list[3], list[5]]);
  });

  it("does not match an observation to a prototype name it never named", () => {
    const list = [obs("constructor", 1, 2), obs("__proto__", 1, 2)];
    expect(dropIgnoredObservations(list, [ignore(0, 10, "a.b")])).toEqual(list);
  });

  it("leaves Object.prototype untouched", () => {
    const before = Object.getOwnPropertyNames(Object.prototype).sort();
    dropIgnoredObservations(
      [obs("__proto__", 1, 2), obs("constructor", 1, 2)],
      [ignore(0, 10, "__proto__", "constructor", "toString")],
    );
    expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(before);
    expect(({} as Record<string, unknown>)["a.b"]).toBeUndefined();
    expect(Object.keys(Object.prototype)).toEqual([]);
  });
});
