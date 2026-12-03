import { readBlobEntry } from "../cache/blob-entries.js";
import type { OpenCache } from "../cache/open-cache.js";
import {
  storedLineKey,
  type StoredLine,
  type StoredLines,
} from "../checker/evidence-model.js";
import { parseDocAnalysis } from "./analysis-entry.js";
import { settleHeadingCase } from "./settle-heading-case.js";

/**
 * The first stored observation of each wanted key (storedLineKey) in one
 * blob's analysis, after settleHeadingCase with the run's proper nouns;
 * undefined unless the entry is found and analysed. Never rejects for a
 * missing or damaged entry.
 */
export async function readStoredLines(
  cache: OpenCache,
  blobId: string,
  wanted: ReadonlySet<string>,
  properNouns: ReadonlySet<string>,
): Promise<StoredLines | undefined> {
  const read = await readBlobEntry(cache, blobId, parseDocAnalysis);
  if (read.kind !== "found" || read.value.kind !== "analysed") {
    return undefined;
  }
  const lines = new Map<string, StoredLine>();
  for (const observation of settleHeadingCase(read.value, properNouns)) {
    const key = storedLineKey(observation.dimension, observation.value);
    if (wanted.has(key) && !lines.has(key)) {
      lines.set(key, { line: observation.line, text: observation.text });
    }
  }
  return { syntax: read.value.syntax, lines };
}
