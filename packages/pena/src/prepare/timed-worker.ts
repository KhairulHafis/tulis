import type { Worker } from "node:worker_threads";
import type { MarkdownSyntax } from "../markdown/parse-markdown.js";
import { isReply, type PrepareRequest } from "./worker-messages.js";

/** Internal seam for tests: supplies the worker and shorter limits. */
export interface TimedWorkerInternals {
  readonly timeLimitMs: number;
  readonly startUpLimitMs: number;
  readonly startWorker: () => Worker;
}

export interface TimedWorkerConfig<Result> extends TimedWorkerInternals {
  /** Checks the shape of a result from the worker; the content is not audited. */
  readonly isResult: (value: unknown) => value is Result;
  /** The result for a doc the worker did not finish. */
  readonly skip: (
    syntax: MarkdownSyntax,
    reason: "time-limit" | "preparation-error",
  ) => Result;
  /** Messages of the errors the runner rejects with (never hold doc text). */
  readonly closedMessage: string;
  readonly startUpMessage: string;
}

export interface TimedWorker<Result> {
  run(text: string, syntax: MarkdownSyntax): Promise<Result>;
  close(): Promise<void>;
}

interface Job<Result> {
  readonly text: string;
  readonly syntax: MarkdownSyntax;
  readonly resolve: (result: Result) => void;
  readonly reject: (error: Error) => void;
}

interface InFlight<Result> {
  readonly id: number;
  readonly job: Job<Result>;
  readonly timer: NodeJS.Timeout;
}

/**
 * Runs one doc at a time on a worker thread, with a time limit per doc. A doc
 * over the limit or a crashed worker gives `config.skip(...)` and the worker
 * is restarted for the next doc. Rejects only if the worker can't start or
 * the runner is closed.
 */
export function createTimedWorker<Result>(
  config: TimedWorkerConfig<Result>,
): TimedWorker<Result> {
  const queue: Job<Result>[] = [];
  let worker: Worker | undefined;
  let ready = false;
  let startUpTimer: NodeJS.Timeout | undefined;
  let current: InFlight<Result> | undefined;
  let nextId = 1;
  let closed = false;

  function closedError(): Error {
    return new Error(config.closedMessage);
  }

  /** Forgets the worker (and stops it, if it is still running). */
  function dropWorker(): void {
    const old = worker;
    worker = undefined;
    ready = false;
    clearTimeout(startUpTimer);
    startUpTimer = undefined;
    if (old !== undefined) {
      old.terminate().catch(() => undefined);
    }
  }

  function failStartUp(): void {
    dropWorker();
    const waiting = queue.splice(0);
    for (const job of waiting) {
      job.reject(new Error(config.startUpMessage));
    }
  }

  function finish(result: Result): void {
    if (current === undefined) {
      return;
    }
    const done = current;
    current = undefined;
    clearTimeout(done.timer);
    done.job.resolve(result);
    pump();
  }

  function onMessage(from: Worker, message: unknown): void {
    if (from !== worker || !isReply(message, config.isResult)) {
      return;
    }
    if (message.type === "ready") {
      if (!ready) {
        ready = true;
        clearTimeout(startUpTimer);
        startUpTimer = undefined;
        pump();
      }
      return;
    }
    if (current?.id === message.id) {
      finish(message.result);
    }
  }

  function onStopped(from: Worker): void {
    if (from !== worker || closed) {
      return;
    }
    if (!ready) {
      failStartUp();
    } else {
      dropWorker();
      if (current !== undefined) {
        finish(config.skip(current.job.syntax, "preparation-error"));
      }
    }
  }

  function onTimeUp(id: number): void {
    if (current?.id !== id) {
      return;
    }
    const syntax = current.job.syntax;
    dropWorker();
    finish(config.skip(syntax, "time-limit"));
  }

  function start(): void {
    let started: Worker;
    try {
      started = config.startWorker();
    } catch {
      failStartUp();
      return;
    }
    worker = started;
    started.unref();
    started.on("message", (message: unknown) => {
      onMessage(started, message);
    });
    started.on("error", () => {
      onStopped(started);
    });
    started.on("exit", () => {
      onStopped(started);
    });
    startUpTimer = setTimeout(() => {
      if (worker === started && !ready) {
        failStartUp();
      }
    }, config.startUpLimitMs);
  }

  function pump(): void {
    if (closed || current !== undefined || queue.length === 0) {
      return;
    }
    if (worker === undefined) {
      start();
      return;
    }
    if (!ready) {
      return;
    }
    const job = queue.shift();
    if (job === undefined) {
      return;
    }
    const id = nextId++;
    current = {
      id,
      job,
      timer: setTimeout(() => {
        onTimeUp(id);
      }, config.timeLimitMs),
    };
    const request: PrepareRequest = { id, text: job.text, syntax: job.syntax };
    worker.postMessage(request);
  }

  function run(text: string, syntax: MarkdownSyntax): Promise<Result> {
    if (closed) {
      return Promise.reject(closedError());
    }
    return new Promise<Result>((resolve, reject) => {
      queue.push({ text, syntax, resolve, reject });
      pump();
    });
  }

  async function close(): Promise<void> {
    if (closed) {
      return;
    }
    closed = true;
    const stopping = worker;
    const inFlight = current;
    current = undefined;
    if (inFlight !== undefined) {
      clearTimeout(inFlight.timer);
      inFlight.job.reject(closedError());
    }
    for (const job of queue.splice(0)) {
      job.reject(closedError());
    }
    worker = undefined;
    ready = false;
    clearTimeout(startUpTimer);
    startUpTimer = undefined;
    if (stopping !== undefined) {
      await stopping.terminate();
    }
  }

  return { run, close };
}
