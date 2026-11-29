import type { Observation } from "../extract/observation.js";
import type { AnalysedDoc } from "./doc-analysis.js";

/** True unless every key is a learned proper noun. */
export function isStillTitle(
  keys: readonly string[],
  properNouns: ReadonlySet<string>,
): boolean {
  return !keys.every((key) => properNouns.has(key));
}

/** The observations with title headings dropped when all their keys are proper nouns, order kept. */
export function settleHeadingCase(
  analysis: AnalysedDoc,
  properNouns: ReadonlySet<string>,
): readonly Observation[] {
  const dropped = new Set<number>();
  for (const heading of analysis.titleHeadings) {
    if (!isStillTitle(heading.keys, properNouns)) {
      dropped.add(heading.observation);
    }
  }
  if (dropped.size === 0) {
    return analysis.observations;
  }
  return analysis.observations.filter((_, index) => !dropped.has(index));
}
