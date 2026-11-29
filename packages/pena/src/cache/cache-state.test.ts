import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  EMPTY_CACHE_STATE,
  MAX_RECENT_COMMITS,
  readCacheState,
  recordCommit,
  writeCacheState,
  type CacheState,
} from "./cache-state.js";
import { CacheError } from "./cache-error.js";
import { createCacheKey } from "./cache-key.js";
import { openCache, type OpenCache } from "./open-cache.js";

const folders: string[] = [];
const key = createCacheKey([]);
const A = "aa".repeat(20);
const B = "bb".repeat(20);
const C = "cc".repeat(20);
const D = "dd".repeat(20);
const A256 = "aa".repeat(32);

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

async function newCache(): Promise<{ cache: OpenCache; dir: string }> {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "tulis-cs-")));
  folders.push(dir);
  return { cache: await openCache({ gitCommonDir: dir }, key), dir };
}

function stateFile(dir: string): string {
  return join(dir, "tulis", "cache", "state.json");
}

function problemOf(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error instanceof CacheError ? error.problem : error;
  }
  return "no error";
}

describe("readCacheState", () => {
  it("reads a missing file as empty", async () => {
    const { cache } = await newCache();
    expect(await readCacheState(cache)).toEqual(EMPTY_CACHE_STATE);
    expect(EMPTY_CACHE_STATE).toEqual({ recent: [], prunedAt: undefined });
  });

  const invalid: readonly (readonly [string, string])[] = [
    ["an extra key", JSON.stringify({ recent: [A], prunedAt: 5, x: 1 })],
    ["a missing key", `{"recent":[]}`],
    ["a missing recent", `{"prunedAt":null}`],
    ["duplicate commits", JSON.stringify({ recent: [A, A], prunedAt: null })],
    [
      "mixed ID lengths",
      JSON.stringify({ recent: [A, "bb".repeat(32)], prunedAt: null }),
    ],
    ["4 commits", JSON.stringify({ recent: [A, B, C, D], prunedAt: null })],
    ["a bad commit ID", JSON.stringify({ recent: ["nope"], prunedAt: null })],
    ["a non-string commit", `{"recent":[1],"prunedAt":null}`],
    ["recent not an array", `{"recent":"x","prunedAt":null}`],
    ["a negative prunedAt", `{"recent":[],"prunedAt":-1}`],
    ["a fractional prunedAt", `{"recent":[],"prunedAt":1.5}`],
    ["a string prunedAt", `{"recent":[],"prunedAt":"5"}`],
    ["an unsafe integer prunedAt", `{"recent":[],"prunedAt":9007199254740993}`],
    ["an array", "[]"],
    ["null", "null"],
    ["a number", "5"],
    ["not JSON", "{nope"],
    [
      "a file over 4 KiB",
      `{"recent":["${A}"],"prunedAt":5}${" ".repeat(5000)}`,
    ],
  ];

  it.each(invalid)("reads %s as empty", async (_n, content) => {
    const { cache, dir } = await newCache();
    writeFileSync(stateFile(dir), content);
    expect(await readCacheState(cache)).toEqual(EMPTY_CACHE_STATE);
  });

  it("reads a file that is not UTF-8 as empty", async () => {
    const { cache, dir } = await newCache();
    writeFileSync(stateFile(dir), Uint8Array.from([0x7b, 0xff, 0x7d]));
    expect(await readCacheState(cache)).toEqual(EMPTY_CACHE_STATE);
  });

  it("control: a valid file written by hand reads back", async () => {
    const { cache, dir } = await newCache();
    writeFileSync(
      stateFile(dir),
      JSON.stringify({ recent: [A, B, C], prunedAt: 5 }),
    );
    expect(await readCacheState(cache)).toEqual({
      recent: [A, B, C],
      prunedAt: 5,
    });
  });
});

describe("writeCacheState", () => {
  it("round trips with prunedAt", async () => {
    const { cache } = await newCache();
    const state: CacheState = {
      recent: [A, B, C],
      prunedAt: 1_700_000_000_000,
    };
    await writeCacheState(cache, state);
    expect(await readCacheState(cache)).toEqual(state);
  });

  it("round trips without prunedAt, and with prunedAt 0", async () => {
    const { cache, dir } = await newCache();
    await writeCacheState(cache, { recent: [A256], prunedAt: undefined });
    expect(readFileSync(stateFile(dir), "utf8")).toBe(
      `{"recent":["${A256}"],"prunedAt":null}`,
    );
    expect(await readCacheState(cache)).toEqual({
      recent: [A256],
      prunedAt: undefined,
    });
    await writeCacheState(cache, { recent: [], prunedAt: 0 });
    expect(await readCacheState(cache)).toEqual({ recent: [], prunedAt: 0 });
  });

  it("replaces an earlier file and leaves no temp files", async () => {
    const { cache, dir } = await newCache();
    await writeCacheState(cache, { recent: [A], prunedAt: 1 });
    await writeCacheState(cache, { recent: [B], prunedAt: 2 });
    expect(await readCacheState(cache)).toEqual({ recent: [B], prunedAt: 2 });
    expect(readdirSync(join(dir, "tulis", "cache")).sort()).toEqual([
      "key.json",
      "state.json",
    ]);
  });

  const refused: readonly (readonly [string, CacheState])[] = [
    ["4 commits", { recent: [A, B, C, D], prunedAt: undefined }],
    ["duplicates", { recent: [A, A], prunedAt: undefined }],
    ["a bad ID", { recent: ["nope"], prunedAt: undefined }],
    ["mixed lengths", { recent: [A, "bb".repeat(32)], prunedAt: undefined }],
    ["a negative prunedAt", { recent: [], prunedAt: -1 }],
    ["a fractional prunedAt", { recent: [], prunedAt: 0.5 }],
    ["a NaN prunedAt", { recent: [], prunedAt: Number.NaN }],
    ["an infinite prunedAt", { recent: [], prunedAt: Infinity }],
  ];

  it.each(refused)("refuses %s and writes nothing", async (_n, state) => {
    const { cache, dir } = await newCache();
    await expect(writeCacheState(cache, state)).rejects.toThrow(Error);
    expect(existsSync(stateFile(dir))).toBe(false);
  });
});

describe("recordCommit", () => {
  const empty = EMPTY_CACHE_STATE;

  it("puts a new commit first", () => {
    const state = recordCommit(recordCommit(empty, A), B);
    expect(state.recent).toEqual([B, A]);
  });

  it("moves a re-recorded commit to the front without a duplicate", () => {
    const state = recordCommit({ recent: [A, B, C], prunedAt: 7 }, C);
    expect(state.recent).toEqual([C, A, B]);
    expect(recordCommit(state, C).recent).toEqual([C, A, B]);
  });

  it("drops the oldest when a fourth commit arrives", () => {
    expect(MAX_RECENT_COMMITS).toBe(3);
    const state = recordCommit({ recent: [A, B, C], prunedAt: undefined }, D);
    expect(state.recent).toEqual([D, A, B]);
  });

  it("keeps prunedAt and does not change its input", () => {
    const before: CacheState = { recent: [A], prunedAt: 42 };
    const after = recordCommit(before, B);
    expect(after.prunedAt).toBe(42);
    expect(before).toEqual({ recent: [A], prunedAt: 42 });
  });

  it("refuses a bad commit with bad-id", () => {
    for (const bad of ["", "nope", "AA".repeat(20), "--x"]) {
      expect(problemOf(() => recordCommit(empty, bad))).toBe("bad-id");
    }
  });
});
