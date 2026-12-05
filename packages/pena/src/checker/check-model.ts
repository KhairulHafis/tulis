import type { Observation } from "../extract/observation.js";
import type { ReportDimension } from "../report/report-model.js";

/** Why a check used whole-repo counts instead of the page's doc type. */
export type RepoFallbackReason =
  /** The page has no doc type. */
  | "no-doc-type"
  /** The page's doc type has no analysed docs in prod. */
  | "doc-type-not-in-prod"
  /** The doc type has too few docs to decide this check. */
  | "too-few-docs-in-doc-type";

/** Which counts a check was decided on. */
export type CountsScope =
  | { readonly kind: "doc-type"; readonly docType: string }
  | { readonly kind: "repo"; readonly reason: RepoFallbackReason };

/** The winner rule's result for one check, and the counts it used. */
export interface CheckVerdict {
  readonly dimension: string;
  readonly scope: CountsScope;
  /** decideDimension on the chosen counts, so report and checker agree. */
  readonly decision: ReportDimension;
}

/** A writer's choice that differs from a clear winner. */
export interface CheckFlag {
  readonly observation: Observation;
  /** Equal to verdict.decision.winner, never the observation's value. */
  readonly winner: string;
  readonly verdict: CheckVerdict;
}

/** A check the page uses that has no clear convention or too few docs. */
export interface UndecidedCheck {
  readonly verdict: CheckVerdict;
  /** The page's own observations in this check, in page order. */
  readonly observations: readonly Observation[];
}

/** What checking one page's observations found. */
export interface CheckOutcome {
  /** In the order of the observations given. */
  readonly flags: readonly CheckFlag[];
  /** Status "no-clear-convention", sorted by dimension. */
  readonly noClearConvention: readonly UndecidedCheck[];
  /** Status "too-few-docs" (after any fallback), sorted by dimension. */
  readonly tooFewDocs: readonly UndecidedCheck[];
}

/** A place in the page text as the writer has it. */
export interface PagePosition {
  /** 1-based line. */
  readonly line: number;
  /** 1-based column, counted in UTF-16 code units, as editors count. */
  readonly column: number;
}

/** Where a flag sits in the page; `end` is the position just after its last character. */
export interface PageRange {
  readonly start: PagePosition;
  readonly end: PagePosition;
}
