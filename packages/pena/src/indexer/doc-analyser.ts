import { Worker } from "node:worker_threads";
import type { VariantGroup } from "../config/variants-types.js";
import type { MarkdownSyntax } from "../markdown/parse-markdown.js";
import { PREPARE_TIME_LIMIT_MS } from "../prepare/doc-preparer.js";
import {
  createTimedWorker,
  type TimedWorkerInternals,
} from "../prepare/timed-worker.js";
import type { DocAnalysis, SkippedAnalysis } from "./doc-analysis.js";

/** Milliseconds a new worker may take to load before it counts as broken. */
const START_UP_LIMIT_MS = 30_000;

export interface DocAnalyserOptions {
  /** Resolved variant groups, sent to the worker as plain data. */
  readonly groups: readonly VariantGroup[];
  readonly productNames?: readonly string[];
  /** Milliseconds one doc may take. Defaults to PREPARE_TIME_LIMIT_MS. */
  readonly timeLimitMs?: number;
}

export interface DocAnalyser {
  /** Never rejects for a doc problem (time-limit and crash give a SkippedAnalysis); rejects only if the worker can't start or the analyser is closed. */
  analyse(text: string, syntax: MarkdownSyntax): Promise<DocAnalysis>;
  /** Stops the worker. Safe to call more than once. */
  close(): Promise<void>;
}

/** Internal seam for tests: supplies the worker and shorter limits. */
export type DocAnalyserInternals = TimedWorkerInternals;

/** Checks the shape of a result from the worker; the content is not audited. */
function isDocAnalysis(value: unknown): value is DocAnalysis {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value.kind === "analysed" || value.kind === "skipped")
  );
}

function skippedAnalysis(
  syntax: MarkdownSyntax,
  reason: "time-limit" | "preparation-error",
): SkippedAnalysis {
  return {
    kind: "skipped",
    syntax,
    reason,
    message: undefined,
    line: undefined,
    column: undefined,
  };
}

/** Same as createDocAnalyser, with the worker start and limits supplied. */
export function createDocAnalyserWith(
  internals: DocAnalyserInternals,
): DocAnalyser {
  const timed = createTimedWorker<DocAnalysis>({
    ...internals,
    isResult: isDocAnalysis,
    skip: skippedAnalysis,
    closedMessage: "The doc analyser is closed.",
    startUpMessage: "The analysis worker could not start.",
  });
  return {
    analyse: (text, syntax) => timed.run(text, syntax),
    close: () => timed.close(),
  };
}

export function createDocAnalyser(options: DocAnalyserOptions): DocAnalyser {
  const { groups, productNames } = options;
  return createDocAnalyserWith({
    timeLimitMs: options.timeLimitMs ?? PREPARE_TIME_LIMIT_MS,
    startUpLimitMs: START_UP_LIMIT_MS,
    startWorker: () =>
      new Worker(new URL("./analysis-worker.js", import.meta.url), {
        workerData: { groups, productNames },
      }),
  });
}
