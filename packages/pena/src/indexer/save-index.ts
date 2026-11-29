import {
  readCacheState,
  recordCommit,
  writeCacheState,
} from "../cache/cache-state.js";
import type { OpenCache } from "../cache/open-cache.js";
import { isPruneDue, pruneCache, type PruneResult } from "../cache/prune.js";
import { writeSavedIndex } from "../cache/saved-indexes.js";
import type { DocListingWarning } from "./list-docs.js";
import {
  MAX_SAVED_LISTING_WARNINGS,
  savedIndexData,
  type SavedIndex,
} from "./saved-index.js";

/** A finished run, ready to save: a SavedIndex that still holds the listing's warnings in full. */
export type FinishedIndex = Omit<SavedIndex, "listingWarnings"> & {
  readonly listingWarnings: readonly DocListingWarning[];
};

/**
 * Saves the index of `commit` (unless `finished` is undefined, as after a
 * time-limit skip, so the next run refreshes and retries), records the commit
 * in the state, and prunes when it is due. Resolves with what pruning deleted,
 * or undefined when it did not run.
 */
export async function saveIndexAndState(
  cache: OpenCache,
  commit: string,
  finished: FinishedIndex | undefined,
): Promise<PruneResult | undefined> {
  if (finished !== undefined) {
    const saved: SavedIndex = {
      ...finished,
      listingWarnings:
        finished.listingWarnings.length > MAX_SAVED_LISTING_WARNINGS
          ? null
          : finished.listingWarnings,
    };
    await writeSavedIndex(cache, commit, savedIndexData(saved));
  }

  // Read again: another process may have written the state meanwhile.
  let state = recordCommit(await readCacheState(cache), commit);
  let pruned: PruneResult | undefined;
  const now = Date.now();
  if (isPruneDue(state.prunedAt, now)) {
    pruned = await pruneCache(cache, state.recent);
    state = { recent: state.recent, prunedAt: now };
  }
  await writeCacheState(cache, state);
  return pruned;
}
