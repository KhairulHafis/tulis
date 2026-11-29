import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { GitRunner } from "../git/git-runner.js";
import type { RelativePath } from "../paths/safe-path.js";
import { resolveRealRoot } from "../paths/safe-path.js";
import { CacheError } from "./cache-error.js";

/** The cache folder, below the git common folder. */
export const CACHE_PATH: RelativePath = ["tulis", "cache"];

export interface CacheLocation {
  /** Real path of the git common folder; the root for every cache path check. */
  readonly gitCommonDir: string;
}

/** Strips one trailing line break; refuses empty or multi-line output. */
function parseGitFolder(output: string): string {
  let text = output;
  if (text.endsWith("\r\n")) {
    text = text.slice(0, -2);
  } else if (text.endsWith("\n")) {
    text = text.slice(0, -1);
  }
  if (
    text.length === 0 ||
    text.includes("\n") ||
    text.includes("\r") ||
    text.includes("\u0000")
  ) {
    throw new CacheError("no-git-folder");
  }
  return text;
}

/**
 * Finds the git common folder, which all worktrees of a repo share. Older git
 * has no --path-format=absolute, so the output is resolved against repoDir.
 */
export async function findCacheLocation(
  runner: GitRunner,
): Promise<CacheLocation> {
  let output: string;
  try {
    output = await runner.run("rev-parse", ["--git-common-dir"]);
  } catch (error) {
    throw new CacheError("no-git-folder", { cause: error });
  }
  const folder = resolve(runner.repoDir, parseGitFolder(output));
  try {
    const gitCommonDir = await resolveRealRoot(folder);
    if (!(await stat(gitCommonDir)).isDirectory()) {
      throw new CacheError("no-git-folder");
    }
    return { gitCommonDir };
  } catch (error) {
    if (error instanceof CacheError) {
      throw error;
    }
    throw new CacheError("no-git-folder", { cause: error });
  }
}
