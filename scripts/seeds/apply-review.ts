import { randomBytes } from "node:crypto";
import {
  chmod,
  lstat,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  ReviewFileError,
  SeedListError,
  mergeIntoSeeds,
  parseReviewFile,
  readReviewText,
} from "@tulis/pena";

export interface SeedApplyOptions {
  readonly reviewPath: string;
  readonly seedPath: string;
  readonly out: (line: string) => void;
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && Reflect.get(error, "code") === "ENOENT";
}

/** Writes through a temp file in the same folder, then renames it over the target. */
async function writeAtomically(
  path: string,
  text: string,
  mode: number,
): Promise<void> {
  const temp = join(
    dirname(path),
    `.seeds-${randomBytes(6).toString("hex")}.tmp`,
  );
  try {
    await writeFile(temp, text, { encoding: "utf8", flag: "wx" });
    await chmod(temp, mode);
    await rename(temp, path);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

function addedLine(ids: readonly string[]): string {
  if (ids.length === 0) {
    return "Nothing new to add to the seed list.";
  }
  const noun = ids.length === 1 ? "group" : "groups";
  return `Added ${String(ids.length)} ${noun} to the seed list: ${ids.join(", ")}.`;
}

/** Merges the accepted groups of a review file into the seed list. Returns the exit code: 0 done, 1 problems. */
export async function runSeedApply(options: SeedApplyOptions): Promise<number> {
  const { reviewPath, seedPath, out } = options;

  let reviewText: string | null;
  try {
    reviewText = await readReviewText(reviewPath);
  } catch (error) {
    if (error instanceof ReviewFileError) {
      out(`Could not read the review file: ${error.reason}`);
      return 1;
    }
    throw error;
  }
  if (reviewText === null) {
    out(`No review file at ${reviewPath}.`);
    return 1;
  }

  const parsed = parseReviewFile(reviewText);
  if (parsed.errors.length > 0) {
    out("The review file has problems, so the seed list was not changed:");
    for (const issue of parsed.errors) {
      out(
        issue.line === undefined
          ? `  ${issue.message}`
          : `  Line ${String(issue.line)}: ${issue.message}`,
      );
    }
    return 1;
  }

  let seedMode: number;
  let seedText: string;
  try {
    const info = await lstat(seedPath);
    if (info.isSymbolicLink()) {
      out(`The seed list at ${seedPath} is a link, so it was not changed.`);
      return 1;
    }
    if (!info.isFile()) {
      out(
        `The seed list at ${seedPath} is not a regular file, so it was not changed.`,
      );
      return 1;
    }
    seedMode = info.mode & 0o777;
    seedText = await readFile(seedPath, "utf8");
  } catch (error) {
    if (!isMissing(error)) {
      throw error;
    }
    out(`No seed list at ${seedPath}.`);
    return 1;
  }

  let merged;
  try {
    merged = mergeIntoSeeds(seedText, parsed.decisions);
  } catch (error) {
    if (error instanceof SeedListError) {
      out(error.message);
      return 1;
    }
    throw error;
  }

  if (merged.text !== seedText) {
    await writeAtomically(seedPath, merged.text, seedMode);
  }
  out(addedLine(merged.added));
  for (const skip of merged.skipped) {
    out(
      skip.reason === "same-id"
        ? `Skipped ${skip.id}: the seed list already has a group with this id.`
        : `Skipped ${skip.id}: the seed list already has a group with these words.`,
    );
  }
  return 0;
}
