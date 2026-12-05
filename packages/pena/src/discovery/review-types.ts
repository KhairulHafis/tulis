import type { TeamIssue } from "../config/team-issue.js";
import type { ConfirmedGroup } from "../config/edit-variants.js";
import type { CandidateGroup } from "./discovery-types.js";

/** The review file's `version`. */
export const REVIEW_FORMAT_VERSION = 1;
/** Largest review file read back, in UTF-8 bytes. Six repos give about 6 MB. */
export const MAX_REVIEW_BYTES = 32 * 1024 * 1024;
/** Most candidates, and most added groups, read from one review file. */
export const MAX_REVIEW_ENTRIES = 20_000;

/** What the reviewer wrote after `decision:`. */
export type ReviewDecision = "accept" | "reject";

/** The group a candidate proposes, in the variants.yaml group shape (no `source`). */
export type ProposedGroup = ConfirmedGroup;

/** One repo discovery read, as listed at the top of the review file. */
export interface ReviewRepo {
  readonly name: string;
  /** Full commit ID of the prod branch that was read. */
  readonly commit: string;
  /** Docs whose spellings were counted. */
  readonly docs: number;
}

/** One example line: where it is and what it says (already cleaned by readExampleLines). */
export interface ReviewExample {
  /** Repo-relative path with "/" separators. */
  readonly path: string;
  /** 1-based line. */
  readonly line: number;
  readonly text: string;
}

/** A spelling's uses in one repo. */
export interface ReviewSpellingRepo {
  readonly repo: string;
  /** Uses of the spelling and its folded forms. */
  readonly uses: number;
  /** Docs using the spelling (its own count; forms are not added, so docs are not double-counted). */
  readonly docs: number;
  /** Examples whose line could be read, in ref order (forms' examples after the base's). */
  readonly examples: readonly ReviewExample[];
}

export interface ReviewSpelling {
  readonly spelling: string;
  /** Uses of the spelling and its folded forms, in every repo. */
  readonly uses: number;
  /** Folded inflected spellings ("sets up"), sorted. */
  readonly forms: readonly string[];
  /** Repos with at least one use, in the order the repos were given. */
  readonly repos: readonly ReviewSpellingRepo[];
}

/** One candidate group in the review file. */
export interface ReviewCandidate {
  /** The candidate's termKey. Never edited by the reviewer; decisions are carried by it. */
  readonly key: string;
  /** undefined until the reviewer decides. */
  readonly decision: ReviewDecision | undefined;
  /** The group to add when accepted. The reviewer may edit its id, kind and words. */
  readonly group: ProposedGroup;
  readonly reposWithVariation: number;
  readonly reposUsing: number;
  readonly uses: number;
  /** Empty when `notFound`. */
  readonly spellings: readonly ReviewSpelling[];
  /** True for a decided candidate carried from an earlier file that this run no longer found. */
  readonly notFound: boolean;
}

/** Everything the review file holds. */
export interface Review {
  readonly repos: readonly ReviewRepo[];
  readonly candidates: readonly ReviewCandidate[];
  /** Groups the reviewer added by hand, in file order. Always accepted. */
  readonly added: readonly ProposedGroup[];
}

/** Input for buildReview. */
export interface BuildReviewInput {
  readonly repos: readonly ReviewRepo[];
  /** findCandidates output, in its order. */
  readonly candidates: readonly CandidateGroup[];
  /** Cleaned example lines per repo name, keyed by exampleKey (readExampleLines output). */
  readonly exampleLines: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

/** A candidate as read back from a review file: only what decisions need. */
export interface ReviewedCandidate {
  readonly key: string;
  readonly decision: ReviewDecision | undefined;
  readonly group: ProposedGroup;
}

/** The decisions in a review file. */
export interface ReviewDecisions {
  /** In file order. */
  readonly candidates: readonly ReviewedCandidate[];
  readonly added: readonly ProposedGroup[];
}

/** parseReviewFile output. When `errors` is not empty, `decisions` must not be used. */
export interface ReviewParseResult {
  readonly decisions: ReviewDecisions;
  /** Plain sentences with the file line where known. */
  readonly errors: readonly TeamIssue[];
}

/** carryDecisions output. */
export interface CarriedReview {
  readonly review: Review;
  /** Decided candidates carried from the earlier file (found or not). */
  readonly kept: number;
  /** Of those, how many this run no longer found. */
  readonly notFound: number;
}

/** Why mergeIntoSeeds left a group out. */
export type SeedSkipReason = "same-id" | "same-words";

/** mergeIntoSeeds output. */
export interface SeedMergeResult {
  /** The new seed file text; equal to the input when nothing was added. */
  readonly text: string;
  /** IDs of the groups added, in order. */
  readonly added: readonly string[];
  readonly skipped: readonly {
    readonly id: string;
    readonly reason: SeedSkipReason;
  }[];
}
