import { readBlobEntry } from "../cache/blob-entries.js";
import { createCacheKey } from "../cache/cache-key.js";
import { findCacheLocation } from "../cache/cache-location.js";
import { openCache } from "../cache/open-cache.js";
import type { VariantGroup } from "../config/variants-types.js";
import { openBlobReader, type BlobReader } from "../git/blob-reader.js";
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
import { noteSpelling, SPELLING_SYNTAXES } from "./note-spelling.js";

export interface CollectEvidenceOptions {
  readonly runner: GitRunner;
  /** The same groups buildIndex was given (ResolvedGroups.groups). */
  readonly groups: readonly VariantGroup[];
  readonly index: BuiltIndex;
  readonly requests: readonly EvidenceRequest[];
}

/** Most entries read at once. */
const MAX_READS_IN_FLIGHT = 16;

const NOTE_SYNTAX_DIMENSION = "admonition.syntax";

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

/** The folder segments of a repo path (the file name is left out). */
function folderSegments(path: string): string[] {
  return path.split("/").slice(0, -1);
}

/** The longest run of leading folder segments that every path shares. */
function commonFolderPrefix(paths: readonly string[]): string[] {
  const first = paths[0];
  if (first === undefined) return [];
  let prefix = folderSegments(first);
  for (const path of paths) {
    const segments = folderSegments(path);
    let shared = 0;
    while (
      shared < prefix.length &&
      shared < segments.length &&
      prefix[shared] === segments[shared]
    ) {
      shared += 1;
    }
    prefix = prefix.slice(0, shared);
  }
  return prefix;
}

/** The first folder segment below the prefix; "" for a doc directly in the prefix folder. */
function topSection(path: string, prefixLength: number): string {
  return folderSegments(path)[prefixLength] ?? "";
}

/**
 * Picks up to MAX_EVIDENCE_PER_VALUE of the candidates (in path order) so the
 * first pointers show the spread of the docs, in three passes: one doc per top
 * section (the first folder below the scope's common prefix), then one doc per
 * folder among the rest, then the rest in path order. The result is in the
 * order picked.
 */
function pickSpread(
  candidates: readonly string[],
  prefixLength: number,
): string[] {
  const picked: string[] = [];
  const chosen = new Set<string>();
  const pass = (keyOf: (path: string) => string | undefined): void => {
    const seen = new Set<string>();
    for (const path of candidates) {
      if (picked.length >= MAX_EVIDENCE_PER_VALUE) return;
      if (chosen.has(path)) continue;
      const key = keyOf(path);
      if (key !== undefined) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      chosen.add(path);
      picked.push(path);
    }
  };
  pass((path) => topSection(path, prefixLength));
  pass((path) => JSON.stringify(folderSegments(path)));
  pass(() => undefined);
  return picked;
}

/** One line (1-based) of a blob's text, or undefined past the end. */
function lineOfText(content: Buffer, line: number): string | undefined {
  return content.toString("utf8").split(/\r?\n/)[line - 1];
}

/**
 * The note marker at the first pointer of each request that asks for one:
 * at most one blob read per request, through one hardened reader that is
 * always closed. Any failure leaves the request without a spelling.
 */
async function readSpellings(
  runner: GitRunner,
  requests: readonly EvidenceRequest[],
  results: ReadonlyMap<string, readonly EvidencePointer[]>,
  blobByPath: ReadonlyMap<string, string>,
): Promise<Map<string, string>> {
  const spellings = new Map<string, string>();
  const wanted = requests.filter(
    (request) =>
      request.dimension === NOTE_SYNTAX_DIMENSION &&
      SPELLING_SYNTAXES.has(request.value),
  );
  if (wanted.length === 0) return spellings;
  let reader: BlobReader | undefined;
  try {
    reader = openBlobReader(runner);
    for (const request of wanted) {
      const key = requestKey(request);
      if (spellings.has(key)) continue;
      const first = results.get(key)?.[0];
      const blobId =
        first === undefined ? undefined : blobByPath.get(first.file);
      if (first === undefined || blobId === undefined) continue;
      try {
        const blob = await reader.read(blobId);
        if (blob.kind !== "content") continue;
        const line = lineOfText(blob.content, first.line);
        const spelling =
          line === undefined ? undefined : noteSpelling(request.value, line);
        if (spelling !== undefined) spellings.set(key, spelling);
      } catch {
        // A failed read keeps the fixed label.
      }
    }
  } catch {
    // No reader: every request keeps the fixed label.
  } finally {
    await reader?.close();
  }
  return spellings;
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

  // The common folder prefix of all analysed docs of a scope, once per scope.
  const prefixLengths = new Map<string, number>();
  const prefixLengthFor = (request: EvidenceRequest): number => {
    const scopeKey = requestKey({ ...request, dimension: "", value: "" });
    const known = prefixLengths.get(scopeKey);
    if (known !== undefined) return known;
    const paths = analysed
      .filter((doc) => matchesScope(doc, request))
      .map((doc) => doc.path);
    const length = commonFolderPrefix(paths).length;
    prefixLengths.set(scopeKey, length);
    return length;
  };

  const results = new Map<string, readonly EvidencePointer[]>();
  for (const request of requests) {
    const key = requestKey(request);
    if (results.has(key)) continue;
    const vKey = valueKey(request.dimension, request.value);
    const lineByPath = new Map<string, number>();
    const candidates: string[] = [];
    for (const { doc, lines } of perDoc) {
      if (!matchesScope(doc, request)) continue;
      const line = lines.get(vKey);
      if (line === undefined) continue;
      lineByPath.set(doc.path, line);
      candidates.push(doc.path);
    }
    const pointers: EvidencePointer[] = pickSpread(
      candidates,
      prefixLengthFor(request),
    ).map((file) => ({
      file,
      line: lineByPath.get(file) ?? 1,
    }));
    results.set(key, pointers);
  }

  const blobByPath = new Map(analysed.map((doc) => [doc.path, doc.blobId]));
  const spellings = await readSpellings(
    options.runner,
    requests,
    results,
    blobByPath,
  );

  return {
    get: (request) => results.get(requestKey(request)) ?? NO_POINTERS,
    getSpelling: (request) => spellings.get(requestKey(request)),
    unavailableDocs,
  };
}
