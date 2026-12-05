import type { TulisConfig } from "../config/config-types.js";
import type { GitRunner } from "../git/git-runner.js";

/** Most distinct spellings counted in one doc; new spellings after that are not counted. */
export const MAX_SPELLINGS_PER_DOC = 20_000;
/** Most distinct spellings kept for one repo; new spellings after that are not kept. */
export const MAX_SPELLINGS_PER_REPO = 2_000_000;
/** Longest spelling counted, in UTF-16 code units. */
export const MAX_SPELLING_LENGTH = 100;
/** Example places kept per spelling per repo, each from a different folder. */
export const MAX_EXAMPLES_PER_SPELLING = 3;
/** Longest example line, in characters, after cleaning. */
export const MAX_EXAMPLE_LINE_LENGTH = 300;

/** Defaults for findCandidates. */
export const DEFAULT_MIN_USES = 3;
export const DEFAULT_MIN_DOCS = 2;
export const DEFAULT_MIN_KEY_LENGTH = 4;

/**
 * One spelling's uses in one doc. A spelling is one word, or two words
 * joined by a single space, in lower case, with the writer's hyphens kept
 * ("set-up", "set up", "setup").
 */
export interface DocSpelling {
  readonly spelling: string;
  readonly uses: number;
  /** 1-based line of the first use, in the doc's source. */
  readonly line: number;
  /** 1-based column of the first use, in UTF-16 code units, like unist positions. */
  readonly column: number;
}

/** Every spelling counted in one doc, sorted by spelling (UTF-16 order). */
export interface DocSpellings {
  readonly spellings: readonly DocSpelling[];
  /** True when the doc had more than MAX_SPELLINGS_PER_DOC distinct spellings. */
  readonly truncated: boolean;
}

/** Where a spelling was used, so its line can be read back later. */
export interface ExampleRef {
  /** Repo-relative path with "/" separators. */
  readonly path: string;
  readonly blobId: string;
  /** 1-based line. */
  readonly line: number;
  /** 1-based column of the first use, in UTF-16 code units. */
  readonly column: number;
}

/** One spelling's totals in one repo. */
export interface SpellingTally {
  readonly uses: number;
  /** Docs (paths) that use the spelling. */
  readonly docs: number;
  /** At most MAX_EXAMPLES_PER_SPELLING, each from a different folder. */
  readonly examples: readonly ExampleRef[];
}

/** Every spelling counted in one repo. */
export interface RepoSpellings {
  /** The repo's name, as shown in results. */
  readonly repo: string;
  /** Docs whose spellings were added. */
  readonly docsCounted: number;
  readonly spellings: ReadonlyMap<string, SpellingTally>;
  /** True when a doc was truncated or the repo hit MAX_SPELLINGS_PER_REPO. */
  readonly truncated: boolean;
}

/** Adds up docs' spellings for one repo. */
export interface SpellingTallyBuilder {
  /** Adds one doc. Call in listing order (path order), so examples are the same on every run. */
  add(
    doc: { readonly path: string; readonly blobId: string },
    spellings: DocSpellings,
  ): void;
  finish(): RepoSpellings;
}

/** "verb-noun" when an open two-word spelling ends in a particle ("set up" beside "setup"). */
export type CandidateKind = "verb-noun" | "spelling";

/** A spelling's totals in one repo; only repos with at least one use are listed. */
export interface RepoCount {
  readonly repo: string;
  readonly uses: number;
  readonly docs: number;
  readonly examples: readonly ExampleRef[];
}

/** An inflected spelling ("backups", "logged in") folded under its base spelling. */
export interface CandidateForm {
  readonly spelling: string;
  /** In the order the repos were given. */
  readonly repos: readonly RepoCount[];
}

export interface CandidateSpelling {
  readonly spelling: string;
  /** In the order the repos were given. */
  readonly repos: readonly RepoCount[];
  /** Inflected spellings folded under this one, sorted by spelling. */
  readonly forms: readonly CandidateForm[];
}

/** Spellings that collapse to the same termKey. */
export interface CandidateGroup {
  /** termKey of the base spellings. */
  readonly key: string;
  readonly kind: CandidateKind;
  /** At least 2. Most uses first (forms included), then spelling. */
  readonly spellings: readonly CandidateSpelling[];
  /** Repos where at least two of the spellings are used (forms count for their base). */
  readonly reposWithVariation: number;
  /** Repos where any of the spellings is used. */
  readonly reposUsing: number;
  /** Uses of every spelling and form, in every repo. */
  readonly uses: number;
}

export interface CandidateOptions {
  /** Fewest uses a spelling needs, over all repos. Default DEFAULT_MIN_USES. */
  readonly minUses?: number;
  /** Fewest docs a spelling needs, over all repos. Default DEFAULT_MIN_DOCS. */
  readonly minDocs?: number;
  /** Shortest group key. Default DEFAULT_MIN_KEY_LENGTH. */
  readonly minKeyLength?: number;
}

export interface CollectRepoOptions {
  readonly runner: GitRunner;
  /** prodBranch, include, exclude, defaultExcludes and maxFileSize are used. */
  readonly config: TulisConfig;
  /** The repo's name, as shown in results. */
  readonly repo: string;
  /** Worker threads, a whole number from 1 to 16. Default 1. */
  readonly workers?: number;
  /** Milliseconds one doc may take. Default PREPARE_TIME_LIMIT_MS. */
  readonly timeLimitMs?: number;
  readonly onProgress?: (progress: {
    readonly done: number;
    readonly total: number;
  }) => void;
}

export interface CollectedRepo extends RepoSpellings {
  readonly prodCommit: string;
  /** Docs the listing selected (paths). */
  readonly docsListed: number;
  /** Docs not counted, by reason: "too-large", "missing", or a PrepareSkipReason. */
  readonly skipped: ReadonlyMap<string, number>;
}
