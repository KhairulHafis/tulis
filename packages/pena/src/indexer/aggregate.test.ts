import { describe, expect, it } from "vitest";
import type { DocType } from "../doc-types/resolve-doc-type.js";
import type { Observation } from "../extract/observation.js";
import {
  countDocs,
  settleCounts,
  summariseAnalysis,
  type ObservationCounts,
} from "./aggregate.js";
import type { AnalysedDoc } from "./doc-analysis.js";

function counts(
  entries: Record<string, Record<string, number>>,
): ObservationCounts {
  return new Map(
    Object.entries(entries).map(([dimension, values]) => [
      dimension,
      new Map(Object.entries(values)),
    ]),
  );
}

const GUIDE: DocType = { from: "frontmatter", type: "guide" };
const NONE: DocType = { from: "none" };

describe("countDocs", () => {
  it("counts observations per value and docs once per value", () => {
    const result = countDocs([
      { docType: GUIDE, counts: counts({ "a.b": { x: 3, y: 1 } }) },
      { docType: GUIDE, counts: counts({ "a.b": { x: 2 } }) },
    ]);
    expect(result.repo.docs).toBe(2);
    expect(result.repo.dimensions.get("a.b")?.get("x")).toEqual({
      observations: 5,
      docs: 2,
    });
    expect(result.repo.dimensions.get("a.b")?.get("y")).toEqual({
      observations: 1,
      docs: 1,
    });
    expect(result.docTypes.get("guide")?.docs).toBe(2);
  });

  it("counts a doc of type none in the repo only", () => {
    const result = countDocs([
      { docType: NONE, counts: counts({ "a.b": { x: 1 } }) },
      { docType: GUIDE, counts: counts({ "a.b": { x: 1 } }) },
    ]);
    expect(result.untypedDocs).toBe(1);
    expect(result.repo.docs).toBe(2);
    expect(result.repo.dimensions.get("a.b")?.get("x")?.docs).toBe(2);
    expect(
      result.docTypes.get("guide")?.dimensions.get("a.b")?.get("x")?.docs,
    ).toBe(1);
    expect([...result.docTypes.keys()]).toEqual(["guide"]);
  });

  it("counts how docs were assigned a type, rules by index", () => {
    const rule = (index: number): DocType => ({
      from: "rule",
      type: "ref",
      rule: index,
    });
    const result = countDocs(
      [
        GUIDE,
        { from: "folder", type: "ref" } as DocType,
        rule(10),
        rule(2),
        rule(10),
        { from: "folder", type: "ref" } as DocType,
      ].map((docType) => ({ docType, counts: counts({}) })),
    );
    expect(result.docTypes.get("guide")?.assignedBy).toEqual({
      frontmatter: 1,
      folder: 0,
      rules: new Map(),
    });
    const ref = result.docTypes.get("ref");
    expect(ref?.docs).toBe(5);
    expect(ref?.assignedBy.frontmatter).toBe(0);
    expect(ref?.assignedBy.folder).toBe(2);
    // Numeric order: 2 before 10.
    expect([...(ref?.assignedBy.rules ?? [])]).toEqual([
      [2, 1],
      [10, 2],
    ]);
  });

  it("sorts doc types, dimensions and values by string order", () => {
    const result = countDocs([
      {
        docType: { from: "folder", type: "zeta" },
        counts: counts({ "b.x": { y: 1, a: 1 }, "a.x": { b: 1 } }),
      },
      {
        docType: { from: "folder", type: "alpha" },
        counts: counts({ "b.x": { m: 1 } }),
      },
    ]);
    expect([...result.docTypes.keys()]).toEqual(["alpha", "zeta"]);
    expect([...result.repo.dimensions.keys()]).toEqual(["a.x", "b.x"]);
    expect([...(result.repo.dimensions.get("b.x")?.keys() ?? [])]).toEqual([
      "a",
      "m",
      "y",
    ]);
  });

  it("gives empty counts for no docs", () => {
    const result = countDocs([]);
    expect(result.repo).toEqual({ docs: 0, dimensions: new Map() });
    expect(result.docTypes.size).toBe(0);
    expect(result.untypedDocs).toBe(0);
  });
});

function observation(dimension: string, value: string): Observation {
  return { dimension, value, range: { start: 0, end: 1 }, line: 1, text: "x" };
}

const ANALYSIS: AnalysedDoc = {
  kind: "analysed",
  syntax: "markdown",
  frontmatter: undefined,
  observations: [
    observation("heading.case.h1", "title"),
    observation("heading.case.h2plus", "title"),
    observation("heading.case.h2plus", "title"),
    observation("term.x", "a"),
    observation("term.x", "a"),
  ],
  titleHeadings: [
    { observation: 0, keys: ["kubernetes"] },
    { observation: 1, keys: ["agent", "pool"] },
  ],
  wordCase: [["kubernetes", 3, 1]],
  problems: [],
};

describe("summariseAnalysis and settleCounts", () => {
  it("sets pending title headings aside and counts the rest", () => {
    const summary = summariseAnalysis(ANALYSIS);
    expect(summary.counts).toEqual(
      counts({ "heading.case.h2plus": { title: 1 }, "term.x": { a: 2 } }),
    );
    expect(summary.pending).toEqual([
      { dimension: "heading.case.h1", keys: ["kubernetes"] },
      { dimension: "heading.case.h2plus", keys: ["agent", "pool"] },
    ]);
    expect(summary.wordCase.get("kubernetes")).toEqual({ upper: 3, lower: 1 });
  });

  it("keeps a heading as title unless every key is a proper noun", () => {
    const summary = summariseAnalysis(ANALYSIS);
    expect(settleCounts(summary, new Set())).toEqual(
      counts({
        "heading.case.h1": { title: 1 },
        "heading.case.h2plus": { title: 2 },
        "term.x": { a: 2 },
      }),
    );
    expect(settleCounts(summary, new Set(["kubernetes", "agent"]))).toEqual(
      counts({ "heading.case.h2plus": { title: 2 }, "term.x": { a: 2 } }),
    );
    expect(
      settleCounts(summary, new Set(["kubernetes", "agent", "pool"])),
    ).toEqual(
      counts({ "heading.case.h2plus": { title: 1 }, "term.x": { a: 2 } }),
    );
  });

  it("does not change the summary when settling", () => {
    const summary = summariseAnalysis(ANALYSIS);
    settleCounts(summary, new Set(["kubernetes"]));
    expect(summary.counts.get("heading.case.h1")).toBeUndefined();
    expect(summary.pending.length).toBe(2);
  });
});
