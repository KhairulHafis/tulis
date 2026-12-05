import { Scalar } from "yaml";
import { rejectedKey } from "../config/check-variants.js";
import { entryMap, wordList, wordScalar } from "../config/edit-variants.js";
import { topLevelList } from "../config/edit-team-file.js";
import { MAX_VARIANTS_BYTES } from "../config/load-variants.js";
import {
  parseYamlDocument,
  serializeYamlDocument,
} from "../config/parse-yaml.js";
import { parseSeedGroups } from "../terms/seed-groups.js";
import type {
  ProposedGroup,
  ReviewDecisions,
  SeedMergeResult,
  SeedSkipReason,
} from "./review-types.js";

function wordsOf(group: ProposedGroup): readonly string[] {
  return group.kind === "synonym" ? group.variants : [group.noun, group.verb];
}

/** The groups to add: accepted candidates in file order, then added groups. */
function groupsToAdd(decisions: ReviewDecisions): ProposedGroup[] {
  const groups: ProposedGroup[] = [];
  for (const candidate of decisions.candidates) {
    if (candidate.decision === "accept") {
      groups.push(candidate.group);
    }
  }
  groups.push(...decisions.added);
  return groups;
}

function entryFor(group: ProposedGroup) {
  const pairs: (readonly [string, unknown])[] = [
    ["id", new Scalar(group.id)],
    ["kind", new Scalar(group.kind)],
  ];
  if (group.kind === "synonym") {
    pairs.push(["variants", wordList(group.variants)]);
  } else {
    pairs.push(["noun", wordScalar(group.noun)]);
    pairs.push(["verb", wordScalar(group.verb)]);
  }
  return entryMap(pairs);
}

/**
 * Adds the accepted and added groups to the seed file text, keeping the file's
 * comments, line endings and existing groups. Skips a group whose id or words
 * the seed list already has. Throws SeedListError when the seed text, or the
 * result, is not a valid seed list.
 */
export function mergeIntoSeeds(
  seedText: string,
  decisions: ReviewDecisions,
): SeedMergeResult {
  const existing = parseSeedGroups(seedText);
  const ids = new Set(existing.map((group) => group.id));
  const wordKeys = new Set(
    existing.map((group) => rejectedKey(wordsOf(group))),
  );

  const toAdd: ProposedGroup[] = [];
  const skipped: { id: string; reason: SeedSkipReason }[] = [];
  for (const group of groupsToAdd(decisions)) {
    const key = rejectedKey(wordsOf(group));
    if (ids.has(group.id)) {
      skipped.push({ id: group.id, reason: "same-id" });
    } else if (wordKeys.has(key)) {
      skipped.push({ id: group.id, reason: "same-words" });
    } else {
      ids.add(group.id);
      wordKeys.add(key);
      toAdd.push(group);
    }
  }
  if (toAdd.length === 0) {
    return { text: seedText, added: [], skipped };
  }

  const parsed = parseYamlDocument(seedText, { maxBytes: MAX_VARIANTS_BYTES });
  const list = topLevelList(parsed, "groups");
  if (list === undefined) {
    throw new TypeError("The seed list has no groups list to add to.");
  }
  for (const group of toAdd) {
    list.add(entryFor(group));
  }
  const text = serializeYamlDocument(parsed.document, {
    lineEnding: parsed.lineEnding,
    bom: parsed.hasBom,
    indentSeq: parsed.indentSeq,
    maxBytes: MAX_VARIANTS_BYTES,
  });
  parseSeedGroups(text);
  return { text, added: toAdd.map((group) => group.id), skipped };
}
