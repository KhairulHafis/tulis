/**
 * Display names for the Markdown report: categories, convention names,
 * values and common sections. These are a first draft the CEO reviews.
 * Lookups use Map and switch, never a plain object indexed by report text.
 */
import {
  codeSpan,
  escapeMarkdownText,
  safeCodeSpan,
} from "./markdown-escape.js";

export type ReportCategory =
  | "terminology"
  | "phrasing"
  | "headings"
  | "procedures"
  | "notes"
  | "code"
  | "ui"
  | "shape"
  | "other";

export const CATEGORY_ORDER: readonly ReportCategory[] = [
  "terminology",
  "phrasing",
  "headings",
  "procedures",
  "notes",
  "code",
  "ui",
  "shape",
  "other",
];

const CATEGORY_PREFIXES: readonly (readonly [string, ReportCategory])[] = [
  ["term.", "terminology"],
  ["phrasing.", "phrasing"],
  ["heading.", "headings"],
  ["procedure.", "procedures"],
  ["admonition.", "notes"],
  ["code.", "code"],
  ["ui.", "ui"],
  ["shape.", "shape"],
];

export function categoryOf(dimension: string): ReportCategory {
  for (const [prefix, category] of CATEGORY_PREFIXES) {
    if (dimension.startsWith(prefix)) return category;
  }
  return "other";
}

export function categoryTitle(category: ReportCategory): string {
  switch (category) {
    case "terminology":
      return "Terminology";
    case "phrasing":
      return "Phrasing";
    case "headings":
      return "Headings";
    case "procedures":
      return "Procedures";
    case "notes":
      return "Notes and warnings";
    case "code":
      return "Code blocks";
    case "ui":
      return "UI labels";
    case "shape":
      return "Page shape";
    case "other":
      return "Other";
  }
}

const DIMENSION_LABELS = new Map<string, string>([
  ["heading.case.h1", "Page title case"],
  ["heading.case.h2plus", "Lower heading case"],
  ["heading.end-punct", "Heading end punctuation"],
  ["procedure.numbering", "Step numbering"],
  ["procedure.step-start", "Step opening"],
  ["procedure.step-end-punct", "Step end punctuation"],
  ["procedure.intro", "Procedure introduction"],
  ["admonition.syntax", "Note syntax"],
  ["admonition.label-format", "Note label format"],
  ["code.fence", "Code fence style"],
  ["code.lang-tag", "Language tag on code blocks"],
  ["code.shell-prompt", "Shell prompt"],
  ["ui.format", "UI label format"],
  ["shape.intro", "Intro paragraph after the title"],
  ["shape.heading-skip", "Heading level jumps"],
  ["phrasing.purpose-clause", "Purpose clause position"],
]);

const LANG_NAME_PREFIX = "code.lang-name.";
const TERM_PREFIX = "term.";

/** Upper-cases the first code point and leaves the rest as written. */
export function upperFirst(text: string): string {
  const first = String.fromCodePoint(text.codePointAt(0) ?? 0x20);
  return text.length === 0
    ? text
    : first.toUpperCase() + text.slice(first.length);
}

/** Markdown-ready (already escaped) label for a dimension. */
export function dimensionLabel(dimension: string): string {
  const known = DIMENSION_LABELS.get(dimension);
  if (known !== undefined) return known;
  if (dimension.startsWith(LANG_NAME_PREFIX)) {
    const group = dimension.slice(LANG_NAME_PREFIX.length);
    return `Language name for ${safeCodeSpan(group)}`;
  }
  if (dimension.startsWith(TERM_PREFIX)) {
    let group = dimension.slice(TERM_PREFIX.length);
    let suffix = "";
    if (group.endsWith(".verb")) {
      group = group.slice(0, -".verb".length);
      suffix = " (verb)";
    } else if (group.endsWith(".noun")) {
      group = group.slice(0, -".noun".length);
      suffix = " (noun)";
    }
    return escapeMarkdownText(upperFirst(group.replaceAll("-", " "))) + suffix;
  }
  return escapeMarkdownText(dimension);
}

