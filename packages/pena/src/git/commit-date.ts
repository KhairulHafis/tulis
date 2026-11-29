import type { GitRunner } from "./git-runner.js";
import { checkObjectId } from "./ref-name.js";
import { toSafeText } from "./safe-text.js";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/;

/** Checks git's `%cI` output and returns the date. Throws Error (with no git output beyond toSafeText) unless it is one strict ISO 8601 date, optionally followed by one newline. */
export function parseCommitDate(output: string): string {
  const text = output.endsWith("\n") ? output.slice(0, -1) : output;
  if (!ISO_DATE.test(text)) {
    throw new Error(
      `git did not return a commit date: "${toSafeText(output)}"`,
    );
  }
  return text;
}

/** The committer date of a commit in strict ISO 8601 with the commit's own offset, as git prints %cI (for example "2026-11-26T14:03:11+01:00"). Rejects with Error (before git runs) unless `commitId` is a full object ID, with Error when git's answer is not a date, and with GitCommandError for any git failure (including a missing commit). */
export async function readCommitDate(
  runner: GitRunner,
  commitId: string,
): Promise<string> {
  checkObjectId(commitId);
  const output = await runner.run("log", [
    "--max-count=1",
    "--no-walk",
    "--format=%cI",
    commitId,
  ]);
  return parseCommitDate(output);
}
