import { describe, expect, it } from "vitest";
import { renderReportMarkdown } from "./render-markdown.js";
import type {
  CommonSection,
  HouseStyleReport,
  ReportDimension,
  ReportDocType,
  ReportValue,
} from "./report-model.js";

function value(
  name: string,
  observations: number,
  docs: number,
  share: number,
  evidence: ReportValue["evidence"] = [],
): ReportValue {
  return { value: name, observations, docs, share, evidence };
}

function dimension(
  name: string,
  status: ReportDimension["status"],
  winner: string | undefined,
  totalObservations: number,
  values: readonly ReportValue[],
): ReportDimension {
  return {
    dimension: name,
    status,
    winner,
    totalObservations,
    values,
    otherValues: 0,
    otherObservations: 0,
  };
}

function docType(
  overrides: Partial<ReportDocType> & { type: string },
): ReportDocType {
  return {
    docs: 10,
    assignedBy: { frontmatter: 0, folder: 0, rules: [] },
    ownCounts: true,
    differences: [],
    commonSections: [],
    ...overrides,
  };
}

function section(name: string, docs: number, share: number): CommonSection {
  return { name, docs, share };
}

const NOW = new Date("2026-11-29T14:03:11+01:00");

function baseReport(
  overrides: Partial<HouseStyleReport> = {},
): HouseStyleReport {
  return {
    prod: {
      branch: "main",
      ref: "refs/remotes/origin/main",
      commit: "0123456789abcdef0123456789abcdef01234567",
      committedAt: "2026-11-26T14:03:11+01:00",
    },
    settings: {
      threshold: 0.8,
      minDocs: 5,
      docTypeMinDocs: 5,
      frontmatterKey: undefined,
    },
    totals: {
      listedDocs: 0,
      analysedDocs: 0,
      skipped: 0,
      nonEnglish: 0,
      tooLarge: 0,
      missing: 0,
      untypedDocs: 0,
    },
    tooFewDocs: undefined,
    conventionCount: 0,
    repo: { docs: 0, dimensions: [], commonSections: [] },
    docTypes: [],
    evidenceUnavailableDocs: 0,
    ...overrides,
  };
}

