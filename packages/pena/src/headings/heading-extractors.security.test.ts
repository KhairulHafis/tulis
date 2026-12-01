import { describe, expect, it } from "vitest";
import { createExtractorRegistry } from "../extract/registry.js";
import { runExtractors } from "../extract/run-extractors.js";
import { prepareDoc } from "../prepare/prepare-doc.js";
import { createHeadingCaseExtractor } from "./heading-case-extractor.js";

describe("many headings", () => {
  // Preparing 10,010 headings takes a few hundred ms and is most of the wall
  // time under full-suite load, so only the extractor run is timed (about
  // 30 ms alone; the limit leaves more than 10 times for slow CI). The
  // explicit timeout is a backstop for the preparation. A guard, not a proof:
  // a cheap quadratic scan over 10,000 findings takes under 100 ms, which no
  // limit with this much headroom can catch.
  it(
    "hits the 10,000 cap without throwing, quickly",
    { timeout: 30_000 },
    () => {
      const text = "## Install the agent\n".repeat(10_010);
      const doc = prepareDoc(text, "markdown");
      if (doc.kind !== "prepared") throw new Error("not prepared");
      const registry = createExtractorRegistry([createHeadingCaseExtractor()]);
      const started = performance.now();
      const result = runExtractors(registry, doc);
      const elapsed = performance.now() - started;
      expect(result.observations).toHaveLength(10_000);
      expect(result.problems).toEqual([
        { extractorId: "heading.case", kind: "too-many", count: 10 },
      ]);
      expect(elapsed).toBeLessThan(500);
    },
  );

  it("never puts heading text in a value or a problem", () => {
    const doc = prepareDoc("## Secret Phrase Here\n", "markdown");
    if (doc.kind !== "prepared") throw new Error("not prepared");
    const result = runExtractors(
      createExtractorRegistry([createHeadingCaseExtractor()]),
      doc,
    );
    expect(result.observations.map((o) => o.value)).toEqual(["title"]);
    expect(JSON.stringify(result.problems)).not.toContain("Secret");
  });
});
