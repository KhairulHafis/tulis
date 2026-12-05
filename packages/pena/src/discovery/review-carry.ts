import { freeId } from "./review-ids.js";
import type {
  CarriedReview,
  Review,
  ReviewCandidate,
  ReviewDecisions,
  ReviewedCandidate,
} from "./review-types.js";

function notFoundCandidate(earlier: ReviewedCandidate): ReviewCandidate {
  return {
    key: earlier.key,
    decision: earlier.decision,
    group: earlier.group,
    reposWithVariation: 0,
    reposUsing: 0,
    uses: 0,
    spellings: [],
    notFound: true,
  };
}

/** Keeps decisions from an earlier file, matched by candidate key. */
export function carryDecisions(
  fresh: Review,
  earlier: ReviewDecisions,
): CarriedReview {
  const decided = new Map<string, ReviewedCandidate>();
  for (const candidate of earlier.candidates) {
    if (candidate.decision !== undefined && !decided.has(candidate.key)) {
      decided.set(candidate.key, candidate);
    }
  }

  const matched = new Set<string>();
  const carried: ReviewCandidate[] = fresh.candidates.map((candidate) => {
    const before = decided.get(candidate.key);
    if (before === undefined) {
      return candidate;
    }
    matched.add(candidate.key);
    return { ...candidate, decision: before.decision, group: before.group };
  });
  const missing: ReviewCandidate[] = [];
  for (const [key, before] of decided) {
    if (!matched.has(key)) {
      missing.push(notFoundCandidate(before));
    }
  }

  // Decided ids never change. An undecided candidate whose id is now taken
  // gets the next free "-2", "-3" ... suffix.
  const reserved = new Set<string>();
  for (const candidate of [...carried, ...missing]) {
    if (candidate.decision !== undefined) {
      reserved.add(candidate.group.id);
    }
  }
  for (const group of earlier.added) {
    reserved.add(group.id);
  }
  const taken = new Set(reserved);
  for (const candidate of carried) {
    taken.add(candidate.group.id);
  }
  const result = carried.map((candidate) => {
    if (candidate.decision !== undefined || !reserved.has(candidate.group.id)) {
      return candidate;
    }
    const id = freeId(candidate.group.id, taken);
    taken.add(id);
    return { ...candidate, group: { ...candidate.group, id } };
  });

  return {
    review: {
      repos: fresh.repos,
      candidates: [...result, ...missing],
      added: earlier.added,
    },
    kept: decided.size,
    notFound: missing.length,
  };
}
