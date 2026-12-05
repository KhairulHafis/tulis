import {
  MAX_IGNORE_CHECKS,
  plainDimensionLabel,
  plainValueLabel,
  toSafeText,
  type CheckVerdict,
  type EvidenceLine,
  type GitSetupError,
  type HouseStyleReport,
  type IndexFreshness,
  type IndexProgress,
  type IndexStats,
  type IgnoreWarning,
  type IndexWarning,
  type Observation,
  type NoProdRefError,
  type ProdRef,
  type PruneResult,
  type TeamFileUseError,
  type UndecidedCheck,
  type WholeFileReason,
} from "@tulis/pena";
import type {
  CheckFileProblem,
  CheckWarning,
  LinesChecked,
  NotCheckedReason,
} from "./commands/check-result.js";
import {
  formatCount,
  formatPlural,
  formatSeconds,
  formatSize,
  shortCommit,
  shortRef,
} from "./format.js";

const REF_OPTIONS = { maxLength: 300 };

/** A repo path, safe for a terminal. */
function safePath(path: string): string {
  return toSafeText(path, REF_OPTIONS);
}

/** A ref shown short and safe for a terminal. */
function safeRef(ref: string): string {
  return toSafeText(shortRef(ref), REF_OPTIONS);
}

/** "a", "a and b", "a, b and c". */
function joinNames(names: readonly string[]): string {
  if (names.length <= 1) {
    return names.join("");
  }
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1] ?? ""}`;
}

export function notGitRepoMessage(gitSaid: string | undefined): string {
  const first =
    "Tulis learns from your prod branch in git, and this folder isn't a git repo. Run Tulis from inside a git repo.";
  if (gitSaid === undefined) {
    return first;
  }
  return `${first}\ngit said: ${toSafeText(gitSaid, REF_OPTIONS)}`;
}

export function noProdRefMessage(error: NoProdRefError): string {
  const branch = toSafeText(error.branch);
  const tried = joinNames(error.triedRefs.map((ref) => safeRef(ref)));
  const triedSentence = tried === "" ? "" : ` It tried ${tried}.`;
  return `Tulis couldn't find the prod branch "${branch}".${triedSentence} Fetch it with "git fetch origin ${branch}", or set prodBranch in .tulis/config.yaml.`;
}

export function gitMissingMessage(error: GitSetupError): string {
  return toSafeText(error.message, { maxLength: 500 });
}

/** Pena builds this message from safe parts, one line per problem. */
export function teamFileMessage(error: TeamFileUseError): string {
  return error.message;
}

export function unexpectedErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return `Tulis stopped because of an unexpected problem: ${toSafeText(text)}`;
}

/** " <message>" when there is a message, otherwise nothing. */
function messageSuffix(message: string | undefined): string {
  return message === undefined ? "" : ` ${toSafeText(message)}`;
}

/** " (line 12, column 4)" for the parts given, otherwise nothing. */
function positionPart(
  line: number | undefined,
  column: number | undefined,
): string {
  const parts: string[] = [];
  if (line !== undefined) {
    parts.push(`line ${formatCount(line)}`);
  }
  if (column !== undefined) {
    parts.push(`column ${formatCount(column)}`);
  }
  return parts.length === 0 ? "" : ` (${parts.join(", ")})`;
}

type WarningOf<K extends IndexWarning["kind"]> = Extract<
  IndexWarning,
  { readonly kind: K }
>;

function skippedEntryMessage(
  path: string,
  warning: WarningOf<"skipped-entry">,
): string {
  switch (warning.reason) {
    case "symlink":
      return `Skipped ${path}: it's a symbolic link, which Tulis doesn't follow.`;
    case "submodule":
      return `Skipped ${path}: it's a git submodule, which Tulis doesn't read.`;
    case "unsafe-path":
      return `Skipped ${path}: its name isn't safe to use as a file path.`;
  }
}

function skippedDocMessage(
  path: string,
  warning: WarningOf<"skipped-doc">,
): string {
  switch (warning.reason) {
    case "invalid-mdx":
      return `Skipped ${path}${positionPart(warning.line, warning.column)}: it isn't valid MDX.${messageSuffix(warning.message)}`;
    case "too-deep":
      return `Skipped ${path}: its Markdown is nested too deeply to read safely.`;
    case "preparation-error":
      return `Skipped ${path}: Tulis couldn't read it.${messageSuffix(warning.message)}`;
    case "time-limit":
      return `Skipped ${path}: it took too long to read. Tulis will try again next time.`;
  }
}

