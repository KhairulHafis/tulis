import { Worker } from "node:worker_threads";
import type { MarkdownSyntax } from "../markdown/parse-markdown.js";
import { PREPARE_TIME_LIMIT_MS } from "../prepare/doc-preparer.js";
import type { PrepareSkipReason } from "../prepare/prepare-doc.js";
import {
  createTimedWorker,
  type TimedWorkerInternals,
} from "../prepare/timed-worker.js";
import type { DocSpellings } from "./discovery-types.js";

/** Milliseconds a new worker may take to load before it counts as broken. */
const START_UP_LIMIT_MS = 30_000;

/** What the worker answers for one doc. */
export type SpellingResult =
  | { readonly kind: "counted"; readonly spellings: DocSpellings }
  | { readonly kind: "skipped"; readonly reason: PrepareSkipReason };

export interface SpellingCounterOptions {
  /** Milliseconds one doc may take. Defaults to PREPARE_TIME_LIMIT_MS. */
  readonly timeLimitMs?: number;
}

export interface SpellingCounter {
  /** Never rejects for a doc problem (time-limit and crash give a skipped result); rejects only if the worker can't start or the counter is closed. */
  count(text: string, syntax: MarkdownSyntax): Promise<SpellingResult>;
  /** Stops the worker. Safe to call more than once. */
  close(): Promise<void>;
}

/** Internal seam for tests: supplies the worker and shorter limits. */
export type SpellingCounterInternals = TimedWorkerInternals;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Checks the shape of a result from the worker; the content is not audited. */
function isSpellingResult(value: unknown): value is SpellingResult {
  if (!isRecord(value)) return false;
  if (value.kind === "skipped") return typeof value.reason === "string";
  return (
    value.kind === "counted" &&
    isRecord(value.spellings) &&
    Array.isArray(value.spellings.spellings) &&
    typeof value.spellings.truncated === "boolean"
  );
}

function skippedResult(
  _syntax: MarkdownSyntax,
  reason: "time-limit" | "preparation-error",
): SpellingResult {
  return { kind: "skipped", reason };
}

/** Same as createSpellingCounter, with the worker start and limits supplied. */
export function createSpellingCounterWith(
  internals: SpellingCounterInternals,
): SpellingCounter {
  const timed = createTimedWorker<SpellingResult>({
    ...internals,
    isResult: isSpellingResult,
    skip: skippedResult,
    closedMessage: "The spelling counter is closed.",
    startUpMessage: "The spelling worker could not start.",
  });
  return {
    count: (text, syntax) => timed.run(text, syntax),
    close: () => timed.close(),
  };
}

/** One worker thread, started on first use, with a time limit per doc. */
export function createSpellingCounter(
  options: SpellingCounterOptions = {},
): SpellingCounter {
  return createSpellingCounterWith({
    timeLimitMs: options.timeLimitMs ?? PREPARE_TIME_LIMIT_MS,
    startUpLimitMs: START_UP_LIMIT_MS,
    startWorker: () =>
      new Worker(new URL("./spelling-worker.js", import.meta.url)),
  });
}
