import { describe, expect, it } from "vitest";
import { expectLinearTime } from "@tulis/testkit";
import { findHugoCodeRanges } from "./hugo-code-ranges.js";

// The units repeat with no blank line, so a whole prepareDoc call would be one
// paragraph thousands of lines long. These time our own scan directly.
const cases: [string, string][] = [
  ["open tags alternating with text", "{{< highlight y >}}\nx\n"],
  ["unclosed open tags", "{{< highlight y >}}\n"],
];

describe("findHugoCodeRanges on hostile input", () => {
  for (const [name, unit] of cases) {
    it("stays linear for " + name, () => {
      expectLinearTime({
        prepare: (size) => {
          const text = unit.repeat(size);
          return () => {
            findHugoCodeRanges(text);
          };
        },
        probe: { size: 4000, limitMs: 100 },
        sizes: [20_000, 40_000, 80_000],
        smallLimitMs: 300,
        largeLimitMs: 500,
        slack: 2,
        floorMs: 50,
      });
    });
  }

  it("finds nothing for unclosed open tags", () => {
    expect(findHugoCodeRanges("{{< highlight y >}}\n".repeat(100))).toEqual([]);
  });
});
