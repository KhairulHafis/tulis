import { errorCode, SafePathError } from "../paths/safe-path.js";
import { CacheError } from "./cache-error.js";

const MAX_ATTEMPTS = 10;

/** Codes a second Tulis process can cause by working on the same cache. */
export function isRaceCode(error: unknown): boolean {
  const code = errorCode(error);
  return (
    code === "EEXIST" ||
    code === "ENOENT" ||
    code === "ENOTEMPTY" ||
    code === "EINVAL"
  );
}

/** Turns what the path checks and the file system throw into a CacheError. */
export function toCacheError(error: unknown): CacheError {
  if (error instanceof CacheError) {
    return error;
  }
  if (error instanceof SafePathError) {
    switch (error.problem) {
      case "link-refused":
      case "not-a-real-folder":
      case "not-a-file":
        return new CacheError("not-a-real-folder", { cause: error });
      case "root-unreadable":
        return new CacheError("no-git-folder", { cause: error });
      default:
        return new CacheError("unreadable", { cause: error });
    }
  }
  return new CacheError("unreadable", { cause: error });
}

/**
 * Runs `action`, and runs it again (at most 10 times, after a short random
 * wait) when it fails only because another process is working on the same
 * cache folders. Any other error, such as a refused link, is thrown at once.
 * `isDone` runs after each wait: true means another process already did the
 * work, so there is nothing left to do.
 */
export async function retryOnRace(
  action: () => Promise<void>,
  isDone?: () => Promise<boolean>,
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await action();
      return;
    } catch (error) {
      if (!isRaceCode(error) || attempt >= MAX_ATTEMPTS) {
        throw error;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 5 + Math.floor(Math.random() * 25));
      });
      if (isDone !== undefined && (await isDone())) {
        return;
      }
    }
  }
}
