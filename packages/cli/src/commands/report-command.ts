import {
  buildIndex,
  createHouseStyleReport,
  describeCommitAge,
  renderReportJson,
  renderReportMarkdown,
} from "@tulis/pena";
import {
  cacheRebuiltMessage,
  prunedMessage,
  refreshMessage,
  reportSummaryMessage,
} from "../messages.js";
import { createProgress } from "../progress.js";
import { openRepo } from "../repo-context.js";
import { readCliVersion } from "../version.js";
import { writeLines, type CommandInput } from "./command-input.js";
import { warningLines } from "./index-notes.js";

export type ReportFormat = "markdown" | "json";

/** The text with exactly one line break at the end. */
function endWithOneNewline(text: string): string {
  let end = text.length;
  while (end > 0 && text.charAt(end - 1) === "\n") {
    end--;
  }
  return `${text.slice(0, end)}\n`;
}

/** `tulis report`: prints the report on stdout and the run's news on stderr. */
export async function runReportCommand(
  input: CommandInput,
  format: ReportFormat,
): Promise<number> {
  const { io, now, startedAt } = input;
  const repo = await openRepo(io);
  writeLines(io, repo.notes);

  const progress = createProgress(io.stderr);
  let index;
  try {
    index = await buildIndex({
      runner: repo.runner,
      config: repo.config,
      groups: repo.groups,
      onProgress: (p) => {
        progress.report(p);
      },
    });
  } finally {
    progress.done();
  }

  const report = await createHouseStyleReport({
    runner: repo.runner,
    groups: repo.groups,
    index,
    config: repo.config,
  });
  const rendered =
    format === "json"
      ? renderReportJson(report, { tulisVersion: readCliVersion() })
      : renderReportMarkdown(report, { now: now() });

  io.stdout.write(endWithOneNewline(rendered));
  writeLines(io, [
    ...warningLines(index, repo.config),
    refreshMessage(index.freshness, index.stats, index.prod.branch),
    index.cacheRebuilt ? cacheRebuiltMessage() : undefined,
    index.pruned === undefined ? undefined : prunedMessage(index.pruned),
    reportSummaryMessage({
      report,
      prodAge: describeCommitAge(report.prod.committedAt, now()),
      elapsedMs: performance.now() - startedAt,
    }),
  ]);
  return 0;
}
