import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";

/** A path below a root, one name per element. */
export type RelativePath = readonly string[];

export type SafePathProblem =
  | "bad-name"
  | "root-unreadable"
  | "outside-root"
  | "link-refused"
  | "not-a-real-folder"
  | "not-a-file"
  | "too-large";

const MESSAGES: Readonly<Record<SafePathProblem, string>> = {
  "bad-name": "A file or folder name is not allowed.",
  "root-unreadable": "The root folder could not be opened.",
  "outside-root": "The path points outside the root folder.",
  "link-refused": "A link was found where links are not allowed.",
  "not-a-real-folder": "A folder in the way is not a real folder.",
  "not-a-file": "The path is not a regular file.",
  "too-large": "The file is too large.",
};

const MAX_NAME_LENGTH = 255;

/** A path problem. The message is a fixed sentence, never a path or a name. */
export class SafePathError extends Error {
  readonly problem: SafePathProblem;

  constructor(
    problem: SafePathProblem,
    options?: { readonly cause?: unknown },
  ) {
    super(MESSAGES[problem], options);
    this.name = "SafePathError";
    this.problem = problem;
  }
}

/** The error code of a failed file system call, if there is one. */
export function errorCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

/** ENOENT and ENOTDIR both mean "nothing there". */
export function isMissingError(error: unknown): boolean {
  const code = errorCode(error);
  return code === "ENOENT" || code === "ENOTDIR";
}

function hasControlCharacter(name: string): boolean {
  for (let i = 0; i < name.length; i += 1) {
    const code = name.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

export function isSafeName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= MAX_NAME_LENGTH &&
    name !== "." &&
    name !== ".." &&
    !name.includes("/") &&
    !name.includes("\\") &&
    !hasControlCharacter(name)
  );
}

/** Throws SafePathError("bad-name") for an empty path or any bad segment. */
export function checkRelativePath(path: RelativePath): void {
  if (path.length === 0) {
    throw new SafePathError("bad-name");
  }
  for (const name of path) {
    if (!isSafeName(name)) {
      throw new SafePathError("bad-name");
    }
  }
}

/** True only when target is strictly below root (root itself is false). */
export function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return (
    rel !== "" &&
    !isAbsolute(rel) &&
    rel !== ".." &&
    !rel.startsWith(`..${sep}`)
  );
}

/** realpath of root; SafePathError("root-unreadable") on failure. */
export async function resolveRealRoot(root: string): Promise<string> {
  try {
    return await realpath(root);
  } catch (error) {
    throw new SafePathError("root-unreadable", { cause: error });
  }
}

/**
 * The real path of root/path, or undefined when it does not exist.
 * allowLinks true: links are followed but must stay inside realRoot.
 * allowLinks false: any link on the way is refused.
 * Other file system errors are thrown as they are.
 */
export async function resolveForRead(
  realRoot: string,
  path: RelativePath,
  options: { readonly allowLinks: boolean },
): Promise<string | undefined> {
  checkRelativePath(path);

  if (options.allowLinks) {
    let real: string;
    try {
      real = await realpath(join(realRoot, ...path));
    } catch (error) {
      if (isMissingError(error)) {
        return undefined;
      }
      throw error;
    }
    if (!isInside(realRoot, real)) {
      throw new SafePathError("outside-root");
    }
    return real;
  }

  let current = realRoot;
  for (const name of path) {
    current = join(current, name);
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink()) {
        throw new SafePathError("link-refused");
      }
    } catch (error) {
      if (isMissingError(error)) {
        return undefined;
      }
      throw error;
    }
  }
  return current;
}
