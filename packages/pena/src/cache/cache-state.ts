import { isObjectId } from "../git/ref-name.js";
import { readCacheJson, writeCacheText } from "./cache-file.js";
import { CacheError } from "./cache-error.js";
import { CACHE_PATH } from "./cache-location.js";
import type { OpenCache } from "./open-cache.js";

/** How many recently indexed prod commits the state remembers. */
export const MAX_RECENT_COMMITS = 3;

/** The largest state file, 4 KiB. */
const MAX_STATE_BYTES = 4 * 1024;

const STATE_PATH: readonly string[] = [...CACHE_PATH, "state.json"];

export interface CacheState {
  /** Prod commits indexed, newest first, at most MAX_RECENT_COMMITS, no duplicates. */
  readonly recent: readonly string[];
  /** When pruning last ran, ms since the epoch; undefined when never. */
  readonly prunedAt: number | undefined;
}

export const EMPTY_CACHE_STATE: CacheState = {
  recent: [],
  prunedAt: undefined,
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidRecent(recent: unknown): recent is readonly string[] {
  if (!Array.isArray(recent) || recent.length > MAX_RECENT_COMMITS) {
    return false;
  }
  const seen = new Set<string>();
  let length: number | undefined;
  for (const item of recent as readonly unknown[]) {
    if (typeof item !== "string" || !isObjectId(item) || seen.has(item)) {
      return false;
    }
    if (length !== undefined && item.length !== length) {
      return false;
    }
    length = item.length;
    seen.add(item);
  }
  return true;
}

/** The state a parsed state.json stands for, or undefined when it is invalid. */
function toState(value: unknown): CacheState | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  const names = Object.keys(value).sort();
  if (names.length !== 2 || names[0] !== "prunedAt" || names[1] !== "recent") {
    return undefined;
  }
  const { recent, prunedAt } = value;
  if (!isValidRecent(recent)) {
    return undefined;
  }
  if (prunedAt === null) {
    return { recent: [...recent], prunedAt: undefined };
  }
  if (
    typeof prunedAt !== "number" ||
    !Number.isSafeInteger(prunedAt) ||
    prunedAt < 0
  ) {
    return undefined;
  }
  return { recent: [...recent], prunedAt };
}

/**
 * Missing or damaged reads as EMPTY_CACHE_STATE. A link on the way throws
 * CacheError, as other cache reads do.
 */
export async function readCacheState(cache: OpenCache): Promise<CacheState> {
  const read = await readCacheJson(cache, STATE_PATH, MAX_STATE_BYTES);
  if (read.kind !== "found") {
    return EMPTY_CACHE_STATE;
  }
  return toState(read.value) ?? EMPTY_CACHE_STATE;
}

/** Saves the state. Throws Error for a state that would not read back as valid. */
export async function writeCacheState(
  cache: OpenCache,
  state: CacheState,
): Promise<void> {
  const data = { recent: state.recent, prunedAt: state.prunedAt ?? null };
  if (toState(data) === undefined) {
    throw new Error("The cache state is not valid.");
  }
  const text = JSON.stringify(data);
  await writeCacheText(cache, STATE_PATH, text, MAX_STATE_BYTES);
}

/** Pure: commit moves to the front, the list is cut to MAX_RECENT_COMMITS. */
export function recordCommit(state: CacheState, commit: string): CacheState {
  if (!isObjectId(commit)) {
    throw new CacheError("bad-id");
  }
  const recent = [
    commit,
    ...state.recent.filter((earlier) => earlier !== commit),
  ].slice(0, MAX_RECENT_COMMITS);
  return { recent, prunedAt: state.prunedAt };
}
