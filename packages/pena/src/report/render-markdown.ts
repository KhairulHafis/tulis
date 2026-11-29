/**
 * The house style report as Markdown for people. All text from the repo is
 * escaped (see markdown-escape.ts); the rest is wording fixed here.
 */
import { describeCommitAge, formatCommitDay } from "./commit-age.js";
import {
  CATEGORY_ORDER,
  categoryOf,
  categoryTitle,
  dimensionLabel,
  sectionLabel,
  valueLabel,
} from "./display-names.js";
import { escapeMarkdownText, markdownLink } from "./markdown-escape.js";
import type {
  CommonSection,
  HouseStyleReport,
  ReportDimension,
  ReportDocType,
  ReportValue,
} from "./report-model.js";

/** Most doc type rows in the table. */
const MAX_DOC_TYPE_ROWS = 50;
const TABLE_HEADER = [
  "| Convention | Result | Share | Uses | Docs | Evidence |",
  "| --- | --- | --- | --- | --- | --- |",
];

/** 1200 becomes "1,200", on every machine. */
function formatCount(n: number): string {
  const digits = String(Math.trunc(Math.abs(n)));
  let out = "";
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ",";
    out += digits.charAt(i);
  }
  return n < 0 ? "-" + out : out;
}

function plural(n: number, noun: string): string {
  return `${formatCount(n)} ${noun}${n === 1 ? "" : "s"}`;
}

/** Whole percent, rounded down; "<1%" for a share above 0 but under 1%. */
function formatShare(share: number): string {
  const percent = Math.min(100, Math.max(0, share * 100));
  if (percent > 0 && percent < 1) return "<1%";
  // The small allowance absorbs float noise such as 0.58 * 100 = 57.999...
  return `${String(Math.floor(percent + 1e-9))}%`;
}

function shortRef(ref: string): string {
  for (const prefix of ["refs/remotes/", "refs/heads/"]) {
    if (ref.startsWith(prefix)) return ref.slice(prefix.length);
  }
  return ref;
}

function evidenceLinks(value: ReportValue | undefined): string[] {
  if (value === undefined) return [];
  return value.evidence.map((pointer) =>
    markdownLink(
      `${pointer.file}:${String(pointer.line)}`,
      pointer.file,
      pointer.line,
    ),
  );
}

function conventionRow(dimension: ReportDimension): string {
  const [first, second] = dimension.values;
  const name = dimension.dimension;
  const winner =
    dimension.winner === undefined
      ? undefined
      : dimension.values.find((v) => v.value === dimension.winner);
  const top = dimension.status === "convention" ? (winner ?? first) : first;

  let result: string;
  let evidence: string[] = [];
  if (dimension.status === "convention") {
    result =
      dimension.winner === undefined
        ? "No clear convention"
        : valueLabel(name, dimension.winner);
    evidence = evidenceLinks(top);
  } else if (dimension.status === "too-few-docs") {
    result = "Too few docs";
  } else {
    const shown = [first, second].flatMap((v) => (v ? [v] : []));
    result = "No clear convention";
    if (shown.length > 0) {
      const parts = shown.map(
        (v) => `${valueLabel(name, v.value)} ${formatShare(v.share)}`,
      );
      result += `: ${parts.join(", ")}`;
    }
    evidence = shown.flatMap((v) => evidenceLinks(v));
  }

  const share = top === undefined ? "" : formatShare(top.share);
  const uses =
    top === undefined
      ? ""
      : `${formatCount(top.observations)} of ${formatCount(dimension.totalObservations)}`;
  const docs = top === undefined ? "" : formatCount(top.docs);
  return `| ${[dimensionLabel(name), result, share, uses, docs, evidence.join(", ")].join(" | ")} |`;
}

function conventionTable(dimensions: readonly ReportDimension[]): string {
  return [...TABLE_HEADER, ...dimensions.map(conventionRow)].join("\n");
}

function sectionList(
  sections: readonly CommonSection[],
  scopeDocs: number,
): string {
  return sections
    .map(
      (s) =>
        `- ${sectionLabel(s.name)}: ${formatCount(s.docs)} of ${plural(scopeDocs, "doc")} (${formatShare(s.share)})`,
    )
    .join("\n");
}

function assignedBy(
  docType: ReportDocType,
  frontmatterKey: string | undefined,
): string {
  const parts: string[] = [];
  if (docType.assignedBy.frontmatter > 0) {
    const key =
      frontmatterKey === undefined
        ? ""
        : ` ${escapeMarkdownText(frontmatterKey)}`;
    parts.push(
      `frontmatter${key} (${formatCount(docType.assignedBy.frontmatter)})`,
    );
  }
  if (docType.assignedBy.folder > 0) {
    parts.push(`folder (${formatCount(docType.assignedBy.folder)})`);
  }
  for (const rule of docType.assignedBy.rules) {
    const globs = rule.include.map(escapeMarkdownText).join(", ");
    parts.push(
      `rule ${formatCount(rule.rule)} ${globs} (${formatCount(rule.docs)})`,
    );
  }
  return parts.join(", ");
}

