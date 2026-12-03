import type { Observation } from "../extract/observation.js";
import { SourceLines } from "../markdown/source-lines.js";
import type { CheckFlag, CheckOutcome, UndecidedCheck } from "./check-model.js";
import type { ChangedLines } from "./scope-model.js";

const BOM = String.fromCodePoint(0xfeff);

/** True when `sorted` (ascending) holds a number from `first` to `last`. */
function hasLineBetween(
  sorted: readonly number[],
  first: number,
  last: number,
): boolean {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((sorted[middle] ?? 0) < first) low = middle + 1;
    else high = middle;
  }
  const found = sorted[low];
  return found !== undefined && found <= last;
}

/**
 * The outcome limited to what the writer changed (spec 10.7). `text` is the
 * page text given to checkPage. Only `changed` limits anything: a flag stays
 * when its dimension does not start with `shape.` and its range touches a
 * changed line. Offsets that do not fit the text throw RangeError (a bug).
 */
export function limitToChangedLines(
  outcome: CheckOutcome,
  text: string,
  changed: ChangedLines,
): CheckOutcome {
  if (changed.kind !== "changed") return outcome;
  // Offsets point into the text with one leading BOM dropped, as the parser sees it.
  const lines = new SourceLines(text.startsWith(BOM) ? text.slice(1) : text);
  const sorted = [...changed.lines].sort((a, b) => a - b);

  function keep(observation: Observation): boolean {
    if (observation.dimension.startsWith("shape.")) return false;
    const { start, end } = observation.range;
    const first = observation.line;
    const last = end > start ? lines.at(end - 1).line : first;
    return hasLineBetween(sorted, first, last);
  }

  const flags: CheckFlag[] = outcome.flags.filter((flag) =>
    keep(flag.observation),
  );
  function limit(entries: readonly UndecidedCheck[]): UndecidedCheck[] {
    const result: UndecidedCheck[] = [];
    for (const entry of entries) {
      const observations = entry.observations.filter(keep);
      if (observations.length > 0) result.push({ ...entry, observations });
    }
    return result;
  }
  return {
    flags,
    noClearConvention: limit(outcome.noClearConvention),
    tooFewDocs: limit(outcome.tooFewDocs),
  };
}
