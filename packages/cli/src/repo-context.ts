import { statSync } from "node:fs";
import { resolve } from "node:path";
import {
  GitCommandError,
  createGitRunner,
  findGit,
  loadConfig,
  loadSeedGroups,
  loadVariants,
  resolveVariantGroups,
  type GitRunner,
  type TulisConfig,
  type VariantGroup,
} from "@tulis/pena";
import type { CliIo } from "./cli-io.js";
import { MissingFolderError, NotGitRepoError } from "./error-message.js";
import { unmatchedDisabledMessage } from "./messages.js";

/** git's exit code for "not a git repository". */
const NOT_A_REPO_EXIT_CODE = 128;

export interface RepoContext {
  /** The working tree root. */
  readonly root: string;
  /** Runs git in the working tree root. */
  readonly runner: GitRunner;
  readonly config: TulisConfig;
  readonly groups: readonly VariantGroup[];
  /** Config and variants warnings, in the order to print them. */
  readonly notes: readonly string[];
}

function checkFolder(cwd: string): string {
  if (cwd === "") {
    throw new MissingFolderError();
  }
  const folder = resolve(cwd);
  try {
    if (statSync(folder).isDirectory()) {
      return folder;
    }
  } catch {
    // Falls through to the error below.
  }
  throw new MissingFolderError();
}

function firstLine(text: string): string | undefined {
  const line = text.split(/\r?\n/, 1)[0] ?? "";
  return line === "" ? undefined : line;
}

/** Drops the one line break git ends its answer with; a path may end in spaces. */
function stripLineBreak(text: string): string {
  if (text.endsWith("\r\n")) {
    return text.slice(0, -2);
  }
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}

async function findRoot(runner: GitRunner): Promise<string> {
  let output: string;
  try {
    output = await runner.run("rev-parse", ["--show-toplevel"]);
  } catch (error) {
    if (
      error instanceof GitCommandError &&
      error.exitCode === NOT_A_REPO_EXIT_CODE
    ) {
      throw new NotGitRepoError(firstLine(error.stderr));
    }
    throw error;
  }
  return resolve(stripLineBreak(output));
}

/** Finds git and the repo root, then loads config, variants and seeds. */
export async function openRepo(io: CliIo): Promise<RepoContext> {
  const folder = checkFolder(io.cwd);
  const git = await findGit({ env: io.env });
  const root = await findRoot(createGitRunner(git, folder, io.env));

  const loadedConfig = await loadConfig(root);
  const loadedVariants = await loadVariants(root);
  const seeds = await loadSeedGroups();
  const resolved = resolveVariantGroups(seeds, loadedVariants.variants);

  return {
    root,
    runner: createGitRunner(git, root, io.env),
    config: loadedConfig.config,
    groups: resolved.groups,
    notes: [
      ...loadedConfig.warnings,
      ...loadedVariants.warnings,
      ...resolved.unmatchedDisabled.map((id) => unmatchedDisabledMessage(id)),
    ],
  };
}
