import type { MarkdownSyntax } from "../markdown/parse-markdown.js";
import type { PrepareResult } from "./prepare-doc.js";

/** Main thread to worker. */
export interface PrepareRequest {
  readonly id: number;
  readonly text: string;
  readonly syntax: MarkdownSyntax;
}

/** Worker to main thread. */
export type WorkerMessage =
  | { readonly type: "ready" }
  | {
      readonly type: "result";
      readonly id: number;
      readonly result: PrepareResult;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isPrepareRequest(value: unknown): value is PrepareRequest {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.text === "string" &&
    (value.syntax === "markdown" || value.syntax === "mdx")
  );
}

/** Checks the shape of a result from the preparation worker; the content is not audited. */
export function isPrepareResult(value: unknown): value is PrepareResult {
  return (
    isRecord(value) && (value.kind === "prepared" || value.kind === "skipped")
  );
}

/** Worker to main thread, for any kind of result. */
export type Reply<Result> =
  | { readonly type: "ready" }
  | { readonly type: "result"; readonly id: number; readonly result: Result };

/** Checks the shape of a message from a worker; the result is checked by `isResult`. */
export function isReply<Result>(
  value: unknown,
  isResult: (result: unknown) => result is Result,
): value is Reply<Result> {
  if (!isRecord(value)) {
    return false;
  }
  if (value.type === "ready") {
    return true;
  }
  return (
    value.type === "result" &&
    typeof value.id === "number" &&
    isResult(value.result)
  );
}

/** Checks the shape of a message from the preparation worker. */
export function isWorkerMessage(value: unknown): value is WorkerMessage {
  return isReply(value, isPrepareResult);
}