function fullReport(): HouseStyleReport {
  const shellEvidence = [{ file: "docs/my guide/a (1).md", line: 7 }];
  const repoDimensions: ReportDimension[] = [
    dimension("zzz.custom", "convention", "odd|value", 10, [
      value("odd|value", 10, 4, 1),
    ]),
    dimension("term.sign-in", "convention", "sign in", 40, [
      value("sign in", 38, 20, 0.95, [
        { file: "docs/a.md", line: 3 },
        { file: "docs/b.md", line: 9 },
      ]),
      value("log in", 2, 2, 0.05),
    ]),
    dimension("term.sign-in.verb", "no-clear-convention", undefined, 20, [
      value("sign in", 11, 6, 0.55, [{ file: "docs/c.md", line: 1 }]),
      value("log in", 9, 5, 0.45, [{ file: "docs/d.md", line: 2 }]),
      value("login", 0, 0, 0),
    ]),
    dimension("phrasing.purpose-clause", "too-few-docs", undefined, 3, [
      value("start", 2, 2, 0.6667),
      value("end", 1, 1, 0.3333),
    ]),
    dimension("heading.case.h1", "convention", "sentence", 1200, [
      value("sentence", 1130, 1100, 0.9417, [{ file: "docs/h.md", line: 1 }]),
      value("title", 70, 60, 0.0583),
    ]),
    dimension("heading.case.h2plus", "no-clear-convention", undefined, 1000, [
      value("sentence", 796, 700, 0.796),
      value("title", 204, 200, 0.204),
    ]),
    dimension("procedure.numbering", "convention", "sequential", 300, [
      value("sequential", 299, 100, 0.9967),
      value("all-ones", 1, 1, 0.004),
    ]),
    dimension("admonition.syntax", "convention", "github-alert", 50, [
      value("github-alert", 50, 25, 1),
    ]),
    dimension("code.lang-name.shell", "convention", "bash", 100, [
      value("bash", 90, 40, 0.9),
    ]),
    dimension("code.lang-tag", "convention", "present", 10, [
      value("present", 10, 5, 1, shellEvidence),
    ]),
    dimension("ui.format", "convention", "bold", 10, [value("bold", 10, 5, 1)]),
    dimension("shape.intro", "no-clear-convention", undefined, 0, []),
  ];
  return baseReport({
    prod: {
      branch: "main",
      ref: "refs/remotes/origin/main",
      commit: "0123456789abcdef0123456789abcdef01234567",
      committedAt: "2026-11-26T14:03:11+01:00",
    },
    settings: {
      threshold: 0.8,
      minDocs: 5,
      docTypeMinDocs: 5,
      frontmatterKey: "content_type",
    },
    totals: {
      listedDocs: 1500,
      analysedDocs: 1200,
      skipped: 3,
      nonEnglish: 200,
      tooLarge: 1,
      missing: 2,
      untypedDocs: 40,
    },
    conventionCount: 23,
    evidenceUnavailableDocs: 4,
    repo: {
      docs: 948,
      dimensions: repoDimensions,
      commonSections: [
        section("prerequisites", 61, 0.0643),
        section("whatsnext", 500, 0.5274),
        section("troubleshooting", 9, 0.0095),
      ],
    },
    docTypes: [
      docType({
        type: "tutorial",
        docs: 19,
        assignedBy: {
          frontmatter: 12,
          folder: 3,
          rules: [{ rule: 1, include: ["docs/api/**", "ref/*.md"], docs: 4 }],
        },
        differences: [
          dimension("heading.case.h1", "convention", "title", 20, [
            value("title", 20, 10, 1, [{ file: "docs/t.md", line: 1 }]),
          ]),
        ],
        commonSections: [section("objectives", 12, 0.6316)],
      }),
      docType({
        type: "concept",
        docs: 3,
        ownCounts: false,
        assignedBy: { frontmatter: 0, folder: 3, rules: [] },
      }),
      docType({ type: "empty", docs: 1, ownCounts: true }),
    ],
  });
}

