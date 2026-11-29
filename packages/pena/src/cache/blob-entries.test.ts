import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_ENTRY_BYTES,
  readBlobEntry,
  writeBlobEntry,
} from "./blob-entries.js";
import type { CacheRead } from "./cache-file.js";
import { CacheError } from "./cache-error.js";
import { createCacheKey } from "./cache-key.js";
import { openCache, type OpenCache } from "./open-cache.js";

const folders: string[] = [];
const ID1 = "ab".repeat(20);
const ID256 = "cd".repeat(32);
const key = createCacheKey([]);

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

async function newCache(): Promise<{ cache: OpenCache; dir: string }> {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "tulis-be-")));
  folders.push(dir);
  return { cache: await openCache({ gitCommonDir: dir }, key), dir };
}

function entryFile(dir: string, id: string): string {
  return join(dir, "tulis", "cache", "blobs", id.slice(0, 2), `${id}.json`);
}

function plantEntry(
  dir: string,
  id: string,
  content: string | Uint8Array,
): void {
  mkdirSync(join(dir, "tulis", "cache", "blobs", id.slice(0, 2)), {
    recursive: true,
  });
  writeFileSync(entryFile(dir, id), content);
}

const anything = (data: unknown): unknown => data;
const accept = (data: unknown): { readonly data: unknown } => ({ data });

function kindOf<T>(read: CacheRead<T>): string {
  return read.kind;
}

describe("blob entries", () => {
  it.each([
    ["SHA-1", ID1],
    ["SHA-256", ID256],
  ])("round trips data with a %s ID", async (_n, id) => {
    const { cache } = await newCache();
    const data = { a: [1, "two", null], b: { c: true } };
    await writeBlobEntry(cache, id, data);
    expect(await readBlobEntry(cache, id, anything)).toEqual({
      kind: "found",
      value: data,
    });
  });

  it("stores falsy data such as null", async () => {
    const { cache } = await newCache();
    await writeBlobEntry(cache, ID1, null);
    const read = await readBlobEntry(cache, ID1, (d) => ({ d }));
    expect(read).toEqual({ kind: "found", value: { d: null } });
  });

  it("reads an unwritten ID as missing", async () => {
    const { cache } = await newCache();
    expect(await readBlobEntry(cache, ID1, anything)).toEqual({
      kind: "missing",
    });
  });

  it("replaces an earlier entry", async () => {
    const { cache } = await newCache();
    await writeBlobEntry(cache, ID1, { v: 1 });
    await writeBlobEntry(cache, ID1, { v: 2 });
    expect(await readBlobEntry(cache, ID1, anything)).toEqual({
      kind: "found",
      value: { v: 2 },
    });
  });

  it("writes the file at blobs/<2 hex>/<id>.json with no temp files", async () => {
    const { cache, dir } = await newCache();
    await writeBlobEntry(cache, ID1, [1]);
    expect(existsSync(entryFile(dir, ID1))).toBe(true);
    expect(readdirSync(join(dir, "tulis", "cache", "blobs", "ab"))).toEqual([
      `${ID1}.json`,
    ]);
  });

  const damaged: readonly (readonly [string, string | Uint8Array])[] = [
    ["a wrong blob field", JSON.stringify({ blob: ID256, data: 1 })],
    ["a missing data key", JSON.stringify({ blob: ID1 })],
    ["invalid JSON", "{nope"],
    ["invalid UTF-8", Uint8Array.from([0xff, 0xfe, 0x00])],
    ["a non-object", "[1,2]"],
    ["null", "null"],
  ];

  it.each(damaged)("reads %s as bad", async (_n, content) => {
    const { cache, dir } = await newCache();
    plantEntry(dir, ID1, content);
    expect(kindOf(await readBlobEntry(cache, ID1, anything))).toBe("bad");
  });

  it("reads data that parse refuses as bad", async () => {
    const { cache } = await newCache();
    await writeBlobEntry(cache, ID1, { v: 1 });
    expect(kindOf(await readBlobEntry(cache, ID1, () => undefined))).toBe(
      "bad",
    );
  });

  it("reads a folder in the file's place as bad", async () => {
    const { cache, dir } = await newCache();
    mkdirSync(entryFile(dir, ID1), { recursive: true });
    expect(kindOf(await readBlobEntry(cache, ID1, anything))).toBe("bad");
  });

  it("reads a file one byte over the limit as bad, without reading it", async () => {
    const { cache, dir } = await newCache();
    plantEntry(dir, ID1, "");
    truncateSync(entryFile(dir, ID1), MAX_ENTRY_BYTES + 1);
    const read = await readBlobEntry(cache, ID1, anything);
    expect(read.kind).toBe("bad");
  });

  it("refuses to write data over the limit and leaves no file", async () => {
    const { cache, dir } = await newCache();
    const big = "x".repeat(MAX_ENTRY_BYTES);
    await expect(writeBlobEntry(cache, ID1, big)).rejects.toMatchObject({
      problem: "too-large",
    });
    expect(existsSync(join(dir, "tulis", "cache", "blobs"))).toBe(false);
  });

  it("refuses data that cannot be serialised", async () => {
    const { cache, dir } = await newCache();
    const cycle: Record<string, unknown> = {};
    cycle["self"] = cycle;
    for (const data of [cycle, BigInt(1), undefined, () => 1]) {
      const error: unknown = await writeBlobEntry(cache, ID1, data).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(CacheError);
      expect((error as CacheError).problem).toBe("unreadable");
    }
    expect(existsSync(join(dir, "tulis", "cache", "blobs"))).toBe(false);
  });

  it("reads 100,000 nested arrays without a crash when parse accepts it", async () => {
    const { cache, dir } = await newCache();
    const depth = 100_000;
    plantEntry(
      dir,
      ID1,
      `{"blob":"${ID1}","data":${"[".repeat(depth)}${"]".repeat(depth)}}`,
    );
    expect(kindOf(await readBlobEntry(cache, ID1, accept))).toBe("found");
    expect(kindOf(await readBlobEntry(cache, ID1, () => undefined))).toBe(
      "bad",
    );
  });

  it("is gone after the cache is opened with a different key", async () => {
    const { cache, dir } = await newCache();
    await writeBlobEntry(cache, ID1, { v: 1 });
    const next = await openCache(
      { gitCommonDir: dir },
      { ...key, variantsHash: "f".repeat(64) },
    );
    expect(await readBlobEntry(next, ID1, anything)).toEqual({
      kind: "missing",
    });
  });

  it("writes 20 entries in parallel into one new folder", async () => {
    const { cache } = await newCache();
    // All IDs share the first two hex characters, so every write races to
    // create the same blobs/<2 hex> folder.
    const ids = Array.from(
      { length: 20 },
      (_, n) => `ee${n.toString(16).padStart(38, "0")}`,
    );
    await Promise.all(ids.map((id, n) => writeBlobEntry(cache, id, { n })));
    for (const [n, id] of ids.entries()) {
      expect(await readBlobEntry(cache, id, anything)).toEqual({
        kind: "found",
        value: { n },
      });
    }
  });
});
