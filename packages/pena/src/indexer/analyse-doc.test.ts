import { describe, expect, it } from "vitest";
import type { VariantGroup } from "../config/variants-types.js";
import { createBuiltInExtractors } from "../extract/built-in-extractors.js";
import { createExtractorRegistry } from "../extract/registry.js";
import { runExtractors } from "../extract/run-extractors.js";
import { countWordCase } from "../headings/proper-nouns.js";
import { prepareDoc } from "../prepare/prepare-doc.js";
import { analyseDoc } from "./analyse-doc.js";
import { parseDocAnalysis } from "./analysis-entry.js";
import { MAX_TITLE_HEADING_KEYS, type DocAnalysis } from "./doc-analysis.js";

const groups: VariantGroup[] = [
  {
    id: "sign-in",
    kind: "synonym",
    variants: ["sign in", "log in"],
    source: "team",
  },
];
const registry = createExtractorRegistry(createBuiltInExtractors({ groups }));

function analysed(text: string, syntax: "markdown" | "mdx" = "markdown") {
  const result = analyseDoc(text, syntax, { registry });
  if (result.kind !== "analysed") throw new Error("not analysed");
  return result;
}

function titleKeysOf(result: ReturnType<typeof analysed>, line: number) {
  const found = result.titleHeadings.find(
    (heading) => result.observations[heading.observation]?.line === line,
  );
  return found?.keys;
}

const DOC =
  "---\ntitle: Working With Secrets\nlayout: doc\n---\n\n" +
  "# Working With Secrets\n\nPlease log in to the Console. Use the Console.\n\n" +
  "## Deploy the Cloud Server\n\n## Install the agent\n\n## Setup Tools\n";