function categorySections(report: HouseStyleReport): string[] {
  const blocks: string[] = [];
  for (const category of CATEGORY_ORDER) {
    const dimensions = report.repo.dimensions.filter(
      (d) => categoryOf(d.dimension) === category,
    );
    if (dimensions.length === 0) continue;
    blocks.push(`## ${categoryTitle(category)}`, conventionTable(dimensions));
  }
  return blocks;
}

function docTypeSections(report: HouseStyleReport): string[] {
  if (report.docTypes.length === 0) return [];
  const shown = report.docTypes.slice(0, MAX_DOC_TYPE_ROWS);
  const rows = shown.map((t) => {
    const counts = t.ownCounts
      ? "Own"
      : `Whole repo (fewer than ${plural(report.settings.docTypeMinDocs, "doc")})`;
    return `| ${[
      escapeMarkdownText(t.type),
      formatCount(t.docs),
      assignedBy(t, report.settings.frontmatterKey),
      counts,
    ].join(" | ")} |`;
  });
  const blocks = [
    "## Doc types",
    [
      "| Doc type | Docs | Assigned by | Counts used |",
      "| --- | --- | --- | --- |",
      ...rows,
    ].join("\n"),
  ];
  const cut = report.docTypes.slice(MAX_DOC_TYPE_ROWS);
  if (cut.length > 0) {
    const cutDocs = cut.reduce((sum, t) => sum + t.docs, 0);
    blocks.push(
      `and ${plural(cut.length, "more doc type")} with ${plural(cutDocs, "doc")}`,
    );
  }
  for (const t of report.docTypes) {
    if (!t.ownCounts) continue;
    if (t.differences.length === 0 && t.commonSections.length === 0) continue;
    blocks.push(`### ${escapeMarkdownText(t.type)}`);
    if (t.differences.length > 0) {
      blocks.push(
        "Conventions that differ from the whole repo:",
        conventionTable(t.differences),
      );
    }
    if (t.commonSections.length > 0) {
      blocks.push("Common sections:", sectionList(t.commonSections, t.docs));
    }
  }
  return blocks;
}

function notCounted(report: HouseStyleReport): string[] {
  const t = report.totals;
  const lines: string[] = [];
  const add = (n: number, text: string): void => {
    if (n !== 0) lines.push(`- ${text}`);
  };
  add(t.skipped, `${plural(t.skipped, "doc")} skipped`);
  add(t.nonEnglish, plural(t.nonEnglish, "non-English doc"));
  add(t.tooLarge, `${plural(t.tooLarge, "file")} too large`);
  add(t.missing, plural(t.missing, "missing file"));
  add(t.untypedDocs, `${plural(t.untypedDocs, "doc")} with no doc type`);
  add(
    report.evidenceUnavailableDocs,
    `${plural(report.evidenceUnavailableDocs, "doc")} whose evidence could not be read`,
  );
  return lines.length === 0 ? [] : ["## Not counted", lines.join("\n")];
}

export function renderReportMarkdown(
  report: HouseStyleReport,
  options: { readonly now?: Date } = {},
): string {
  const now = options.now ?? new Date();
  const blocks: string[] = ["# House style report"];
  const { branch, ref, commit, committedAt } = report.prod;
  const day = escapeMarkdownText(formatCommitDay(committedAt));
  const age = escapeMarkdownText(describeCommitAge(committedAt, now));
  blocks.push(
    `Prod: branch ${escapeMarkdownText(branch)}, ref ${escapeMarkdownText(shortRef(ref))}, commit ${escapeMarkdownText(commit.slice(0, 7))}, as of ${day} (${age}).`,
  );
  let summary = `Tulis learned ${plural(report.conventionCount, "convention")} from ${plural(report.totals.analysedDocs, "doc")}.`;
  if (report.tooFewDocs !== undefined) {
    summary += ` Tulis needs at least ${plural(report.tooFewDocs.needed, "doc")} to learn conventions and found ${formatCount(report.tooFewDocs.found)}. The report still lists what it found.`;
  }
  blocks.push(summary);
  const percent = String(Math.round(report.settings.threshold * 100));
  blocks.push(
    `A convention needs ${percent}% of uses, seen in at least ${plural(report.settings.minDocs, "doc")}.`,
  );
  blocks.push(...categorySections(report));
  if (report.repo.commonSections.length > 0) {
    blocks.push(
      "## Common sections",
      sectionList(report.repo.commonSections, report.repo.docs),
    );
  }
  blocks.push(...docTypeSections(report), ...notCounted(report));
  const text = blocks.join("\n\n");
  return (
    text
      .split("\n")
      .map((line) => line.trimEnd())
      .join("\n") + "\n"
  );
}