const VALUE_LABELS = new Map<string, ReadonlyMap<string, string>>([
  [
    "heading.case.h1",
    new Map([
      ["sentence", "Sentence case"],
      ["title", "Title case"],
    ]),
  ],
  [
    "heading.case.h2plus",
    new Map([
      ["sentence", "Sentence case"],
      ["title", "Title case"],
    ]),
  ],
  [
    "heading.end-punct",
    new Map([
      ["none", "No punctuation"],
      ["period", "Period"],
      ["colon", "Colon"],
    ]),
  ],
  [
    "procedure.numbering",
    new Map([
      ["sequential", `Sequential (${codeSpan("1. 2. 3.")})`],
      ["all-ones", `All ones (${codeSpan("1. 1. 1.")})`],
    ]),
  ],
  [
    "procedure.step-start",
    new Map([
      ["imperative", "Imperative verb"],
      ["other", "Other"],
    ]),
  ],
  [
    "procedure.step-end-punct",
    new Map([
      ["period", "Period"],
      ["none", "No punctuation"],
    ]),
  ],
  [
    "procedure.intro",
    new Map([
      ["colon", "Intro sentence with a colon"],
      ["heading", "Heading only"],
    ]),
  ],
  [
    "admonition.syntax",
    new Map([
      ["blockquote-label", `Blockquote label (${codeSpan("> **Note:**")})`],
      ["github-alert", `GitHub alert (${codeSpan("> [!NOTE]")})`],
      ["directive", `Directive (${codeSpan(":::note")})`],
      ["hugo-shortcode", `Hugo shortcode (${codeSpan("{{< note >}}")})`],
      ["paragraph-label", `Paragraph label (${codeSpan("**Note:**")})`],
    ]),
  ],
  [
    "admonition.label-format",
    new Map([
      ["title-case-colon", `Title case with colon (${codeSpan("Note:")})`],
      ["upper-case-colon", `Upper case with colon (${codeSpan("NOTE:")})`],
      ["title-case", `Title case (${codeSpan("Note")})`],
    ]),
  ],
  [
    "code.fence",
    new Map([
      ["backticks", `Backticks (${codeSpan("```")})`],
      ["tildes", `Tildes (${codeSpan("~~~")})`],
      ["indented", "Indented"],
    ]),
  ],
  [
    "code.lang-tag",
    new Map([
      ["present", "Present"],
      ["missing", "Missing"],
    ]),
  ],
  [
    "code.shell-prompt",
    new Map([
      ["dollar", `Dollar sign (${codeSpan("$")})`],
      ["none", "No prompt"],
    ]),
  ],
  [
    "ui.format",
    new Map([
      ["bold", "Bold"],
      ["quotes", "Quotes"],
      ["code", "Code"],
      ["plain", "Plain text"],
      ["hugo-shortcode", "Hugo ui shortcode"],
    ]),
  ],
  [
    "shape.intro",
    new Map([
      ["yes", "Yes"],
      ["no", "No"],
    ]),
  ],
  [
    "shape.heading-skip",
    new Map([
      ["none", "No skips"],
      ["jump", "Levels jump"],
    ]),
  ],
  [
    "phrasing.purpose-clause",
    new Map([
      ["start", "Purpose first"],
      ["end", "Purpose last"],
    ]),
  ],
]);

/** The label start for the note syntaxes that show the repo's own marker. */
const SPELLING_LABELS = new Map<string, string>([
  ["github-alert", "GitHub alert"],
  ["hugo-shortcode", "Hugo shortcode"],
  ["directive", "Directive"],
]);

/**
 * Markdown-ready (already escaped, or a code span) display of a value.
 * `spelling` is the marker as the repo writes it, for note syntaxes.
 */
export function valueLabel(
  dimension: string,
  value: string,
  spelling?: string,
): string {
  if (dimension.startsWith(LANG_NAME_PREFIX)) return safeCodeSpan(value);
  if (dimension === "admonition.syntax" && spelling !== undefined) {
    const prefix = SPELLING_LABELS.get(value);
    if (prefix !== undefined) return `${prefix} (${safeCodeSpan(spelling)})`;
  }
  const known = VALUE_LABELS.get(dimension)?.get(value);
  return known ?? escapeMarkdownText(value);
}

const HEADING_PLACEHOLDER_START = '{{% heading "';
const HEADING_PLACEHOLDER_END = '" %}}';

/** True for the name of an unknown Hugo heading key: `{{% heading "key" %}}`. */
export function isHeadingPlaceholder(name: string): boolean {
  return (
    name.length >=
      HEADING_PLACEHOLDER_START.length + HEADING_PLACEHOLDER_END.length &&
    name.startsWith(HEADING_PLACEHOLDER_START) &&
    name.endsWith(HEADING_PLACEHOLDER_END)
  );
}

/** Markdown-ready display of a common section's display name. */
export function sectionLabel(displayName: string): string {
  return isHeadingPlaceholder(displayName)
    ? safeCodeSpan(displayName, false)
    : escapeMarkdownText(displayName);
}
