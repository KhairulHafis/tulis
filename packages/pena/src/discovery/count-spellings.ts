import { SourceLines } from "../markdown/source-lines.js";
import type { PreparedDoc } from "../prepare/prepare-doc.js";
import type { Token } from "../language/tokens.js";
import {
  MAX_EXAMPLES_PER_SPELLING,
  MAX_SPELLING_LENGTH,
  MAX_SPELLINGS_PER_DOC,
  MAX_SPELLINGS_PER_REPO,
  type DocSpelling,
  type DocSpellings,
  type ExampleRef,
  type RepoSpellings,
  type SpellingTally,
  type SpellingTallyBuilder,
} from "./discovery-types.js";

const HAS_LETTER = /\p{L}/u;
const ONLY_SPACE = /^\s+$/u;

/** A word with at least one letter and no underscore. */
function isCountableWord(token: Token): boolean {
  return (
    token.kind === "word" &&
    HAS_LETTER.test(token.text) &&
    !token.text.includes("_")
  );
}

function spellingOf(token: Token): string {
  return token.text.normalize("NFC").toLowerCase();
}

interface DocEntry {
  uses: number;
  readonly line: number;
  readonly column: number;
}

/** Counts spellings, holding at most `maxSpellings` distinct ones. */
export function countSpellingsUpTo(
  doc: PreparedDoc,
  maxSpellings: number,
): DocSpellings {
  const source = doc.parsed.source;
  const lines = new SourceLines(source);
  const held = new Map<string, DocEntry>();
  let truncated = false;

  const count = (spelling: string, offset: number): void => {
    if (spelling.length > MAX_SPELLING_LENGTH) {
      return;
    }
    const entry = held.get(spelling);
    if (entry !== undefined) {
      entry.uses += 1;
    } else if (held.size >= maxSpellings) {
      truncated = true;
    } else {
      const { line, column } = lines.at(offset);
      held.set(spelling, { uses: 1, line, column });
    }
  };

  for (const block of doc.blocks) {
    for (const sentence of block.sentences) {
      let previous: Token | undefined;
      let previousSpelling = "";
      for (const token of sentence.tokens) {
        if (!isCountableWord(token)) {
          previous = undefined;
          continue;
        }
        const spelling = spellingOf(token);
        count(spelling, token.source.start);
        if (previous !== undefined) {
          const gap = source.slice(previous.source.end, token.source.start);
          if (ONLY_SPACE.test(gap)) {
            count(`${previousSpelling} ${spelling}`, previous.source.start);
          }
        }
        previous = token;
        previousSpelling = spelling;
      }
    }
  }

  const spellings: DocSpelling[] = [];
  for (const [spelling, entry] of held) {
    spellings.push({
      spelling,
      uses: entry.uses,
      line: entry.line,
      column: entry.column,
    });
  }
  spellings.sort((a, b) =>
    a.spelling < b.spelling ? -1 : a.spelling > b.spelling ? 1 : 0,
  );
  return { spellings, truncated };
}

/** Counts every one-word and two-word spelling in a prepared doc. */
export function countSpellings(doc: PreparedDoc): DocSpellings {
  return countSpellingsUpTo(doc, MAX_SPELLINGS_PER_DOC);
}

interface TallyEntry {
  uses: number;
  docs: number;
  readonly examples: ExampleRef[];
}

function folderOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

/** Like createSpellingTally, with the repo cap as a parameter (for tests). */
export function createSpellingTallyUpTo(
  repo: string,
  maxSpellings: number,
): SpellingTallyBuilder {
  const held = new Map<string, TallyEntry>();
  let docsCounted = 0;
  let truncated = false;
  let finished = false;

  return {
    add(doc, spellings) {
      if (finished) {
        throw new Error("The spelling tally is finished.");
      }
      docsCounted += 1;
      if (spellings.truncated) {
        truncated = true;
      }
      const folder = folderOf(doc.path);
      for (const item of spellings.spellings) {
        let entry = held.get(item.spelling);
        if (entry !== undefined) {
          entry.uses += item.uses;
          entry.docs += 1;
        } else if (held.size >= maxSpellings) {
          truncated = true;
          continue;
        } else {
          entry = { uses: item.uses, docs: 1, examples: [] };
          held.set(item.spelling, entry);
        }
        const examples = entry.examples;
        if (
          examples.length < MAX_EXAMPLES_PER_SPELLING &&
          !examples.some((example) => folderOf(example.path) === folder)
        ) {
          examples.push({
            path: doc.path,
            blobId: doc.blobId,
            line: item.line,
            column: item.column,
          });
        }
      }
    },
    finish(): RepoSpellings {
      if (finished) {
        throw new Error("The spelling tally is finished.");
      }
      finished = true;
      const spellings: ReadonlyMap<string, SpellingTally> = held;
      return { repo, docsCounted, spellings, truncated };
    },
  };
}

/** Starts the totals for one repo. */
export function createSpellingTally(repo: string): SpellingTallyBuilder {
  return createSpellingTallyUpTo(repo, MAX_SPELLINGS_PER_REPO);
}
