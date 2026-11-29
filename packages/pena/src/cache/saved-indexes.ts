import { isObjectId } from "../git/ref-name.js";
import {
  readCacheJson,
  toJsonText,
  writeCacheText,
  type CacheRead,
} from "./cache-file.js";
import { CacheError } from "./cache-error.js";
import { CACHE_PATH } from "./cache-location.js";
import type { OpenCache } from "./open-cache.js";

/** The largest saved index file, 64 MiB. */
export const MAX_SAVED_INDEX_BYTES = 64 * 1024 * 1024;

function savedIndexPath(commit: string): readonly string[] {
  if (!isObjectId(commit)) {
    throw new CacheError("bad-id");
  }
  return [...CACHE_PATH, "indexes", `${commit}.json`];
}

/** Saves the finished index of one commit. Replaces an earlier file. */
export async function writeSavedIndex(
  cache: OpenCache,
  commit: string,
  data: unknown,
): Promise<void> {
  const path = savedIndexPath(commit);
  const json = toJsonText(data);
  const text = `{"commit":${JSON.stringify(commit)},"data":${json}}`;
  await writeCacheText(cache, path, text, MAX_SAVED_INDEX_BYTES);
}

/**
 * Reads the saved index of one commit. `parse` checks the saved data and
 * returns undefined for a wrong shape, which reads back as "bad". A file that
 * names a different commit also reads as "bad".
 */
export async function readSavedIndex<T>(
  cache: OpenCache,
  commit: string,
  parse: (data: unknown) => T | undefined,
): Promise<CacheRead<T>> {
  const path = savedIndexPath(commit);
  const read = await readCacheJson(cache, path, MAX_SAVED_INDEX_BYTES);
  if (read.kind !== "found") {
    return read;
  }
  const { value } = read;
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    !("commit" in value) ||
    value.commit !== commit ||
    !("data" in value)
  ) {
    return { kind: "bad", reason: "The saved index has the wrong shape." };
  }
  const parsed = parse(value.data);
  if (parsed === undefined) {
    return { kind: "bad", reason: "The saved index data has the wrong shape." };
  }
  return { kind: "found", value: parsed };
}
