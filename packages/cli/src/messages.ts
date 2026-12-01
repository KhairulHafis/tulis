import {
  toSafeText,
  type GitSetupError,
  type HouseStyleReport,
  type IndexFreshness,
  type IndexProgress,
  type IndexStats,
  type IndexWarning,
  type NoProdRefError,
  type ProdRef,
  type PruneResult,
  type TeamFileUseError,
} from "@tulis/pena";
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
