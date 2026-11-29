import {
  createFolders,
  planWrite,
  readRegularFileCapped,
  removeFolderTree,
  writeFileAtomic,
} from "../paths/safe-file.js";
import {
  resolveForRead,
  SafePathError,
  type RelativePath,
} from "../paths/safe-path.js";
import { isRaceCode, retryOnRace, toCacheError } from "./cache-retry.js";
import { CACHE_PATH, type CacheLocation } from "./cache-location.js";
import { isSameCacheKey, type CacheKey } from "./cache-key.js";

export interface OpenCache {
  readonly location: CacheLocation;
  readonly key: CacheKey;
  /** True when the cache was missing or its key differed, so it starts empty. */
  readonly rebuilt: boolean;
}

const KEY_FILE = "key.json";
const KEY_PATH: RelativePath = [...CACHE_PATH, KEY_FILE];
const MAX_KEY_BYTES = 4096;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True only for a valid key.json that equals `key`. */
function readsAsKey(text: string, key: CacheKey): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  if (!isPlainObject(parsed)) {
    return false;
  }
  const names = Object.keys(parsed).sort();
  if (
    names.length !== 3 ||
    names[0] !== "analysisVersion" ||
    names[1] !== "formatVersion" ||
    names[2] !== "variantsHash"
  ) {
    return false;
  }
  const { formatVersion, analysisVersion, variantsHash } = parsed;
  if (
    typeof formatVersion !== "number" ||
    typeof analysisVersion !== "number" ||
    typeof variantsHash !== "string"
  ) {
    return false;
  }
  return isSameCacheKey({ formatVersion, analysisVersion, variantsHash }, key);
}

async function savedKeyMatches(root: string, key: CacheKey): Promise<boolean> {
  // A link on the way throws here: that is not a rebuild case.
  const file = await resolveForRead(root, KEY_PATH, { allowLinks: false });
  if (file === undefined) {
    return false;
  }
  let bytes: Buffer;
  try {
    bytes = await readRegularFileCapped(file, MAX_KEY_BYTES);
  } catch (error) {
    if (
      isRaceCode(error) ||
      (error instanceof SafePathError &&
        (error.problem === "not-a-file" || error.problem === "too-large"))
    ) {
      return false;
    }
    throw error;
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return false;
  }
  return readsAsKey(text, key);
}

async function rebuild(root: string, key: CacheKey): Promise<void> {
  const text = `${JSON.stringify(key)}\n`;
  await retryOnRace(
    async () => {
      await removeFolderTree(root, CACHE_PATH);
      const plan = await planWrite(root, KEY_PATH);
      const folder = await createFolders(plan);
      // The cache is disposable: skipping fsync is 25 times faster, and a torn
      // file after a power cut reads back as "bad", so Tulis just re-reads it.
      await writeFileAtomic(folder, KEY_FILE, text, 0o644, { durable: false });
    },
    // The other process may have finished: then its cache is ours too.
    () => savedKeyMatches(root, key),
  );
}

/**
 * Opens `tulis/cache` in the git common folder. When the saved key is missing
 * or differs, the whole cache folder (and only that) is deleted and a new key
 * is written. A link on the way throws and changes nothing.
 */
export async function openCache(
  location: CacheLocation,
  key: CacheKey,
): Promise<OpenCache> {
  try {
    if (await savedKeyMatches(location.gitCommonDir, key)) {
      return { location, key, rebuilt: false };
    }
    await rebuild(location.gitCommonDir, key);
    return { location, key, rebuilt: true };
  } catch (error) {
    throw toCacheError(error);
  }
}
