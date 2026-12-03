import type { IgnoredRange, SourceRange } from "../markdown/ignored-ranges.js";
import type { Observation } from "./observation.js";

/** Sorted, non-overlapping, non-touching ranges with positive length. */
type Covered = readonly SourceRange[];

function mergeRanges(ranges: readonly SourceRange[]): Covered {
  const sorted = ranges
    .filter((range) => range.start < range.end)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: SourceRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last !== undefined && range.start <= last.end) {
      if (range.end > last.end) {
        merged[merged.length - 1] = { start: last.start, end: range.end };
      }
    } else {
      merged.push(range);
    }
  }
  return merged;
}

/** Index of the last range that starts before `limit` (or at it, if `inclusive`). */
function lastStartingBefore(
  covered: Covered,
  limit: number,
  inclusive: boolean,
): number {
  let low = 0;
  let high = covered.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const start = covered[middle]?.start ?? Infinity;
    if (inclusive ? start <= limit : start < limit) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/** Overlap of [a, b) and [c, d) is a < d && c < b; an empty [a, a) needs c <= a < d. */
function overlaps(covered: Covered, range: SourceRange): boolean {
  const empty = range.start === range.end;
  const at = lastStartingBefore(
    covered,
    empty ? range.start : range.end,
    empty,
  );
  const candidate = covered[at];
  return candidate !== undefined && candidate.end > range.start;
}

/** The observations not covered by an ignore range that names their check, in the same order. */
export function dropIgnoredObservations(
  observations: readonly Observation[],
  checkIgnores: readonly IgnoredRange[],
): Observation[] {
  if (checkIgnores.length === 0) return [...observations];
  const everyCheck: SourceRange[] = [];
  const byCheck = new Map<string, SourceRange[]>();
  for (const ignore of checkIgnores) {
    if (ignore.checks.length === 0) {
      everyCheck.push(ignore);
      continue;
    }
    for (const check of new Set(ignore.checks)) {
      const group = byCheck.get(check);
      if (group === undefined) byCheck.set(check, [ignore]);
      else group.push(ignore);
    }
  }
  const everyMerged = mergeRanges(everyCheck);
  const mergedByCheck = new Map<string, Covered>();
  for (const [check, group] of byCheck) {
    mergedByCheck.set(check, mergeRanges(group));
  }
  return observations.filter((observation) => {
    if (overlaps(everyMerged, observation.range)) return false;
    const covered = mergedByCheck.get(observation.dimension);
    return covered === undefined || !overlaps(covered, observation.range);
  });
}