describe("analyseDoc", () => {
  it("has the observations of runExtractors on prepareDoc", () => {
    for (const syntax of ["markdown", "mdx"] as const) {
      const doc = prepareDoc(DOC, syntax);
      if (doc.kind !== "prepared") throw new Error("not prepared");
      const expected = runExtractors(registry, doc);
      const result = analysed(DOC, syntax);
      expect(result.syntax).toBe(syntax);
      expect(result.observations).toEqual(expected.observations);
      expect(result.problems).toEqual(expected.problems);
      expect(result.observations.length).toBeGreaterThan(3);
    }
  });

  it("points titleHeadings at title heading observations with their keys", () => {
    const result = analysed(DOC);
    const titles = result.observations
      .map((observation, index) => ({ observation, index }))
      .filter(
        ({ observation }) =>
          observation.dimension.startsWith("heading.case.") &&
          observation.value === "title",
      );
    expect(titles.length).toBe(3);
    expect(result.titleHeadings.map((heading) => heading.observation)).toEqual(
      titles.map(({ index }) => index),
    );
    // One heading with one key, one with two keys, one more with one key.
    expect(result.titleHeadings.map((heading) => heading.keys)).toEqual([
      ["secrets"],
      ["cloud", "server"],
      ["tools"],
    ]);
    // The sentence-case heading is not listed.
    expect(
      result.observations.some((o) => o.line === 12 && o.value === "sentence"),
    ).toBe(true);
    expect(titleKeysOf(result, 12)).toBeUndefined();
  });

  it("leaves out a heading with too many keys or a key too long", () => {
    const many = Array.from(
      { length: MAX_TITLE_HEADING_KEYS + 1 },
      (_, index) =>
        "W" +
        String.fromCharCode(97 + (index % 26)) +
        "y" +
        "x".repeat(Math.floor(index / 26)),
    );
    const atLimit = many.slice(0, MAX_TITLE_HEADING_KEYS);
    const long = "A" + "b".repeat(100);
    const text =
      "## Intro " +
      many.join(" ") +
      "\n\n" +
      "## Intro " +
      atLimit.join(" ") +
      "\n\n" +
      "## Intro " +
      long +
      "\n\n" +
      "## Intro " +
      "A" +
      "b".repeat(99) +
      "\n";
    const result = analysed(text);
    const titles = result.observations.filter(
      (observation) => observation.value === "title",
    );
    expect(titles.length).toBe(4);
    expect(result.titleHeadings.length).toBe(2);
    expect(result.titleHeadings[0]?.keys.length).toBe(MAX_TITLE_HEADING_KEYS);
    expect(result.titleHeadings[1]?.keys).toEqual(["a" + "b".repeat(99)]);
  });

  it("sorts keys and word counts in plain string order", () => {
    const eRing = String.fromCodePoint(0xc5);
    const eAcute = String.fromCodePoint(0xc9);
    const words = ["Zebra", eAcute + "mile", eRing + "ngstr", "Apple"];
    const text =
      "## Intro " +
      words.join(" ") +
      "\n\nWe saw " +
      words.join(" and ") +
      ".\n";
    const result = analysed(text);
    const sorted = [
      "apple",
      "zebra",
      eRing.toLowerCase() + "ngstr",
      eAcute.toLowerCase() + "mile",
    ];
    expect(result.titleHeadings[0]?.keys).toEqual(sorted);
    expect(result.wordCase.map((entry) => entry[0])).toEqual([
      sorted[0],
      "saw",
      ...sorted.slice(1),
    ]);
  });

  it("stores word counts as sorted triples equal to countWordCase", () => {
    const result = analysed(DOC);
    const doc = prepareDoc(DOC, "markdown");
    if (doc.kind !== "prepared") throw new Error("not prepared");
    const expected = [...countWordCase(doc)]
      .map(([key, count]) => [key, count.upper, count.lower])
      .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1));
    expect(result.wordCase).toEqual(expected);
    expect(result.wordCase).toContainEqual(["console", 2, 0]);
  });

  it("stores frontmatter as pairs in source order", () => {
    expect(analysed(DOC).frontmatter).toEqual({
      format: "yaml",
      fields: [
        ["title", "Working With Secrets"],
        ["layout", "doc"],
      ],
    });
    expect(analysed("# Title\n\nText here.\n").frontmatter).toBeUndefined();
  });

  it("gives a SkippedAnalysis like the preparer for skipped docs", () => {
    const cases: [string, "markdown" | "mdx"][] = [
      ["Text.\n\n<div>\n\nMore.\n", "mdx"],
      ["---\nlang: ja\n---\n\nText.\n", "markdown"],
    ];
    for (const [text, syntax] of cases) {
      const prepared = prepareDoc(text, syntax);
      if (prepared.kind !== "skipped") throw new Error("not skipped");
      expect(analyseDoc(text, syntax, { registry })).toEqual({
        kind: "skipped",
        syntax,
        reason: prepared.reason,
        message: prepared.message,
        line: prepared.line,
        column: prepared.column,
      });
    }
  });

  it("survives a JSON round trip", () => {
    const results: DocAnalysis[] = [
      analysed(DOC),
      analysed(DOC, "mdx"),
      analyseDoc("Text.\n\n<div>\n\nMore.\n", "mdx", { registry }),
    ];
    for (const result of results) {
      expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    }
  });

  it("stores only what the entry check accepts", () => {
    const longKey = "k".repeat(1001);
    const text =
      `---\ntitle: Setup\n${longKey}: value\nlayout: doc\n---\n\n` +
      "# Setup\n\nPlease log in.\n";
    const result = analysed(text);
    expect(result.frontmatter?.fields).toEqual([
      ["title", "Setup"],
      ["layout", "doc"],
    ]);
    const docs: [string, "markdown" | "mdx"][] = [
      [text, "markdown"],
      [DOC, "markdown"],
      [DOC, "mdx"],
      ["Text.\n\n<div>\n\nMore.\n", "mdx"],
      ["---\nlang: ja\n---\n\nText.\n", "markdown"],
    ];
    for (const [source, syntax] of docs) {
      const analysis = analyseDoc(source, syntax, { registry });
      const stored = JSON.parse(JSON.stringify(analysis)) as unknown;
      expect(parseDocAnalysis(stored)).toEqual(analysis);
    }
  });
});
