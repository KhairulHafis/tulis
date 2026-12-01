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
/** Most evidence links in one row cell per value (the JSON keeps more). */
const MAX_EVIDENCE_LINKS = 3;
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

/**
 * Whole percent, rounded to the nearest; "<1%" for a share above 0 but under
 * 1%. A share below the threshold never shows at or above the threshold
 * percent (0.796 with threshold 0.8 shows 79%, not 80%). Only a share of
 * exactly 1 shows "100%"; any smaller share that would round to it shows
 * ">99%".
 */
function formatShare(share: number, threshold: number): string {
  const percent = Math.min(100, Math.max(0, share * 100));
  if (percent > 0 && percent < 1) return "<1%";
  // The small allowance absorbs float noise such as 0.58 * 100 = 57.999...
  let whole = Math.round(percent + 1e-9);
  // Only a unanimous share shows 100%.
  if (share < 1 && whole >= 100) return ">99%";
  if (share < threshold - 1e-9) {
    const highestBelow = Math.ceil(threshold * 100 - 1e-9) - 1;
    whole = Math.min(whole, highestBelow);
  }
  return `${String(whole)}%`;
}

function shortRef(ref: string): string {
  for (const prefix of ["refs/remotes/", "refs/heads/"]) {
    if (ref.startsWith(prefix)) return ref.slice(prefix.length);
  }
  return ref;
}

function evidenceLinks(value: ReportValue | undefined): string[] {
  if (value === undefined) return [];
  return value.evidence
    .slice(0, MAX_EVIDENCE_LINKS)
    .map((pointer) =>
      markdownLink(
        `${pointer.file}:${String(pointer.line)}`,
        pointer.file,
        pointer.line,
      ),
    );
}

function conventionRow(dimension: ReportDimension, threshold: number): string {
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
        : valueLabel(name, dimension.winner, top?.spelling);
    evidence = evidenceLinks(top);
  } else if (dimension.status === "too-few-docs") {
    result = "Too few docs";
  } else {
    const shown = [first, second].flatMap((v) => (v ? [v] : []));
    result = "No clear convention";
    if (shown.length > 0) {
      const parts = shown.map(
        (v) =>
          `${valueLabel(name, v.value, v.spelling)} ${formatShare(v.share, threshold)}`,
      );
      result += `: ${parts.join(", ")}`;
    }
    evidence = shown.flatMap((v) => evidenceLinks(v));
  }

  const share = top === undefined ? "" : formatShare(top.share, threshold);
  const uses =
    top === undefined
      ? ""
      : `${formatCount(top.observations)} of ${formatCount(dimension.totalObservations)}`;
  const docs = top === undefined ? "" : formatCount(top.docs);
  return `| ${[dimensionLabel(name), result, share, uses, docs, evidence.join(", ")].join(" | ")} |`;
}

function conventionTable(
  dimensions: readonly ReportDimension[],
  threshold: number,
): string {
  return [
    ...TABLE_HEADER,
    ...dimensions.map((dimension) => conventionRow(dimension, threshold)),
  ].join("\n");
}

function sectionList(
  sections: readonly CommonSection[],
  scopeDocs: number,
  threshold: number,
): string {
  return sections
    .map(
      (s) =>
        `- ${sectionLabel(s.displayName)}: ${formatCount(s.docs)} of ${plural(scopeDocs, "doc")} (${formatShare(s.share, threshold)})`,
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

const NO_WORD_GROUPS = "No word groups yet: they come with Tulis's seed list.";

function categorySections(report: HouseStyleReport): string[] {
  const blocks: string[] = [];
  const hasTerms = report.repo.dimensions.some(
    (d) => categoryOf(d.dimension) === "terminology",
  );
  let tooFew = 0;
  for (const category of CATEGORY_ORDER) {
    const dimensions = report.repo.dimensions.filter(
      (d) => categoryOf(d.dimension) === category,
    );
    const decided = dimensions.filter((d) => d.status !== "too-few-docs");
    tooFew += dimensions.length - decided.length;
    if (category === "terminology" && !hasTerms) {
      blocks.push(`## ${categoryTitle(category)}`, NO_WORD_GROUPS);
      continue;
    }
    if (decided.length === 0) continue;
    blocks.push(
      `## ${categoryTitle(category)}`,
      conventionTable(decided, report.settings.threshold),
    );
  }
  if (tooFew > 0) {
    blocks.push(
      `${String(tooFew)} more ${tooFew === 1 ? "check" : "checks"} had too few docs to decide. The JSON report lists them.`,
    );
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
    const differences = t.differences.filter(
      (d) => d.status !== "too-few-docs",
    );
    if (differences.length === 0 && t.commonSections.length === 0) continue;
    blocks.push(`### ${escapeMarkdownText(t.type)}`);
    if (differences.length > 0) {
      blocks.push(
        "Conventions that differ from the whole repo:",
        conventionTable(differences, report.settings.threshold),
      );
    }
    if (t.commonSections.length > 0) {
      blocks.push(
        "Common sections:",
        sectionList(t.commonSections, t.docs, report.settings.threshold),
      );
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
      sectionList(
        report.repo.commonSections,
        report.repo.docs,
        report.settings.threshold,
      ),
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
