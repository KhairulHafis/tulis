import type {
  IndexCounts,
  ScopeCounts,
  ValueCount,
} from "../indexer/aggregate.js";
import {
  decideDimension,
  type ConventionSettings,
} from "../report/build-report.js";
import type { ReportDimension } from "../report/report-model.js";
import type { CheckVerdict, RepoFallbackReason } from "./check-model.js";

const NO_VALUES: ReadonlyMap<string, ValueCount> = new Map();

function decideOn(
  scope: ScopeCounts,
  dimension: string,
  settings: ConventionSettings,
): ReportDimension {
  return decideDimension(
    dimension,
    scope.dimensions.get(dimension) ?? NO_VALUES,
    settings,
    scope.dimensionDocs.get(dimension) ?? 0,
  );
}

function repoVerdict(
  dimension: string,
  counts: IndexCounts,
  settings: ConventionSettings,
  reason: RepoFallbackReason,
): CheckVerdict {
  return {
    dimension,
    scope: { kind: "repo", reason },
    decision: decideOn(counts.repo, dimension, settings),
  };
}

/**
 * Decides one check for a page: on the page's doc type, or on the whole repo
 * when there is no doc type, prod has none of that type, or the doc type has
 * too few docs for this check. A split doc type is a result, not a fallback.
 */
export function chooseVerdict(
  dimension: string,
  counts: IndexCounts,
  docType: string | undefined,
  settings: ConventionSettings,
): CheckVerdict {
  if (docType === undefined) {
    return repoVerdict(dimension, counts, settings, "no-doc-type");
  }
  const typeCounts = counts.docTypes.get(docType);
  if (typeCounts === undefined) {
    return repoVerdict(dimension, counts, settings, "doc-type-not-in-prod");
  }
  const decision = decideOn(typeCounts, dimension, settings);
  if (decision.status === "too-few-docs") {
    return repoVerdict(dimension, counts, settings, "too-few-docs-in-doc-type");
  }
  return { dimension, scope: { kind: "doc-type", docType }, decision };
}
