import { describe, expect, it } from "vitest";
import { parseReviewFile } from "./review-parse.js";

function file(...lines: string[]): string {
  return ["version: 1", ...lines, ""].join("\n");
}

function candidate(key: string, ...fields: string[]): string[] {
  return [
    `  - key: "${key}"`,
    ...fields.map((field) => `    ${field}`),
    `    id: "${key}"`,
    "    kind: synonym",
    '    variants: ["aa", "bb"]',
  ];
}

function decisionOf(decisionLine: string | undefined) {
  const fields = decisionLine === undefined ? [] : [decisionLine];
  const result = parseReviewFile(
    file("candidates:", ...candidate("kolo", ...fields)),
  );
  return {
    errors: result.errors,
    decision: result.decisions.candidates[0]?.decision,
  };
}

describe("parseReviewFile: decisions", () => {
  it.each([
    ["decision:", undefined],
    ["decision: null", undefined],
    ['decision: ""', undefined],
    ['decision: "  "', undefined],
    [undefined, undefined],
    ['decision: "Accept "', "accept"],
    ["decision: reject", "reject"],
    ["decision: ACCEPT", "accept"],
  ] as const)("reads %s", (line, expected) => {
    expect(decisionOf(line)).toEqual({ errors: [], decision: expected });
  });

  it("rejects any other decision with the line", () => {
    const { errors } = decisionOf("decision: maybe");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain(
      "decision must be accept, reject or empty",
    );
    expect(errors[0]?.line).toBe(4);
    expect(decisionOf("decision: 5").errors).toHaveLength(1);
    expect(decisionOf("decision: true").errors).toHaveLength(1);
  });

  it("reads a verb-noun candidate and added groups", () => {
    const result = parseReviewFile(
      file(
        "candidates:",
        '  - key: "setup"',
        "    decision: accept",
        '    id: "setup"',
        "    kind: verb-noun",
        '    noun: "setup"',
        '    verb: "set up"',
        "    uses: 4",
        "    spellings: []",
        "added:",
        '  - id: "other"',
        "    kind: synonym",
        '    variants: ["x1", "x2"]',
      ),
    );
    expect(result.errors).toEqual([]);
    expect(result.decisions).toEqual({
      candidates: [
        {
          key: "setup",
          decision: "accept",
          group: {
            id: "setup",
            kind: "verb-noun",
            noun: "setup",
            verb: "set up",
          },
        },
      ],
      added: [{ id: "other", kind: "synonym", variants: ["x1", "x2"] }],
    });
  });

  it("accepts a missing or null candidates and added", () => {
    for (const text of [
      "version: 1\n",
      "version: 1\ncandidates:\nadded:\n",
      "version: 1\ncandidates: []\nadded: []\nrepos: []\n",
    ]) {
      const result = parseReviewFile(text);
      expect(result.errors).toEqual([]);
      expect(result.decisions).toEqual({ candidates: [], added: [] });
    }
  });
});

describe("parseReviewFile: mistakes", () => {
  it("suggests the right key for a typo and never loses a decision silently", () => {
    const result = parseReviewFile(
      file("candidates:", ...candidate("kolo", "decison: accept")),
    );
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toBe(
      '"decison" is not a setting Tulis knows here. Did you mean "decision"?',
    );
    expect(result.errors[0]?.line).toBe(4);
  });

  it("reports unknown top-level keys and added keys", () => {
    const result = parseReviewFile(
      file(
        "candidate: []",
        "added:",
        '  - id: "x1"',
        "    kind: synonym",
        '    variants: ["a1", "b1"]',
        "    enabled: false",
      ),
    );
    expect(result.errors.map((e) => e.message)).toEqual([
      '"candidate" is not a setting Tulis knows here. Did you mean "candidates"?',
      '"enabled" is not a setting Tulis knows here.',
    ]);
  });

  it("refuses source and enabled on a group", () => {
    const result = parseReviewFile(
      file(
        "candidates:",
        ...candidate("kolo", "source: discovered", "enabled: true"),
      ),
    );
    expect(result.errors).toHaveLength(2);
    expect(result.errors[0]?.message).toContain('"source" is not a setting');
  });

  it("reports a repeated key", () => {
    const result = parseReviewFile(
      file("candidates:", ...candidate("kolo"), ...candidate("kolo")),
    );
    expect(result.errors).toHaveLength(2);
    expect(result.errors[0]?.message).toBe(
      "candidates[2].key is already used by candidates[1]. Each candidate can appear once.",
    );
    expect(result.decisions.candidates).toHaveLength(1);
  });

  it("reports an id used twice across candidates and added", () => {
    const result = parseReviewFile(
      file(
        "candidates:",
        ...candidate("kolo"),
        "added:",
        '  - id: "kolo"',
        "    kind: synonym",
        '    variants: ["a1", "b1"]',
      ),
    );
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toBe(
      "added[1].id is already used by candidates[1]. Each id can be used once.",
    );
    expect(result.errors[0]?.line).toBe(8);
  });

  it("reports a bad group with the file line and the review's own names", () => {
    const result = parseReviewFile(
      file(
        "candidates:",
        '  - key: "kolo"',
        '    id: "Bad Id"',
        "    kind: synonym",
        '    variants: ["only"]',
      ),
    );
    expect(result.errors.map((e) => [e.line, e.message])).toEqual([
      [
        4,
        "candidates[1].id must be lower-case letters and digits, with single `-` between parts, up to 64 characters.",
      ],
      [6, "candidates[1].variants must have from 2 to 20 words."],
    ]);
    expect(result.decisions.candidates).toEqual([]);
  });

  it("needs a key", () => {
    const result = parseReviewFile(
      file(
        "candidates:",
        '  - id: "kolo"',
        "    kind: synonym",
        '    variants: ["a1", "b1"]',
      ),
    );
    expect(result.errors[0]?.message).toBe(
      "candidates[1].key must be a non-empty word.",
    );
  });

  it("checks entries that are not maps and lists that are not lists", () => {
    expect(
      parseReviewFile(file("candidates:", "  - hello", "added: 5")).errors.map(
        (e) => e.message,
      ),
    ).toEqual([
      "candidates[1] must be a map with a key, a decision and the group's words.",
      "added must be a list.",
    ]);
  });
});

describe("parseReviewFile: version and shape", () => {
  it("needs version 1", () => {
    expect(parseReviewFile("candidates: []\n").errors[0]?.message).toBe(
      "The version line is missing. Add `version: 1` at the top.",
    );
    expect(parseReviewFile("version:\n").errors).toHaveLength(1);
    expect(parseReviewFile("version: 0\n").errors[0]?.message).toBe(
      "version must be a whole number, 1 or more.",
    );
    expect(parseReviewFile('version: "1"\n').errors).toHaveLength(1);
  });

  it("says a newer file was made by a newer Tulis", () => {
    expect(parseReviewFile("version: 2\n").errors[0]?.message).toContain(
      "newer version of Tulis",
    );
  });

  it("refuses text that is not a map", () => {
    for (const text of [
      "- a\n- b\n",
      "just text\n",
      "",
      "# only a comment\n",
    ]) {
      const result = parseReviewFile(text);
      expect(result.errors).toHaveLength(1);
      expect(result.decisions).toEqual({ candidates: [], added: [] });
    }
  });

  it("reports bad YAML with its line and never throws", () => {
    const result = parseReviewFile("version: 1\ncandidates: [\n");
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toMatch(/^Not valid YAML: /);
    expect(result.errors[0]?.line).toBeGreaterThan(1);
  });
});
