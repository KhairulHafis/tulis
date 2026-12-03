import { createCacheKey } from "../cache/cache-key.js";
import { findCacheLocation } from "../cache/cache-location.js";
import { openCache } from "../cache/open-cache.js";
import type { VariantGroup } from "../config/variants-types.js";
import type { GitRunner } from "../git/git-runner.js";
import {
  readLastChangedDates,
  type ReadLastChangedOptions,
} from "../git/last-changed.js";
import type { BuiltIndex } from "../indexer/build-index.js";
import { readStoredLines } from "../indexer/read-stored-lines.js";
import {
  storedLineKey,
  type CheckEvidence,
  type CheckEvidenceRequest,
} from "./evidence-model.js";
import { orderEvidenceDocs, pickCheckEvidence } from "./pick-evidence.js";

export interface CollectCheckEvidenceOptions {
  readonly runner: GitRunner;
  /** The same groups buildIndex was given. */
  readonly groups: readonly VariantGroup[];
  readonly index: BuiltIndex;
  /** The checked page's repo-relative path, as given to checkPage. */
  readonly pagePath: string;
  readonly requests: readonly CheckEvidenceRequest[];
  /** Passed to readLastChangedDates. */
  readonly lastChanged?: ReadLastChangedOptions;
}

/**
 * Up to MAX_CHECK_EVIDENCE evidence lines per request, from prod docs other
 * than the page itself: same-folder docs first, then the newest docs. A
 * missing or damaged cache entry only counts in `unavailableDocs`, and a
 * history that cannot be read only sets `datesStatus`. Rejects only for
 * cache-opening errors. With no requests, runs no git and opens no cache.
 */
export async function collectCheckEvidence(
  options: CollectCheckEvidenceOptions,
): Promise<CheckEvidence> {
  const { index, pagePath, requests } = options;
  if (requests.length === 0) {
    return { get: () => [], unavailableDocs: 0, datesStatus: "complete" };
  }
  const analysed = index.docs.filter((doc) => doc.outcome === "analysed");
  const cache = await openCache(
    await findCacheLocation(options.runner),
    createCacheKey(options.groups),
  );

  const datePaths = new Set(
    analysed.map((doc) => doc.path).filter((path) => path !== pagePath),
  );
  const last = await readLastChangedDates(
    options.runner,
    index.prod.commit,
    datePaths,
    options.lastChanged,
  );
  const docs = orderEvidenceDocs(analysed, pagePath, last.dates);

  const wanted = new Set(
    requests.map((request) => storedLineKey(request.dimension, request.value)),
  );
  const picked = await pickCheckEvidence({
    docs,
    requests,
    readLines: (blobId) =>
      cache.rebuilt
        ? Promise.resolve(undefined)
        : readStoredLines(cache, blobId, wanted, index.properNouns),
  });
  return {
    get: (request) => picked.get(request),
    unavailableDocs: picked.unavailableDocs,
    datesStatus: last.status,
  };
}
