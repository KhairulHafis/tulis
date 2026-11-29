/** The part of a stream the CLI uses: process.stdout and process.stderr fit. */
export interface CliStream {
  write(text: string): unknown;
  readonly isTTY?: boolean;
}

/** Everything the CLI takes from the outside, so tests can pass their own. */
export interface CliIo {
  /** The folder the command runs in. "" means it could not be read. */
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly stdout: CliStream;
  readonly stderr: CliStream;
  /** Default () => new Date(). */
  readonly now?: () => Date;
}