function extractorProblemMessage(
  path: string,
  warning: WarningOf<"extractor-problem">,
): string {
  const prefix = `Some results are missing for ${path}: the ${toSafeText(warning.extractorId)} check`;
  switch (warning.problem) {
    case "threw":
      return `${prefix} failed on it.`;
    case "bad-finding":
      return `${prefix} returned ${formatPlural(warning.count, "result")} Tulis couldn't use.`;
    case "too-many":
      return `${prefix} found ${formatPlural(warning.count, "more result")} than Tulis keeps for one doc.`;
  }
}

export function indexWarningMessage(
  warning: IndexWarning,
  maxFileSize: number,
): string {
  const path = safePath(warning.path);
  switch (warning.kind) {
    case "skipped-entry":
      return skippedEntryMessage(path, warning);
    case "undecodable-name":
      return `Skipped ${path}: git couldn't read its file name as UTF-8.`;
    case "too-large":
      return `Skipped ${path}: it's ${formatSize(warning.size)}, over the ${formatSize(maxFileSize)} limit (maxFileSize in .tulis/config.yaml).`;
    case "missing-blob":
      return `Skipped ${path}: its content isn't in this clone. A partial clone may not have downloaded it.`;
    case "skipped-doc":
      return skippedDocMessage(path, warning);
    case "extractor-problem":
      return extractorProblemMessage(path, warning);
  }
}

export function moreWarningsMessage(count: number): string {
  return `...and ${formatPlural(count, "more warning")} not shown.`;
}

export function unmatchedDisabledMessage(id: string): string {
  return `.tulis/variants.yaml switches off a group that doesn't exist: "${toSafeText(id)}". Check the id against the seeded list.`;
}

export function progressMessage(progress: IndexProgress): string {
  return `Reading docs ${formatCount(progress.done)} / ${formatCount(progress.total)}`;
}

export interface IndexSummaryInput {
  readonly prod: ProdRef;
  /** Already formatted, for example "3 days ago". */
  readonly prodAge: string;
  readonly stats: IndexStats;
  readonly elapsedMs: number;
}

export function indexSummaryMessage(input: IndexSummaryInput): string {
  const { prod, prodAge, stats, elapsedMs } = input;
  const parts = [
    `${formatCount(stats.analysed)} read`,
    `${formatCount(stats.fromCache)} reused from the cache`,
  ];
  if (stats.tooLarge > 0)
    parts.push(`${formatCount(stats.tooLarge)} too large`);
  if (stats.missing > 0) parts.push(`${formatCount(stats.missing)} missing`);
  if (stats.sameContent > 0) {
    parts.push(
      `${formatCount(stats.sameContent)} with the same content as another doc`,
    );
  }
  const skipped =
    stats.skipped > 0
      ? ` ${formatCount(stats.skipped)} of these docs ${stats.skipped === 1 ? "was" : "were"} skipped.`
      : "";
  return `Indexed ${formatPlural(stats.docs, "doc")} from ${safeRef(prod.ref)} at ${toSafeText(shortCommit(prod.commit))} (prod as of ${prodAge}) in ${formatSeconds(elapsedMs)}: ${parts.join(", ")}.${skipped}`;
}

export function refreshMessage(
  freshness: IndexFreshness,
  stats: IndexStats,
): string | undefined {
  const counts = `${formatPlural(stats.analysed, "doc")} read, ${formatCount(stats.fromCache)} reused from the cache.`;
  switch (freshness) {
    case "unchanged":
      return undefined;
    case "incremental":
      return `Updated the index: ${counts}`;
    case "full":
      return `Built the index: ${counts}`;
  }
}

export function cacheRebuiltMessage(): string {
  return "Tulis started a new cache, so every doc is read this time.";
}

export function prunedMessage(pruned: PruneResult): string | undefined {
  const total = pruned.manifests + pruned.savedIndexes + pruned.blobs;
  if (total === 0) {
    return undefined;
  }
  return `Cleaned up ${formatPlural(total, "old cache file")}.`;
}

export interface ReportSummaryInput {
  readonly report: HouseStyleReport;
  readonly prodAge: string;
  readonly elapsedMs: number;
}

