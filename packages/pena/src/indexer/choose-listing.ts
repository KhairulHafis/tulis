import { readCacheState } from "../cache/cache-state.js";
import type { OpenCache } from "../cache/open-cache.js";
import { readSavedIndex } from "../cache/saved-indexes.js";
import { diffTrees, type TreeDiff } from "../git/diff-tree.js";
import { GitCommandError, type GitRunner } from "../git/git-runner.js";
import {
  listDocs,
  type DocListing,
  type DocSelectionConfig,
} from "./list-docs.js";
import { refreshListing } from "./refresh-listing.js";
import { parseSavedIndex } from "./saved-index.js";

export interface ChosenListing {
  readonly listing: DocListing;
  readonly freshness: "incremental" | "full";
}

export interface ChooseListingOptions {
  readonly runner: GitRunner;
  readonly cache: OpenCache;
  readonly config: DocSelectionConfig;
  readonly commit: string;
  readonly settingsHash: string;
  readonly refresh: "auto" | "full";
}

/**
 * The doc list at `commit`. Incremental, from the last indexed commit's
 * saved index (docs and listing warnings) plus a tree diff, when that commit is
 * known and was built with the same settings. Full otherwise, also when git
 * cannot diff against the base commit (gone, or another hash format). Any
 * other error propagates.
 */
export async function chooseListing(
  options: ChooseListingOptions,
): Promise<ChosenListing> {
  const { runner, cache, config, commit } = options;
  const full = async (): Promise<ChosenListing> => ({
    listing: await listDocs(runner, commit, config),
    freshness: "full",
  });
  if (options.refresh === "full") return full();

  const base = (await readCacheState(cache)).recent[0];
  if (base === undefined) return full();
  // The saved index is one snapshot: its docs are the base listing, built with
  // the settings its hash names. The manifest can come from a later run with
  // other settings, so it is not used.
  const saved = await readSavedIndex(cache, base, parseSavedIndex);
  if (
    saved.kind !== "found" ||
    saved.value.settingsHash !== options.settingsHash ||
    saved.value.listingWarnings === null
  ) {
    return full();
  }

  let diff: TreeDiff;
  try {
    diff = await diffTrees(runner, base, commit);
  } catch (error) {
    if (error instanceof GitCommandError) return full();
    throw error;
  }
  return {
    listing: refreshListing(
      {
        files: new Map(saved.value.docs.map((doc) => [doc.path, doc.blobId])),
        warnings: saved.value.listingWarnings,
      },
      diff,
      config,
    ),
    freshness: "incremental",
  };
}
