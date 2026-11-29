import { Worker } from "node:worker_threads";
import type { MarkdownSyntax } from "../markdown/parse-markdown.js";
import type { PrepareResult, SkippedDoc } from "./prepare-doc.js";
import {
  createTimedWorker,
  type TimedWorkerInternals,
} from "./timed-worker.js";
import { isPrepareResult } from "./worker-messages.js";

/** Milliseconds one doc may take before it is skipped. */
export const PREPARE_TIME_LIMIT_MS = 10_000;

/** Milliseconds a new worker may take to load before it counts as broken. */
const START_UP_LIMIT_MS = 30_000;

export interface DocPreparerOptions {
  /** Milliseconds one doc may take. Defaults to PREPARE_TIME_LIMIT_MS. */
  readonly timeLimitMs?: number;
  /** Product names for masking; the worker builds the matcher once. */
  readonly productNames?: readonly string[];
}

export interface DocPreparer {
  /** Never rejects for a doc problem; rejects only if the worker can't start or the preparer is closed. */
  prepare(text: string, syntax: MarkdownSyntax): Promise<PrepareResult>;
  /** Stops the worker. Safe to call more than once. */
  close(): Promise<void>;
}

/** Internal seam for tests: supplies the worker and a shorter start-up limit. */
export type DocPreparerInternals = TimedWorkerInternals;

function skippedDoc(
  syntax: MarkdownSyntax,
  reason: "time-limit" | "preparation-error",
): SkippedDoc {
  return {
    kind: "skipped",
    syntax,
    reason,
    message: undefined,
    line: undefined,
    column: undefined,
  };
}

/** Same as createDocPreparer, with the worker start and limits supplied. */
export function createDocPreparerWith(
  internals: DocPreparerInternals,
): DocPreparer {
  const timed = createTimedWorker<PrepareResult>({
    ...internals,
    isResult: isPrepareResult,
    skip: skippedDoc,
    closedMessage: "The doc preparer is closed.",
    startUpMessage: "The preparation worker could not start.",
  });
  return {
    prepare: (text, syntax) => timed.run(text, syntax),
    close: () => timed.close(),
  };
}

export function createDocPreparer(
  options: DocPreparerOptions = {},
): DocPreparer {
  const productNames = options.productNames;
  return createDocPreparerWith({
    timeLimitMs: options.timeLimitMs ?? PREPARE_TIME_LIMIT_MS,
    startUpLimitMs: START_UP_LIMIT_MS,
    startWorker: () =>
      new Worker(new URL("./prepare-worker.js", import.meta.url), {
        workerData: { productNames },
      }),
  });
}