export function reportSummaryMessage(input: ReportSummaryInput): string {
  const { report, prodAge, elapsedMs } = input;
  const noClear = report.repo.dimensions.filter(
    (dimension) => dimension.status === "no-clear-convention",
  ).length;
  return `Report from ${formatPlural(report.totals.analysedDocs, "doc")} at ${safeRef(report.prod.ref)} (${toSafeText(shortCommit(report.prod.commit))}, prod as of ${prodAge}) in ${formatSeconds(elapsedMs)}: ${formatPlural(report.conventionCount, "convention")}, ${formatCount(noClear)} with no clear convention.`;
}

export function missingFolderMessage(): string {
  return "Tulis can't open the current folder. It may have been moved or deleted.";
}

// ---- tulis check ----

const MAX_EVIDENCE_CHARACTERS = 100;
const MAX_NOT_JUDGED_LINES = 5;
const EVIDENCE_OPTIONS = { maxLength: 300 };

/** The check's plain name, raw: "Wording: Sign in" for a term, else its label. */
export function plainCheckName(dimension: string): string {
  const label = plainDimensionLabel(dimension);
  return dimension.startsWith("term.") ? `Wording: ${label}` : label;
}

function safeCheckName(dimension: string): string {
  return toSafeText(plainCheckName(dimension));
}

/** A value as the writer reads it: a style name as is, the docs' own words in quotes. */
function safeValueText(dimension: string, value: string): string {
  const label = plainValueLabel(dimension, value);
  const text = toSafeText(label.text);
  return label.quoted ? `"${text}"` : text;
}

export function checkIntroMessage(
  file: string,
  prodDocs: number,
  prodRef: string,
): string {
  return `Tulis checked ${safePath(file)} against ${formatPlural(prodDocs, "doc")} on ${safeRef(prodRef)}.`;
}

function foundPhrase(count: number): string {
  if (count === 0) {
    return "nothing that differs from your house style";
  }
  if (count === 1) {
    return "1 place that differs from your house style";
  }
  return `${formatCount(count)} places that differ from your house style`;
}

export function checkScopeMessage(
  linesChecked: LinesChecked,
  flagCount: number,
): string {
  const found = foundPhrase(flagCount);
  switch (linesChecked.kind) {
    case "changed":
      return `It looked only at the lines you changed, and found ${found}.`;
    case "new-file":
      return `This is a new page, so it looked at the whole page, and found ${found}.`;
    case "whole-page":
      return `It looked at the whole page, and found ${found}.`;
    case "whole-page-fallback":
      return `It couldn't tell which lines you changed, so it looked at the whole page, and found ${found}.`;
  }
}

export function checkFlagTitleMessage(
  position: number,
  line: number,
  dimension: string,
): string {
  return `${formatCount(position)}. Line ${formatCount(line)}: ${safeCheckName(dimension)}`;
}

export function checkYouWroteMessage(observation: Observation): string {
  return `   You wrote:    ${safeValueText(observation.dimension, observation.value)}`;
}

export function checkHouseStyleMessage(
  dimension: string,
  winner: string,
): string {
  return `   House style:  ${safeValueText(dimension, winner)}`;
}

const WHY_CONTINUATION_INDENT = " ".repeat(17);

/** The "Why:" line, plus a second line when the counts came from all docs. */
export function checkWhyMessages(
  verdict: CheckVerdict,
  winner: string,
  pageDocType: string | undefined,
  prodBranch: string,
): string[] {
  const { decision, scope } = verdict;
  const winnerDocs =
    decision.values.find((entry) => entry.value === winner)?.docs ?? 0;
  const docs = formatCount(decision.docs);
  const used = formatCount(winnerDocs);
  const docWord = decision.docs === 1 ? "doc" : "docs";
  if (scope.kind === "doc-type") {
    return [
      `   Why:          Used in ${used} of the ${docs} "${toSafeText(scope.docType)}" ${docWord} where this comes up.`,
    ];
  }
  const lines = [
    `   Why:          Used in ${used} of the ${docs} ${docWord} where this comes up.`,
  ];
  if (pageDocType === undefined) {
    return lines;
  }
  const type = toSafeText(pageDocType);
  if (scope.reason === "doc-type-not-in-prod") {
    lines.push(
      `${WHY_CONTINUATION_INDENT}(There are no "${type}" docs on ${toSafeText(prodBranch, REF_OPTIONS)} yet, so Tulis used all your docs.)`,
    );
  } else if (scope.reason === "too-few-docs-in-doc-type") {
    lines.push(
      `${WHY_CONTINUATION_INDENT}(Too few "${type}" docs show this, so Tulis used all your docs.)`,
    );
  }
  return lines;
}

