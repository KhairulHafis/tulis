import { termKey } from "../terms/term-key.js";
import { inflectedForms } from "../terms/word-forms.js";
import {
  DEFAULT_MIN_DOCS,
  DEFAULT_MIN_KEY_LENGTH,
  DEFAULT_MIN_USES,
} from "./discovery-types.js";
import type {
  CandidateForm,
  CandidateGroup,
  CandidateOptions,
  CandidateSpelling,
  RepoCount,
  RepoSpellings,
} from "./discovery-types.js";
import {
  candidateKind,
  isAccidentalSplit,
  isHyphenated,
} from "./split-filter.js";

interface Totals {
  uses: number;
  docs: number;
}

/** A kept spelling with its key. */
interface Kept {
  readonly spelling: string;
  readonly key: string;
}

/** A base spelling and the kept inflected forms folded under it. */
interface Base {
  readonly spelling: string;
  readonly forms: string[];
}

function compareText(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
}

function checkOption(
  name: string,
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a whole number of at least 1.`);
  }
  return value;
}

function checkRepoNames(repos: readonly RepoSpellings[]): void {
  const seen = new Set<string>();
  for (const repo of repos) {
    if (seen.has(repo.repo)) {
      throw new Error("Each repo needs a different name.");
    }
    seen.add(repo.repo);
  }
}

/** Spellings that pass all three thresholds, each walked once. */
function keepSpellings(
  repos: readonly RepoSpellings[],
  minUses: number,
  minDocs: number,
  minKeyLength: number,
): Map<string, Kept> {
  const totals = new Map<string, Totals>();
  for (const repo of repos) {
    for (const [spelling, tally] of repo.spellings) {
      const total = totals.get(spelling);
      if (total === undefined) {
        totals.set(spelling, { uses: tally.uses, docs: tally.docs });
      } else {
        total.uses += tally.uses;
        total.docs += tally.docs;
      }
    }
  }
  const kept = new Map<string, Kept>();
  for (const [spelling, total] of totals) {
    if (total.uses < minUses || total.docs < minDocs) {
      continue;
    }
    const key = termKey(spelling);
    if (key.length >= minKeyLength) {
      kept.set(spelling, { spelling, key });
    }
  }
  return kept;
}

/** True when `a` should win a form over `b`: smaller key, then spelling. */
function claimsBefore(a: Kept, b: Kept): boolean {
  return (
    compareText(a.key, b.key) < 0 ||
    (a.key === b.key && compareText(a.spelling, b.spelling) < 0)
  );
}

/** Base spellings with the kept inflected forms folded under them. */
function foldForms(kept: ReadonlyMap<string, Kept>): Map<string, Base> {
  const formsOf = new Map<string, string[]>();
  for (const entry of kept.values()) {
    const forms: string[] = [];
    for (const form of inflectedForms(entry.spelling)) {
      const other = kept.get(form);
      if (
        other !== undefined &&
        form !== entry.spelling &&
        other.key !== entry.key
      ) {
        forms.push(form);
      }
    }
    if (forms.length > 0) {
      formsOf.set(entry.spelling, forms);
    }
  }

  // A spelling with forms of its own is never folded, so only the others
  // pick a winner among the spellings that claim them.
  const winner = new Map<string, Kept>();
  for (const [spelling, forms] of formsOf) {
    const claimant = kept.get(spelling);
    if (claimant === undefined) {
      continue;
    }
    for (const form of forms) {
      if (formsOf.has(form)) {
        continue;
      }
      const current = winner.get(form);
      if (current === undefined || claimsBefore(claimant, current)) {
        winner.set(form, claimant);
      }
    }
  }

  const bases = new Map<string, Base>();
  for (const spelling of kept.keys()) {
    if (!winner.has(spelling)) {
      bases.set(spelling, { spelling, forms: [] });
    }
  }
  for (const [form, claimant] of winner) {
    bases.get(claimant.spelling)?.forms.push(form);
  }
  return bases;
}

function groupByKey(
  bases: ReadonlyMap<string, Base>,
  kept: ReadonlyMap<string, Kept>,
): Map<string, Base[]> {
  const groups = new Map<string, Base[]>();
  for (const base of bases.values()) {
    const key = kept.get(base.spelling)?.key ?? termKey(base.spelling);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, [base]);
    } else {
      group.push(base);
    }
  }
  return groups;
}

/** Drops accidental splits, unless the group has a hyphenated spelling. */
function dropSplits(group: readonly Base[]): Base[] {
  if (group.some((base) => isHyphenated(base.spelling))) {
    return [...group];
  }
  return group.filter((base) => !isAccidentalSplit(base.spelling));
}

function repoCounts(
  repos: readonly RepoSpellings[],
  spelling: string,
): RepoCount[] {
  const counts: RepoCount[] = [];
  for (const repo of repos) {
    const tally = repo.spellings.get(spelling);
    if (tally !== undefined && tally.uses > 0) {
      counts.push({
        repo: repo.repo,
        uses: tally.uses,
        docs: tally.docs,
        examples: tally.examples,
      });
    }
  }
  return counts;
}

function sumUses(counts: readonly RepoCount[]): number {
  let total = 0;
  for (const count of counts) {
    total += count.uses;
  }
  return total;
}

function buildGroup(
  key: string,
  group: readonly Base[],
  repos: readonly RepoSpellings[],
): CandidateGroup {
  const built = group.map((base) => {
    const forms: CandidateForm[] = base.forms
      .slice()
      .sort(compareText)
      .map((form) => ({ spelling: form, repos: repoCounts(repos, form) }));
    const own = repoCounts(repos, base.spelling);
    const spelling: CandidateSpelling = {
      spelling: base.spelling,
      repos: own,
      forms,
    };
    let uses = sumUses(own);
    const usedIn = new Set(own.map((count) => count.repo));
    for (const form of forms) {
      uses += sumUses(form.repos);
      for (const count of form.repos) {
        usedIn.add(count.repo);
      }
    }
    return { spelling, uses, usedIn };
  });
  built.sort(
    (a, b) =>
      b.uses - a.uses || compareText(a.spelling.spelling, b.spelling.spelling),
  );

  const perRepo = new Map<string, number>();
  let uses = 0;
  for (const entry of built) {
    uses += entry.uses;
    for (const repo of entry.usedIn) {
      perRepo.set(repo, (perRepo.get(repo) ?? 0) + 1);
    }
  }
  let reposWithVariation = 0;
  for (const count of perRepo.values()) {
    if (count >= 2) {
      reposWithVariation += 1;
    }
  }
  return {
    key,
    kind: candidateKind(group.map((base) => base.spelling)),
    spellings: built.map((entry) => entry.spelling),
    reposWithVariation,
    reposUsing: perRepo.size,
    uses,
  };
}

/** Groups spellings that collapse to the same termKey, across repos. */
export function findCandidates(
  repos: readonly RepoSpellings[],
  options: CandidateOptions = {},
): readonly CandidateGroup[] {
  const minUses = checkOption("minUses", options.minUses, DEFAULT_MIN_USES);
  const minDocs = checkOption("minDocs", options.minDocs, DEFAULT_MIN_DOCS);
  const minKeyLength = checkOption(
    "minKeyLength",
    options.minKeyLength,
    DEFAULT_MIN_KEY_LENGTH,
  );
  checkRepoNames(repos);

  const kept = keepSpellings(repos, minUses, minDocs, minKeyLength);
  const bases = foldForms(kept);
  const candidates: CandidateGroup[] = [];
  for (const [key, group] of groupByKey(bases, kept)) {
    const remaining = dropSplits(group);
    if (
      remaining.length >= 2 &&
      remaining.some((base) => !base.spelling.includes(" "))
    ) {
      candidates.push(buildGroup(key, remaining, repos));
    }
  }
  candidates.sort(
    (a, b) =>
      b.reposWithVariation - a.reposWithVariation ||
      b.reposUsing - a.reposUsing ||
      b.uses - a.uses ||
      compareText(a.key, b.key),
  );
  return candidates;
}
