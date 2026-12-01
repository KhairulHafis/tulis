import type { DocType } from "./resolve-doc-type.js";

function isVowel(letter: string): boolean {
  return "aeiouAEIOU".includes(letter);
}

function isAsciiLetter(letter: string): boolean {
  return (letter >= "a" && letter <= "z") || (letter >= "A" && letter <= "Z");
}

/** True when `plural` is `name` plus "s", plus "es", or (consonant then y) minus y plus "ies". Exact and case-sensitive. */
function isPluralOf(plural: string, name: string): boolean {
  if (plural === `${name}s` || plural === `${name}es`) return true;
  if (name.length < 2 || !name.endsWith("y")) return false;
  const before = name.charAt(name.length - 2);
  return (
    isAsciiLetter(before) &&
    !isVowel(before) &&
    plural === `${name.slice(0, -1)}ies`
  );
}

/**
 * A folder-derived type that is the plural of a type some doc really got from
 * its frontmatter takes the frontmatter type, so "tasks" folder docs count
 * with "task". Only the type changes: the doc stays `from: "folder"`. Rule and
 * frontmatter types never change. Pure; returns a new array in the same order.
 */
export function mergePluralFolderTypes(types: readonly DocType[]): DocType[] {
  const frontmatterTypes = new Set<string>();
  for (const docType of types) {
    if (docType.from === "frontmatter") frontmatterTypes.add(docType.type);
  }
  // Sorted, so a folder with two possible singulars always picks the same one.
  const candidates = [...frontmatterTypes].sort();
  const merged = new Map<string, string>();
  return types.map((docType) => {
    if (docType.from !== "folder") return docType;
    let target = merged.get(docType.type);
    if (target === undefined) {
      target =
        candidates.find((name) => isPluralOf(docType.type, name)) ??
        docType.type;
      merged.set(docType.type, target);
    }
    if (target === docType.type) return docType;
    return Object.freeze({ from: "folder", type: target });
  });
}
