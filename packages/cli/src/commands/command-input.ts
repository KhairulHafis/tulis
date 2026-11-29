import type { CliIo } from "../cli-io.js";

/** What a command needs to run. */
export interface CommandInput {
  readonly io: CliIo;
  /** The clock for "3 days ago"; tests pass a fixed date. */
  readonly now: () => Date;
  /** performance.now() when the subcommand started. */
  readonly startedAt: number;
}

/** Writes each line to stderr with a line break. */
export function writeLines(
  io: CliIo,
  lines: readonly (string | undefined)[],
): void {
  for (const line of lines) {
    if (line !== undefined) {
      io.stderr.write(`${line}\n`);
    }
  }
}