export const CHECK_EXAMPLES_HEADING = "   Examples from your docs:";

export function checkCheckNameMessage(dimension: string): string {
  return `   Check name: ${toSafeText(dimension)}`;
}

/** The text cut to 100 characters (97 and "..."), counted in code points. */
function cutEvidence(text: string): string {
  const characters = Array.from(text);
  if (characters.length <= MAX_EVIDENCE_CHARACTERS) {
    return text;
  }
  return `${characters.slice(0, MAX_EVIDENCE_CHARACTERS - 3).join("")}...`;
}

export function checkExampleMessage(line: EvidenceLine): string {
  return `     ${safePath(line.file)}, line ${formatCount(line.line)}: "${toSafeText(cutEvidence(line.text), EVIDENCE_OPTIONS)}"`;
}

export const NOT_JUDGED_HEADING = "Not judged, because your docs are split:";

/** "line 12", "lines 12 and 30", "lines 12, 30 and 41", then "and 3 more" past five. */
function linesPhrase(lines: readonly number[]): string {
  if (lines.length === 0) {
    return "";
  }
  const names = lines.map((line) => formatCount(line));
  if (names.length === 1) {
    return `, line ${names.join("")}`;
  }
  if (names.length <= MAX_NOT_JUDGED_LINES) {
    return `, lines ${joinNames(names)}`;
  }
  const more = names.length - MAX_NOT_JUDGED_LINES;
  return `, lines ${names.slice(0, MAX_NOT_JUDGED_LINES).join(", ")} and ${formatCount(more)} more`;
}

/** The unique lines of a check's observations, in order. */
export function observationLines(
  observations: readonly Observation[],
): number[] {
  const lines: number[] = [];
  for (const observation of observations) {
    if (!lines.includes(observation.line)) {
      lines.push(observation.line);
    }
  }
  return lines;
}

export function notJudgedMessage(check: UndecidedCheck): string {
  const { dimension, decision } = check.verdict;
  const head = `   ${safeCheckName(dimension)}${linesPhrase(observationLines(check.observations))}`;
  const [first, second] = decision.values;
  if (first === undefined) {
    return `${head}: Tulis found no clear style.`;
  }
  const firstPart = `${formatPlural(first.docs, "doc")} ${first.docs === 1 ? "uses" : "use"} ${safeValueText(dimension, first.value)}`;
  if (second === undefined) {
    return `${head}: ${firstPart}.`;
  }
  const secondPart = `${formatCount(second.docs)} ${second.docs === 1 ? "uses" : "use"} ${safeValueText(dimension, second.value)}`;
  const others = decision.values.length - 2 + decision.otherValues;
  const plus =
    others > 0 ? `, plus ${formatPlural(others, "other style")}` : "";
  return `${head}: ${firstPart}, ${secondPart}${plus}.`;
}

/** The lines for a page that was not checked: one, or two for an MDX error with a message. */
export function notCheckedMessages(
  file: string,
  reason: NotCheckedReason,
): string[] {
  const page = safePath(file);
  switch (reason.kind) {
    case "not-markdown":
      return [
        `Tulis only checks Markdown pages (.md and .mdx files), so it didn't check ${page}.`,
      ];
    case "not-in-docs-set":
      return [
        `${page} isn't part of your docs set, so Tulis didn't check it. The include and exclude settings in .tulis/config.yaml decide which files are part of it.`,
      ];
    case "too-large":
      return [
        `${page} is ${formatSize(reason.size)}, over the ${formatSize(reason.limit)} limit for one page, so Tulis didn't check it. You can raise the limit with maxFileSize in .tulis/config.yaml.`,
      ];
    case "skipped":
      break;
  }
  const { analysis } = reason;
  switch (analysis.reason) {
    case "non-english":
      return [
        `${page} doesn't look like it's written in English, so Tulis didn't check it.`,
      ];
    case "invalid-mdx": {
      const where =
        analysis.line === undefined
          ? ""
          : ` on line ${formatCount(analysis.line)}`;
      const lines = [
        `Tulis couldn't read ${page} because of an MDX error${where}, so it didn't check it.`,
      ];
      if (analysis.message !== undefined) {
        lines.push(`The MDX reader said: ${toSafeText(analysis.message)}`);
      }
      return lines;
    }
    case "too-deep":
      return [
        `${page} has Markdown nested too deeply to read safely, so Tulis didn't check it.`,
      ];
    case "preparation-error":
      return [`Tulis couldn't read ${page}, so it didn't check it.`];
    case "time-limit":
      return [`${page} took too long to read, so Tulis didn't check it.`];
  }
}

