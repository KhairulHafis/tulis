import { Command, CommanderError, Option } from "commander";
import type { CliIo } from "./cli-io.js";
import { runCheckCommand } from "./commands/check-command.js";
import type { CheckFormat, CheckScopeOption } from "./commands/check-result.js";
import { runIndexCommand } from "./commands/index-command.js";
import type { CommandInput } from "./commands/command-input.js";
import {
  runReportCommand,
  type ReportFormat,
} from "./commands/report-command.js";
import { errorMessage } from "./error-message.js";
import { readCliVersion } from "./version.js";

const USAGE_ERROR_EXIT_CODE = 2;

/** Prints an error on stderr and returns exit code 2. Never throws. */
function fail(io: CliIo, error: unknown): number {
  try {
    io.stderr.write(`${errorMessage(error)}\n`);
  } catch {
    // Nothing more can be shown when stderr itself fails.
  }
  return USAGE_ERROR_EXIT_CODE;
}

function toFormat(value: string | undefined): ReportFormat {
  return value === "json" ? "json" : "markdown";
}

function buildProgram(
  io: CliIo,
  version: string,
  setExitCode: (code: number) => void,
): Command {
  const now = io.now ?? (() => new Date());
  const program = new Command();
  program
    .name("tulis")
    .description("Learns your docs' house style from git.")
    .version(version, "-V, --version")
    .exitOverride()
    .configureOutput({
      writeOut: (text) => {
        io.stdout.write(text);
      },
      writeErr: (text) => {
        io.stderr.write(text);
      },
    });

  const start = (): CommandInput => ({
    io,
    now,
    startedAt: performance.now(),
  });
  const guarded = async (run: () => Promise<number>): Promise<void> => {
    try {
      setExitCode(await run());
    } catch (error) {
      setExitCode(fail(io, error));
    }
  };

  program
    .command("index")
    .description("Rebuild the index of your prod branch's docs.")
    .action(async () => {
      const input = start();
      await guarded(() => runIndexCommand(input));
    });

  const report = program
    .command("report")
    .description("Print the house style report.")
    .addOption(
      new Option("--format <format>", "Report format: markdown or json.")
        .choices(["markdown", "json"])
        .default("markdown"),
    );
  report.action(async () => {
    const input = start();
    const format = toFormat(report.opts<{ format?: string }>().format);
    await guarded(() => runReportCommand(input, format));
  });

  const check = program
    .command("check")
    .description("Check one page against your house style.")
    .argument("<file>", "The Markdown page to check.")
    .addOption(
      new Option(
        "--scope <scope>",
        "Which lines to check: changed (only the lines you changed) or file (the whole page).",
      )
        .choices(["changed", "file"])
        .default("changed"),
    )
    .addOption(
      new Option("--format <format>", "Output format: text or json.")
        .choices(["text", "json"])
        .default("text"),
    );
  check.action(async (file: string) => {
    const input = start();
    const opts = check.opts<{ scope?: string; format?: string }>();
    const scope: CheckScopeOption = opts.scope === "file" ? "file" : "changed";
    const format: CheckFormat = opts.format === "json" ? "json" : "text";
    await guarded(() => runCheckCommand(input, { file, scope, format }));
  });

  return program;
}

/** Runs the tulis command. Resolves with the exit code: 0, or 2 when it could not run. */
export async function runCli(
  args: readonly string[],
  io: CliIo,
): Promise<number> {
  let exitCode = 0;
  try {
    const program = buildProgram(io, readCliVersion(), (code) => {
      exitCode = code;
    });
    if (args.length === 0) {
      program.outputHelp({ error: true });
      return USAGE_ERROR_EXIT_CODE;
    }
    await program.parseAsync(args, { from: "user" });
    return exitCode;
  } catch (error) {
    if (error instanceof CommanderError) {
      return error.exitCode === 0 ? 0 : USAGE_ERROR_EXIT_CODE;
    }
    return fail(io, error);
  }
}
