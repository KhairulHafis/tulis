import { ID_PATTERN, MAX_ID_LENGTH } from "../config/check-variants.js";

/** Is this a valid group id? */
export function isValidId(id: string): boolean {
  return id.length <= MAX_ID_LENGTH && ID_PATTERN.test(id);
}

function trimDashes(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === "-") {
    start += 1;
  }
  while (end > start && text[end - 1] === "-") {
    end -= 1;
  }
  return text.slice(start, end);
}

/** The id a candidate starts with: its key when that is a valid id, else a slug of its first spelling, else "group". */
export function baseId(key: string, firstSpelling: string): string {
  if (isValidId(key)) {
    return key;
  }
  const slug = trimDashes(
    trimDashes(firstSpelling.toLowerCase().replace(/[^a-z0-9]+/g, "-")).slice(
      0,
      MAX_ID_LENGTH,
    ),
  );
  return slug === "" ? "group" : slug;
}

/** `id`, or `id-2`, `id-3`, ... (at most 64 characters) for the first one not in `taken`. */
export function freeId(id: string, taken: ReadonlySet<string>): string {
  if (!taken.has(id)) {
    return id;
  }
  for (let n = 2; ; n += 1) {
    const suffix = `-${String(n)}`;
    const head = trimDashes(id.slice(0, MAX_ID_LENGTH - suffix.length));
    const next = `${head}${suffix}`;
    if (!taken.has(next)) {
      return next;
    }
  }
}
