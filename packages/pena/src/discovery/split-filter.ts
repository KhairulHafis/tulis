import type { CandidateKind } from "./discovery-types.js";

/** Small words that show a two-word spelling is only two words side by side. */
export const FUNCTION_WORDS: ReadonlySet<string> = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "nor",
  "so",
  "if",
  "as",
  "at",
  "by",
  "for",
  "from",
  "of",
  "to",
  "with",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "it",
  "its",
  "this",
  "that",
  "these",
  "those",
  "we",
  "you",
  "i",
  "he",
  "she",
  "they",
  "me",
  "us",
  "them",
  "can",
  "may",
  "will",
  "would",
  "should",
  "could",
  "must",
  "not",
  "no",
  "every",
  "any",
  "some",
  "all",
]);

/** Second words that make a two-word spelling a phrasal verb ("set up"). */
export const PARTICLES: ReadonlySet<string> = new Set([
  "up",
  "in",
  "out",
  "on",
  "off",
  "back",
  "down",
  "over",
  "around",
  "through",
  "away",
]);

function hasSpace(spelling: string): boolean {
  return spelling.includes(" ");
}

/**
 * True when a spelling has a space and one of its words is a function word
 * ("a way", "can not", "in to").
 */
export function isAccidentalSplit(spelling: string): boolean {
  if (!hasSpace(spelling)) {
    return false;
  }
  return spelling.split(" ").some((word) => FUNCTION_WORDS.has(word));
}

/** True for a hyphenated spelling with no space ("to-do"). */
export function isHyphenated(spelling: string): boolean {
  return spelling.includes("-") && !hasSpace(spelling);
}

/** True for exactly two words whose second word is a particle. */
export function isParticleSpelling(spelling: string): boolean {
  const words = spelling.split(" ");
  const second = words[1];
  return words.length === 2 && second !== undefined && PARTICLES.has(second);
}

/**
 * "verb-noun" when one spelling is two words ending in a particle and another
 * is a single word; otherwise "spelling".
 */
export function candidateKind(spellings: readonly string[]): CandidateKind {
  const hasParticle = spellings.some(isParticleSpelling);
  const hasOneWord = spellings.some((spelling) => !hasSpace(spelling));
  return hasParticle && hasOneWord ? "verb-noun" : "spelling";
}
