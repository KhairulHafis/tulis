import { buildIndex, describeCommitAge, readCommitDate } from "@tulis/pena";
import { openRepo } from "../repo-context.js";
import {
  cacheRebuiltMessage,
  indexSummaryMessage,
  prunedMessage,
} from "../messages.js";
import { createProgress } from "../progress.js";
import { writeLines, type CommandInput } from "./command-input.js";
import { warningLines } from "./index-notes.js";

/** `tulis index`: rebuilds the index and prints one summary line on stdout. */
export async function runIndexCommand(input: CommandInput): Promise<number> {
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
      refresh: "full",
      onProgress: (p) => {
        progress.report(p);
      },
    });
  } finally {
    progress.done();
  }

  const committedAt = await readCommitDate(repo.runner, index.prod.commit);
  const summary = indexSummaryMessage({
    prod: index.prod,
    prodAge: describeCommitAge(committedAt, now()),
    stats: index.stats,
    elapsedMs: performance.now() - startedAt,
  });

  writeLines(io, [
    ...warningLines(index, repo.config),
    index.cacheRebuilt ? cacheRebuiltMessage() : undefined,
    index.pruned === undefined ? undefined : prunedMessage(index.pruned),
  ]);
  io.stdout.write(`${summary}\n`);
  return 0;
}
