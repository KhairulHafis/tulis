import { isObjectId } from "../git/ref-name.js";
import { listFolder, removeFile } from "../paths/safe-file.js";
import { toCacheError } from "./cache-retry.js";
import { CACHE_PATH } from "./cache-location.js";
import { MAX_RECENT_COMMITS } from "./cache-state.js";
import { readManifest } from "./manifests.js";
import type { OpenCache } from "./open-cache.js";

/** Pruning runs at most once a day. */
export const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Due when never pruned, when PRUNE_INTERVAL_MS or more has passed, or when
 * prunedAt is in the future (the clock went back).
 */
export function isPruneDue(prunedAt: number | undefined, now: number): boolean {
  return (
    prunedAt === undefined ||
    prunedAt > now ||
    now - prunedAt >= PRUNE_INTERVAL_MS
  );
}

export interface PruneResult {
  readonly manifests: number;
  readonly savedIndexes: number;
  readonly blobs: number;
}

const SUFFIX = ".json";

/** The ID in `<id>.json`, or undefined for any other name. */
function idOfFileName(name: string): string | undefined {
  if (!name.endsWith(SUFFIX)) {
    return undefined;
  }
  const id = name.slice(0, -SUFFIX.length);
  return isObjectId(id) ? id : undefined;
}

/**
 * Removes every `<id>.json` in `folder` whose ID is not wanted. Names that are
 * not `<id>.json` are left alone. Returns how many files this call removed.
 */
async function removeUnwanted(
  root: string,
  folder: readonly string[],
  isWanted: (id: string) => boolean,
): Promise<number> {
  const names = await listFolder(root, folder);
  let removed = 0;
  for (const name of names ?? []) {
    const id = idOfFileName(name);
    if (id === undefined || isWanted(id)) {
      continue;
    }
    if (await removeFile(root, [...folder, name])) {
      removed += 1;
    }
  }
  return removed;
}

/**
 * Keeps the manifests and saved indexes of `keep` (1 to MAX_RECENT_COMMITS
 * commits) and the blob entries their manifests name; deletes the rest.
 */
export async function pruneCache(
  cache: OpenCache,
  keep: readonly string[],
): Promise<PruneResult> {
  if (
    keep.length < 1 ||
    keep.length > MAX_RECENT_COMMITS ||
    new Set(keep).size !== keep.length ||
    !keep.every((commit) => isObjectId(commit))
  ) {
    throw new Error("The commits to keep are not valid.");
  }
  const root = cache.location.gitCommonDir;
  try {
    // A kept manifest that is missing or bad protects no blob entries.
    const protectedBlobs = new Set<string>();
    for (const commit of keep) {
      const read = await readManifest(cache, commit);
      if (read.kind === "found") {
        for (const blobId of read.value.files.values()) {
          protectedBlobs.add(blobId);
        }
      }
    }
    const keptCommits = new Set(keep);
    const isKept = (id: string): boolean => keptCommits.has(id);

    const manifests = await removeUnwanted(
      root,
      [...CACHE_PATH, "manifests"],
      isKept,
    );
    const savedIndexes = await removeUnwanted(
      root,
      [...CACHE_PATH, "indexes"],
      isKept,
    );

    let blobs = 0;
    const blobsPath = [...CACHE_PATH, "blobs"];
    for (const fanOut of (await listFolder(root, blobsPath)) ?? []) {
      // Only a fan-out folder a reader would use: the first two ID characters.
      if (!/^[0-9a-f]{2}$/.test(fanOut)) {
        continue;
      }
      blobs += await removeUnwanted(
        root,
        [...blobsPath, fanOut],
        (id) => id.slice(0, 2) !== fanOut || protectedBlobs.has(id),
      );
    }
    return { manifests, savedIndexes, blobs };
  } catch (error) {
    throw toCacheError(error);
  }
}
