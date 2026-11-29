import { readdir } from "node:fs/promises";
import {
  createFolders,
  planWrite,
  readRegularFileCapped,
  writeFileAtomic,
} from "../paths/safe-file.js";
import {
  isSafeName,
  resolveForRead,
  resolveRealRoot,
  SafePathError,
  type SafePathProblem,
} from "../paths/safe-path.js";

/** The folder inside a repo where Tulis keeps its team files. */
export const TULIS_FOLDER = ".tulis";

/** A file or folder path inside `.tulis/`, one name per element. */
export type TeamPath = readonly string[];

/** Reading, listing or writing failed. `reason` is safe to show. */
export class TeamFileError extends Error {
  readonly reason: string;

  constructor(reason: string, options?: { readonly cause?: unknown }) {
    super(reason, options);
    this.name = "TeamFileError";
    this.reason = reason;
  }
}

export type TeamFileRead =
  | { readonly kind: "missing" }
  | { readonly kind: "text"; readonly text: string };

const NOT_ALLOWED = "The file name is not allowed.";
const NOT_A_REAL_FOLDER =
  "A folder in the way is not a real folder, so nothing was written.";

function sizeText(maxBytes: number): string {
  return maxBytes % 1024 === 0
    ? `${String(maxBytes / 1024)} KB`
    : `${String(maxBytes)} bytes`;
}

/** The message each path problem shows. `fallback` covers the rest. */
function messageFor(
  problem: SafePathProblem,
  messages: Partial<Record<SafePathProblem, string>>,
  fallback: string,
): string {
  return messages[problem] ?? fallback;
}

function toTeamError(
  error: unknown,
  messages: Partial<Record<SafePathProblem, string>>,
  fallback: string,
): TeamFileError {
  if (error instanceof TeamFileError) {
    return error;
  }
  if (error instanceof SafePathError) {
    return new TeamFileError(messageFor(error.problem, messages, fallback), {
      cause: error,
    });
  }
  return new TeamFileError(fallback, { cause: error });
}

function checkNames(path: TeamPath): void {
  for (const name of path) {
    if (!isSafeName(name)) {
      throw new TeamFileError(NOT_ALLOWED);
    }
  }
}

async function resolveRoot(repoRoot: string): Promise<string> {
  try {
    return await resolveRealRoot(repoRoot);
  } catch (error) {
    throw new TeamFileError("The repository folder could not be opened.", {
      cause: error,
    });
  }
}

async function readResolved(
  root: string,
  path: TeamPath,
  maxBytes: number,
): Promise<TeamFileRead> {
  const messages: Partial<Record<SafePathProblem, string>> = {
    "bad-name": NOT_ALLOWED,
    "outside-root":
      "The file points outside the repository, so it was not read.",
    "not-a-file": "The file is not a regular file.",
    "too-large": `The file is larger than ${sizeText(maxBytes)}.`,
  };
  const fallback = "The file could not be read.";

  let bytes: Buffer;
  try {
    const realFile = await resolveForRead(root, [TULIS_FOLDER, ...path], {
      allowLinks: true,
    });
    if (realFile === undefined) {
      return { kind: "missing" };
    }
    bytes = await readRegularFileCapped(realFile, maxBytes);
  } catch (error) {
    throw toTeamError(error, messages, fallback);
  }

  try {
    const text = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    return { kind: "text", text };
  } catch (error) {
    throw new TeamFileError("The file is not valid UTF-8 text.", {
      cause: error,
    });
  }
}

/** Reads `.tulis/<path>` as UTF-8 text, at most maxBytes. */
export async function readTeamFile(
  repoRoot: string,
  path: TeamPath,
  maxBytes: number,
): Promise<TeamFileRead> {
  checkNames(path);
  const root = await resolveRoot(repoRoot);
  return readResolved(root, path, maxBytes);
}

/**
 * Names of the regular files directly inside `.tulis/<folder>` whose name ends
 * with `extension`, sorted by code unit order. A missing folder gives [].
 */
export async function listTeamFiles(
  repoRoot: string,
  folder: TeamPath,
  options: { readonly extension: string; readonly maxFiles: number },
): Promise<readonly string[]> {
  checkNames(folder);
  const root = await resolveRoot(repoRoot);

  let realFolder: string | undefined;
  try {
    realFolder = await resolveForRead(root, [TULIS_FOLDER, ...folder], {
      allowLinks: true,
    });
  } catch (error) {
    throw toTeamError(
      error,
      {
        "bad-name": NOT_ALLOWED,
        "outside-root":
          "The folder points outside the repository, so it was not read.",
      },
      "The folder could not be read.",
    );
  }
  if (realFolder === undefined) {
    return [];
  }

  let entries;
  try {
    entries = await readdir(realFolder, { withFileTypes: true });
  } catch (error) {
    throw new TeamFileError("The folder could not be read.", { cause: error });
  }

  const names = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => name.endsWith(options.extension) && isSafeName(name));
  if (names.length > options.maxFiles) {
    throw new TeamFileError(
      `The folder has more than ${String(options.maxFiles)} files.`,
    );
  }
  return names.sort();
}

export interface WriteTeamFileOptions {
  readonly maxBytes: number;
  /**
   * The text the caller read earlier (`null` when the file was missing). The
   * write is refused if the file on disk no longer matches.
   */
  readonly expected: string | null;
}

async function writeUnchecked(
  root: string,
  path: TeamPath,
  text: string,
  options: WriteTeamFileOptions,
): Promise<void> {
  const plan = await planWrite(root, [TULIS_FOLDER, ...path]);

  let existing: string | null = null;
  if (plan.missingFolders.length === 0) {
    const read = await readResolved(root, path, options.maxBytes);
    existing = read.kind === "text" ? read.text : null;
  }

  if (existing !== options.expected) {
    throw new TeamFileError(
      "The file changed while Tulis was editing it. Please try again.",
    );
  }

  const folder = await createFolders(plan);
  const mode = plan.target.kind === "file" ? plan.target.mode : 0o644;
  await writeFileAtomic(folder, plan.fileName, text, mode);
}

/** Atomically writes `.tulis/<path>`, creating folders when needed. */
export async function writeTeamFile(
  repoRoot: string,
  path: TeamPath,
  text: string,
  options: WriteTeamFileOptions,
): Promise<void> {
  checkNames(path);
  if (path.length === 0) {
    throw new TeamFileError(NOT_ALLOWED);
  }
  if (Buffer.byteLength(text) > options.maxBytes) {
    throw new TeamFileError(
      `The text is larger than ${sizeText(options.maxBytes)}, so it was not written.`,
    );
  }
  const root = await resolveRoot(repoRoot);
  try {
    await writeUnchecked(root, path, text, options);
  } catch (error) {
    throw toTeamError(
      error,
      {
        "bad-name": NOT_ALLOWED,
        "not-a-real-folder": NOT_A_REAL_FOLDER,
        "not-a-file": "The file is not a regular file.",
      },
      "The file could not be written.",
    );
  }
}
