import { openBlobReader, type BlobReader } from "../git/blob-reader.js";
import { resolveProdRef } from "../git/prod-ref.js";
import { listDocs, type DocFile } from "../indexer/list-docs.js";
import { runLimited } from "../indexer/build-index.js";
import { PREPARE_TIME_LIMIT_MS } from "../prepare/doc-preparer.js";
import type { CollectedRepo, CollectRepoOptions } from "./discovery-types.js";
import { createSpellingTally } from "./count-spellings.js";
import {
  createSpellingCounter,
  type SpellingCounter,
  type SpellingResult,
} from "./spelling-counter.js";

const DEFAULT_WORKERS = 1;
const MAX_WORKERS = 16;

function checkWorkers(workers: number | undefined): number {
  if (workers === undefined) return DEFAULT_WORKERS;
  if (!Number.isInteger(workers) || workers < 1 || workers > MAX_WORKERS) {
    throw new Error(
      `The workers option must be a whole number from 1 to ${String(MAX_WORKERS)}.`,
    );
  }
  return workers;
}

/** What happened to one listed doc. */
type DocOutcome =
  | { readonly kind: "result"; readonly result: SpellingResult }
  | { readonly kind: "too-large" }
  | { readonly kind: "missing" };

/**
 * Counts the spellings of every doc on the repo's prod branch. Each listed
 * path is read and counted on a worker thread; results go into the tally in
 * listing order. Rejects with NoProdRefError, GitCommandError or GlobError;
 * never for a single doc's problem. Throws Error for bad options.
 */
export async function collectRepoSpellings(
  options: CollectRepoOptions,
): Promise<CollectedRepo> {
  const { runner, config, repo } = options;
  const workerCount = checkWorkers(options.workers);
  const prod = await resolveProdRef(runner, config.prodBranch);
  const listing = await listDocs(runner, prod.commit, config);
  const docs: readonly DocFile[] = listing.docs;
  const total = docs.length;
  const tally = createSpellingTally(repo);
  const skipped = new Map<string, number>();
  const countSkip = (reason: string): void => {
    skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
  };

  let done = 0;
  options.onProgress?.({ done, total });

  const counters: SpellingCounter[] = [];
  let reader: BlobReader | undefined;
  try {
    reader = openBlobReader(runner, { maxBlobBytes: config.maxFileSize });
    const blobReader = reader;
    for (let i = 0; i < workerCount; i += 1) {
      counters.push(
        createSpellingCounter({
          timeLimitMs: options.timeLimitMs ?? PREPARE_TIME_LIMIT_MS,
        }),
      );
    }

    // Finished results wait here until every earlier doc is in the tally.
    const finished = new Map<number, DocOutcome>();
    let nextToAdd = 0;
    let nextToStart = 0;
    let failed = false;
    let wake: (() => void)[] = [];

    const wakeAll = (): void => {
      const waiting = wake;
      wake = [];
      for (const resume of waiting) resume();
    };

    const drain = (): void => {
      for (;;) {
        const outcome = finished.get(nextToAdd);
        const doc = docs[nextToAdd];
        if (outcome === undefined || doc === undefined) break;
        finished.delete(nextToAdd);
        nextToAdd += 1;
        if (outcome.kind !== "result") {
          countSkip(outcome.kind);
        } else if (outcome.result.kind === "skipped") {
          countSkip(outcome.result.reason);
        } else {
          tally.add(
            { path: doc.path, blobId: doc.blobId },
            outcome.result.spellings,
          );
        }
      }
      wakeAll();
    };

    const work = async (
      doc: DocFile,
      counter: SpellingCounter,
    ): Promise<DocOutcome> => {
      const blob = await blobReader.read(doc.blobId);
      if (blob.kind === "too-large") return { kind: "too-large" };
      if (blob.kind === "missing") return { kind: "missing" };
      const result = await counter.count(
        blob.content.toString("utf8"),
        doc.syntax,
      );
      return { kind: "result", result };
    };

    const lane = async (counter: SpellingCounter): Promise<void> => {
      while (!failed && nextToStart < total) {
        // At most workerCount docs are started but not yet in the tally.
        if (nextToStart - nextToAdd >= workerCount) {
          await new Promise<void>((resume) => {
            wake.push(resume);
          });
          continue;
        }
        const index = nextToStart;
        nextToStart += 1;
        const doc = docs[index];
        if (doc === undefined) continue;
        try {
          finished.set(index, await work(doc, counter));
        } catch (error) {
          failed = true;
          wakeAll();
          throw error;
        }
        done += 1;
        options.onProgress?.({ done, total });
        drain();
      }
    };

    await runLimited(counters, workerCount, lane);
  } catch (error) {
    // The real error wins over any failure to close.
    await Promise.allSettled([
      ...counters.map((counter) => counter.close()),
      reader?.close(),
    ]);
    throw error;
  }
  // After success, a failure to close is reported.
  const closing = await Promise.allSettled([
    ...counters.map((counter) => counter.close()),
    reader.close(),
  ]);
  for (const result of closing) {
    if (result.status === "rejected") throw result.reason as unknown;
  }

  return {
    ...tally.finish(),
    prodCommit: prod.commit,
    docsListed: total,
    skipped,
  };
}