describe("renderReportMarkdown", () => {
  it("says how old the prod snapshot is, from the given now", () => {
    const line = (now: Date): string | undefined =>
      renderReportMarkdown(baseReport(), { now })
        .split("\n")
        .find((l) => l.startsWith("Prod:"));
    expect(line(new Date("2026-11-29T14:03:11+01:00"))).toBe(
      "Prod: branch main, ref origin/main, commit 0123456, as of 26 Nov 2026 (3 days ago).",
    );
    expect(line(new Date("2026-11-26T14:30:00+01:00"))).toBe(
      "Prod: branch main, ref origin/main, commit 0123456, as of 26 Nov 2026 (under an hour ago).",
    );
  });

  it("defaults now to the current time", () => {
    const text = renderReportMarkdown(baseReport());
    expect(text).toMatch(/as of 26 Nov 2026 \(\d+(,\d+)? days ago\)\./);
  });

  it("renders a full report", () => {
    expect(renderReportMarkdown(fullReport(), { now: NOW }))
      .toMatchInlineSnapshot(`
      "# House style report

      Prod: branch main, ref origin/main, commit 0123456, as of 26 Nov 2026 (3 days ago).

      Tulis learned 23 conventions from 1,200 docs.

      A convention needs 80% of uses, seen in at least 5 docs.

      ## Terminology

      | Convention | Result | Share | Uses | Docs | Evidence |
      | --- | --- | --- | --- | --- | --- |
      | Sign in | sign in | 95% | 38 of 40 | 20 | [docs/a.md:3](docs/a.md#L3), [docs/b.md:9](docs/b.md#L9) |
      | Sign in (verb) | No clear convention: sign in 55%, log in 45% | 55% | 11 of 20 | 6 | [docs/c.md:1](docs/c.md#L1), [docs/d.md:2](docs/d.md#L2) |

      ## Phrasing

      | Convention | Result | Share | Uses | Docs | Evidence |
      | --- | --- | --- | --- | --- | --- |
      | Purpose clause position | Too few docs | 66% | 2 of 3 | 2 |  |

      ## Headings

      | Convention | Result | Share | Uses | Docs | Evidence |
      | --- | --- | --- | --- | --- | --- |
      | Page title case | Sentence case | 94% | 1,130 of 1,200 | 1,100 | [docs/h.md:1](docs/h.md#L1) |
      | Lower heading case | No clear convention: Sentence case 79%, Title case 20% | 79% | 796 of 1,000 | 700 |  |

      ## Procedures

      | Convention | Result | Share | Uses | Docs | Evidence |
      | --- | --- | --- | --- | --- | --- |
      | Step numbering | Sequential (\`1. 2. 3.\`) | 99% | 299 of 300 | 100 |  |

      ## Notes and warnings

      | Convention | Result | Share | Uses | Docs | Evidence |
      | --- | --- | --- | --- | --- | --- |
      | Note syntax | GitHub alert (\`> [!NOTE]\`) | 100% | 50 of 50 | 25 |  |

      ## Code blocks

      | Convention | Result | Share | Uses | Docs | Evidence |
      | --- | --- | --- | --- | --- | --- |
      | Language name for shell | bash | 90% | 90 of 100 | 40 |  |
      | Language tag on code blocks | Present | 100% | 10 of 10 | 5 | [docs/my guide/a \\(1\\).md:7](docs/my%20guide/a%20%281%29.md#L7) |

      ## UI labels

      | Convention | Result | Share | Uses | Docs | Evidence |
      | --- | --- | --- | --- | --- | --- |
      | UI label format | Bold | 100% | 10 of 10 | 5 |  |

      ## Page shape

      | Convention | Result | Share | Uses | Docs | Evidence |
      | --- | --- | --- | --- | --- | --- |
      | Intro paragraph after the title | No clear convention |  |  |  |  |

      ## Other

      | Convention | Result | Share | Uses | Docs | Evidence |
      | --- | --- | --- | --- | --- | --- |
      | zzz.custom | odd\\|value | 100% | 10 of 10 | 4 |  |

      ## Common sections

      - Prerequisites: 61 of 948 docs (6%)
      - What's next: 500 of 948 docs (52%)
      - Troubleshooting: 9 of 948 docs (<1%)

      ## Doc types

      | Doc type | Docs | Assigned by | Counts used |
      | --- | --- | --- | --- |
      | tutorial | 19 | frontmatter content\\_type (12), folder (3), rule 1 docs/api/\\*\\*, ref/\\*.md (4) | Own |
      | concept | 3 | folder (3) | Whole repo (fewer than 5 docs) |
      | empty | 1 |  | Own |

      ### tutorial

      Conventions that differ from the whole repo:

      | Convention | Result | Share | Uses | Docs | Evidence |
      | --- | --- | --- | --- | --- | --- |
      | Page title case | Title case | 100% | 20 of 20 | 10 | [docs/t.md:1](docs/t.md#L1) |

      Common sections:

      - Objectives: 12 of 19 docs (63%)

      ## Not counted

      - 3 docs skipped
      - 200 non-English docs
      - 1 file too large
      - 2 missing files
      - 40 docs with no doc type
      - 4 docs whose evidence could not be read
      "
    `);
  });

  it("renders a too-few-docs report with singular wording", () => {
    const report = baseReport({
      tooFewDocs: { found: 1, needed: 5 },
      conventionCount: 1,
      totals: { ...baseReport().totals, analysedDocs: 1 },
      settings: {
        threshold: 0.8,
        minDocs: 1,
        docTypeMinDocs: 5,
        frontmatterKey: undefined,
      },
    });
    expect(renderReportMarkdown(report, { now: NOW })).toMatchInlineSnapshot(`
      "# House style report

      Prod: branch main, ref origin/main, commit 0123456, as of 26 Nov 2026 (3 days ago).

      Tulis learned 1 convention from 1 doc. Tulis needs at least 5 docs to learn conventions and found 1. The report still lists what it found.

      A convention needs 80% of uses, seen in at least 1 doc.
      "
    `);
  });

  it("renders an empty report with no optional sections", () => {
    expect(renderReportMarkdown(baseReport(), { now: NOW }))
      .toMatchInlineSnapshot(`
      "# House style report

      Prod: branch main, ref origin/main, commit 0123456, as of 26 Nov 2026 (3 days ago).

      Tulis learned 0 conventions from 0 docs.

      A convention needs 80% of uses, seen in at least 5 docs.
      "
    `);
  });

  it("uses singular wording in the not counted lines", () => {
    const report = baseReport({
      totals: {
        listedDocs: 6,
        analysedDocs: 1,
        skipped: 1,
        nonEnglish: 1,
        tooLarge: 1,
        missing: 1,
        untypedDocs: 1,
      },
      evidenceUnavailableDocs: 1,
    });
    expect(renderReportMarkdown(report, { now: NOW })).toMatchInlineSnapshot(`
      "# House style report

      Prod: branch main, ref origin/main, commit 0123456, as of 26 Nov 2026 (3 days ago).

      Tulis learned 0 conventions from 1 doc.

      A convention needs 80% of uses, seen in at least 5 docs.

      ## Not counted

      - 1 doc skipped
      - 1 non-English doc
      - 1 file too large
      - 1 missing file
      - 1 doc with no doc type
      - 1 doc whose evidence could not be read
      "
    `);
  });

  it("rounds shares down", () => {
    const report = baseReport({
      repo: {
        docs: 1,
        commonSections: [],
        dimensions: [
          dimension("a.one", "convention", "x", 1000, [
            value("x", 796, 1, 0.796),
          ]),
          dimension("a.two", "convention", "x", 1000, [
            value("x", 4, 1, 0.004),
          ]),
          dimension("a.three", "convention", "x", 1000, [
            value("x", 1000, 1, 1),
          ]),
          dimension("a.four", "convention", "x", 100, [
            value("x", 58, 1, 0.58),
          ]),
          dimension("a.five", "convention", "x", 100, [value("x", 0, 0, 0)]),
        ],
      },
    });
    const rows = renderReportMarkdown(report, { now: NOW })
      .split("\n")
      .filter((line) => line.startsWith("| a"));
    expect(rows.map((r) => r.split(" | ")[2])).toEqual([
      "79%",
      "<1%",
      "100%",
      "58%",
      "0%",
    ]);
  });

  it("uses comma thousands separators", () => {
    const report = baseReport({
      conventionCount: 1234567,
      totals: { ...baseReport().totals, analysedDocs: 1000 },
    });
    expect(renderReportMarkdown(report, { now: NOW })).toContain(
      "Tulis learned 1,234,567 conventions from 1,000 docs.",
    );
  });

  it("cuts the doc type table at 50 rows", () => {
    const docTypes = Array.from({ length: 52 }, (_, i) =>
      docType({ type: `t${String(i)}`, docs: 2, ownCounts: true }),
    );
    const text = renderReportMarkdown(baseReport({ docTypes }));
    const rows = text.split("\n").filter((line) => line.startsWith("| t"));
    expect(rows).toHaveLength(50);
    expect(text).toContain("and 2 more doc types with 4 docs\n");
    const one = renderReportMarkdown(
      baseReport({
        docTypes: [...docTypes.slice(0, 50), docType({ type: "z", docs: 1 })],
      }),
    );
    expect(one).toContain("and 1 more doc type with 1 doc\n");
  });

  it("ends with one newline and has no trailing spaces", () => {
    const text = renderReportMarkdown(fullReport(), { now: NOW });
    expect(text.endsWith("\n")).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
    expect(text).not.toMatch(/ \n/);
    expect(text).not.toMatch(/\r/);
  });
});