export function wholePageFallbackMessage(
  reason: WholeFileReason,
  prodBranch: string,
  file: string,
): string {
  const branch = toSafeText(prodBranch, REF_OPTIONS);
  const page = safePath(file);
  switch (reason) {
    case "no-head":
      return "Your branch has no commits yet, so Tulis checked the whole page.";
    case "no-merge-base":
      return `Tulis couldn't find where your branch split off from ${branch}, so it checked the whole page. This can happen in a shallow clone.`;
    case "base-not-a-file":
      return `Where your branch split off from ${branch}, ${page} wasn't a normal file, so Tulis checked the whole page.`;
    case "base-too-large":
      return `The version of ${page} where your branch split off from ${branch} is over the size limit, so Tulis checked the whole page.`;
    case "base-missing-object":
      return `This clone doesn't have the version of ${page} where your branch split off from ${branch}, so Tulis checked the whole page. A partial clone may not have downloaded it.`;
    case "too-many-changes":
      return `${page} changed in too many places to compare line by line, so Tulis checked the whole page.`;
  }
}

function ignoreCommentText(code: IgnoreWarning["code"]): string {
  switch (code) {
    case "unknown-form":
      return "Tulis doesn't recognise this ignore comment, so it has no effect. Use tulis-ignore, tulis-ignore-start or tulis-ignore-end.";
    case "bad-check-id":
      return "this ignore comment names a check in the wrong form, so it has no effect. Check names look like term.sign-in.";
    case "too-many-checks":
      return `this ignore comment names more than ${String(MAX_IGNORE_CHECKS)} checks, so it has no effect.`;
    case "end-with-checks":
      return "tulis-ignore-end can't name checks, so it has no effect.";
    case "too-long":
      return "this ignore comment is too long, so it has no effect.";
    case "inline-comment":
      return "an ignore comment needs a line of its own, so this one has no effect.";
    case "not-alone":
      return "an ignore comment needs a line of its own, with nothing else next to it, so this one has no effect.";
    case "nothing-to-ignore":
      return "this ignore comment has nothing after it to ignore.";
    case "unclosed-start":
      return "tulis-ignore-start has no tulis-ignore-end after it, so Tulis ignores the rest of the page.";
    case "stray-end":
      return "tulis-ignore-end has no tulis-ignore-start before it, so it has no effect.";
  }
}

export function checkWarningMessage(
  warning: CheckWarning,
  prodBranch: string,
  file: string,
): string {
  const branch = toSafeText(prodBranch, REF_OPTIONS);
  switch (warning.kind) {
    case "prod-copy-unavailable": {
      const why = {
        "missing-object": " This clone doesn't have it.",
        "too-large": " It's over the size limit.",
        skipped: " Tulis skipped it when reading it.",
      }[warning.problem];
      return `Tulis couldn't read the ${branch} version of ${safePath(file)} again, so that version still counts toward your house style.${why}`;
    }
    case "evidence-history":
      return warning.status === "limited"
        ? `Tulis ran out of time reading the history of ${branch}, so some examples may not come from your newest docs.`
        : `Tulis couldn't read the history of ${branch}, so the examples are picked by folder, not by how recent they are.`;
    case "evidence-docs-unavailable":
      return `Tulis couldn't read ${formatPlural(warning.count, "doc")} from its cache, so some examples may be missing. Running tulis index may fix this.`;
    case "ignore-comment":
      return `Line ${formatCount(warning.warning.line)}: ${ignoreCommentText(warning.warning.code)}`;
    case "more-ignore-comments":
      return `...and ${formatPlural(warning.count, "more problem")} with ignore comments on this page.`;
  }
}

export function checkFileErrorMessage(
  problem: CheckFileProblem,
  argument: string,
): string {
  const arg = safePath(argument);
  switch (problem) {
    case "missing":
      return `Tulis can't find ${arg}. Check the file name and try again.`;
    case "not-a-file":
      return `${arg} isn't a file. Give Tulis one Markdown page to check, for example docs/index.md.`;
    case "link":
      return `${arg} is a link, or is inside a linked folder. Tulis only checks real files, so give it the path of the file itself.`;
    case "outside-repo":
      return `${arg} is outside this git repo, so Tulis can't check it against your house style.`;
    case "bad-name":
      return `Tulis can't check ${arg}: its name has characters Tulis doesn't accept.`;
  }
}
