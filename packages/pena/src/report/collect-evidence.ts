import { readBlobEntry } from "../cache/blob-entries.js";
import { createCacheKey } from "../cache/cache-key.js";
import { findCacheLocation } from "../cache/cache-location.js";
import { openCache } from "../cache/open-cache.js";
import type { VariantGroup } from "../config/variants-types.js";
import type { GitRunner } from "../git/git-runner.js";
import { parseDocAnalysis } from "../indexer/analysis-entry.js";
import {
  runLimited,
  type BuiltIndex,
  type IndexedDoc,
} from "../indexer/build-index.js";
import { settleHeadingCase } from "../indexer/settle-heading-case.js";
import {
  MAX_EVIDENCE_PER_VALUE,
  type CollectedEvidence,
  type EvidencePointer,
  type EvidenceRequest,
} from "./report-model.js";

export interface CollectEvidenceOptions {
  readonly runner: GitRunner;
  /** The same groups buildIndex was given (ResolvedGroups.groups). */
  readonly groups: readonly VariantGroup[];
  readonly index: BuiltIndex;
  readonly requests: readonly EvidenceRequest[];
}

/** Most entries read at once. */
const MAX_READS_IN_FLIGHT = 16;

const NO_POINTERS: readonly EvidencePointer[] = [];

/** Lookup key for a request; never a joined string. */
function requestKey(request: EvidenceRequest): string {
  const { scope } = request;
  return JSON.stringify([
    scope.kind,
    scope.kind === "doc-type" ? scope.type : "",
    request.dimension,
    request.value,
  ]);
}

function valueKey(dimension: string, value: string): string {
  return JSON.stringify([dimension, value]);
}

function matchesScope(doc: IndexedDoc, request: EvidenceRequest): boolean {
  if (doc.outcome !== "analysed") return false;
  const { scope } = request;
  if (scope.kind === "repo") return true;
  return (
    doc.docType !== undefined &&
    doc.docType.from !== "none" &&
    doc.docType.type === scope.type
  );
}

/** The first line of each wanted (dimension, value) in one blob, or undefined when the entry cannot be used. */
type BlobLines = {
  readonly syntax: string;
  readonly lines: ReadonlyMap<string, number>;
};

async function readBlobLines(
  cache: Awaited<ReturnType<typeof openCache>>,
  blobId: string,
  wanted: ReadonlySet<string>,
  properNouns: ReadonlySet<string>,
): Promise<BlobLines | undefined> {
  const read = await readBlobEntry(cache, blobId, parseDocAnalysis);
  if (read.kind !== "found" || read.value.kind !== "analysed") {
    return undefined;
  }
  const lines = new Map<string, number>();
  for (const observation of settleHeadingCase(read.value, properNouns)) {
    const key = valueKey(observation.dimension, observation.value);
    if (wanted.has(key) && !lines.has(key)) {
      lines.set(key, observation.line);
    }
  }
  return { syntax: read.value.syntax, lines };
}

/**
 * Picks up to MAX_EVIDENCE_PER_VALUE pointers for each request from the
 * stored analyses. A missing, damaged or mismatched entry only counts in
 * `unavailableDocs`. Rejects for git and cache-opening errors.
 */
export async function collectEvidence(
  options: CollectEvidenceOptions,
): Promise<CollectedEvidence> {
  const { index, requests } = options;
  const analysed = index.docs.filter((doc) => doc.outcome === "analysed");
  const cache = await openCache(
    await findCacheLocation(options.runner),
    createCacheKey(options.groups),
  );

  const wanted = new Set<string>();
  for (const request of requests) {
    wanted.add(valueKey(request.dimension, request.value));
  }

  // One read per blob; results land in a map and are used in path order.
  const blobIds = [...new Set(analysed.map((doc) => doc.blobId))];
  const byBlob = new Map<string, BlobLines | undefined>();
  if (!cache.rebuilt) {
    await runLimited(blobIds, MAX_READS_IN_FLIGHT, async (blobId) => {
      byBlob.set(
        blobId,
        await readBlobLines(cache, blobId, wanted, index.properNouns),
      );
    });
  }

  let unavailableDocs = 0;
  // Usable doc paths in path order, with the lines found for them.
  const perDoc: {
    readonly doc: IndexedDoc;
    readonly lines: ReadonlyMap<string, number>;
  }[] = [];
  for (const doc of analysed) {
    const blob = byBlob.get(doc.blobId);
    if (blob === undefined || blob.syntax !== doc.syntax) {
      unavailableDocs += 1;
      continue;
    }
    perDoc.push({ doc, lines: blob.lines });
  }

  const results = new Map<string, readonly EvidencePointer[]>();
  for (const request of requests) {
    const key = requestKey(request);
    if (results.has(key)) continue;
    const vKey = valueKey(request.dimension, request.value);
    const pointers: EvidencePointer[] = [];
    for (const { doc, lines } of perDoc) {
      if (pointers.length >= MAX_EVIDENCE_PER_VALUE) break;
      if (!matchesScope(doc, request)) continue;
      const line = lines.get(vKey);
      if (line !== undefined) pointers.push({ file: doc.path, line });
    }
    results.set(key, pointers);
  }

  return {
    get: (request) => results.get(requestKey(request)) ?? NO_POINTERS,
    unavailableDocs,
  };
}
