import { isObjectId } from "../git/ref-name.js";
import { readCacheJson, writeCacheText, type CacheRead } from "./cache-file.js";
import { CacheError } from "./cache-error.js";
import { CACHE_PATH } from "./cache-location.js";
import type { OpenCache } from "./open-cache.js";

/** The largest entry file, 16 MiB. */
export const MAX_ENTRY_BYTES = 16 * 1024 * 1024;

function entryPath(blobId: string): readonly string[] {
  if (!isObjectId(blobId)) {
    throw new CacheError("bad-id");
  }
  return [...CACHE_PATH, "blobs", blobId.slice(0, 2), `${blobId}.json`];
}

/** JSON.stringify gives undefined for a function, but its type says string. */
function stringify(data: unknown): string | undefined {
  return JSON.stringify(data);
}

/** Saves the results for one blob. Replaces an earlier entry. */
export async function writeBlobEntry(
  cache: OpenCache,
  blobId: string,
  data: unknown,
): Promise<void> {
  const path = entryPath(blobId);
  let json: string | undefined;
  try {
    json = stringify(data);
  } catch (error) {
    throw new CacheError("unreadable", { cause: error });
  }
  if (json === undefined) {
    throw new CacheError("unreadable");
  }
  const text = `{"blob":${JSON.stringify(blobId)},"data":${json}}`;
  await writeCacheText(cache, path, text, MAX_ENTRY_BYTES);
}

/**
 * Reads the results for one blob. `parse` checks the saved data and returns
 * undefined for a wrong shape, which reads back as "bad".
 */
export async function readBlobEntry<T>(
  cache: OpenCache,
  blobId: string,
  parse: (data: unknown) => T | undefined,
): Promise<CacheRead<T>> {
  const path = entryPath(blobId);
  const read = await readCacheJson(cache, path, MAX_ENTRY_BYTES);
  if (read.kind !== "found") {
    return read;
  }
  const { value } = read;
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    !("blob" in value) ||
    value.blob !== blobId ||
    !("data" in value)
  ) {
    return { kind: "bad", reason: "The cache entry has the wrong shape." };
  }
  const parsed = parse(value.data);
  if (parsed === undefined) {
    return { kind: "bad", reason: "The cache entry data has the wrong shape." };
  }
  return { kind: "found", value: parsed };
}
