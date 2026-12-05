import { MAX_EXAMPLES_PER_SPELLING } from "./discovery-types.js";
import type {
  CandidateForm,
  CandidateGroup,
  CandidateSpelling,
  RepoCount,
} from "./discovery-types.js";
import { exampleKey } from "./example-lines.js";
import { baseId, freeId } from "./review-ids.js";
import type {
  BuildReviewInput,
  ProposedGroup,
  Review,
  ReviewCandidate,
  ReviewExample,
  ReviewSpelling,
  ReviewSpellingRepo,
} from "./review-types.js";

const MAX_PROPOSED_WORDS = 20;

function proposeGroup(group: CandidateGroup, id: string): ProposedGroup {
  const words = group.spellings.map((entry) => entry.spelling);
  if (group.kind === "verb-noun") {
    const verb = words.find((word) => word.includes(" "));
    const noun = words.find((word) => !word.includes(" "));
    if (verb !== undefined && noun !== undefined) {
      return { id, kind: "verb-noun", noun, verb };
    }
  }
  return { id, kind: "synonym", variants: words.slice(0, MAX_PROPOSED_WORDS) };
}

interface RepoTotals {
  uses: number;
  docs: number;
  readonly examples: ReviewExample[];
}

function addCounts(
  totals: Map<string, RepoTotals>,
  counts: readonly RepoCount[],
  exampleLines: BuildReviewInput["exampleLines"],
): void {
  for (const count of counts) {
    let entry = totals.get(count.repo);
    if (entry === undefined) {
      entry = { uses: 0, docs: 0, examples: [] };
      totals.set(count.repo, entry);
    }
    entry.uses += count.uses;
    // The largest count, never a sum: a doc using two forms is one doc.
    entry.docs = Math.max(entry.docs, count.docs);
    const lines = exampleLines.get(count.repo);
    for (const ref of count.examples) {
      const text = lines?.get(exampleKey(ref));
      // Counted lines are ones actually read; the base's come first.
      if (
        text !== undefined &&
        entry.examples.length < MAX_EXAMPLES_PER_SPELLING
      ) {
        entry.examples.push({ path: ref.path, line: ref.line, text });
      }
    }
  }
}

function buildSpelling(
  base: CandidateSpelling,
  input: BuildReviewInput,
): ReviewSpelling {
  const totals = new Map<string, RepoTotals>();
  addCounts(totals, base.repos, input.exampleLines);
  const forms: readonly CandidateForm[] = base.forms;
  for (const form of forms) {
    addCounts(totals, form.repos, input.exampleLines);
  }

  let uses = 0;
  for (const entry of totals.values()) {
    uses += entry.uses;
  }
  const repos: ReviewSpellingRepo[] = [];
  for (const repo of input.repos) {
    const entry = totals.get(repo.name);
    if (entry !== undefined) {
      repos.push({
        repo: repo.name,
        uses: entry.uses,
        docs: entry.docs,
        examples: entry.examples,
      });
    }
  }
  return {
    spelling: base.spelling,
    uses,
    forms: forms.map((form) => form.spelling).sort(),
    repos,
  };
}

/** Turns discovery results into a review, proposing a group for each candidate. */
export function buildReview(input: BuildReviewInput): Review {
  const taken = new Set<string>();
  const candidates: ReviewCandidate[] = [];
  for (const group of input.candidates) {
    const firstSpelling = group.spellings[0]?.spelling ?? "";
    const id = freeId(baseId(group.key, firstSpelling), taken);
    taken.add(id);
    candidates.push({
      key: group.key,
      decision: undefined,
      group: proposeGroup(group, id),
      reposWithVariation: group.reposWithVariation,
      reposUsing: group.reposUsing,
      uses: group.uses,
      spellings: group.spellings.map((entry) => buildSpelling(entry, input)),
      notFound: false,
    });
  }
  return { repos: input.repos, candidates, added: [] };
}
