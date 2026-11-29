import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createCacheKey, type CacheKey } from "./cache-key.js";
import { openCache } from "./open-cache.js";

const folders: string[] = [];
const key: CacheKey = createCacheKey([]);

function newGitFolder(): string {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), "tulis-oc-")));
  folders.push(folder);
  return folder;
}

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

function keyPath(dir: string): string {
  return join(dir, "tulis", "cache", "key.json");
}

function plant(dir: string): string {
  const file = join(dir, "tulis", "cache", "planted.bin");
  writeFileSync(file, "PLANTED");
  return file;
}

function stats(dir: string): string {
  const file = join(dir, "tulis", "stats.json");
  mkdirSync(join(dir, "tulis"), { recursive: true });
  writeFileSync(file, "STATS");
  return file;
}

describe("openCache", () => {
  it("creates key.json on the first open", async () => {
    const dir = newGitFolder();
    const result = await openCache({ gitCommonDir: dir }, key);
    expect(result.rebuilt).toBe(true);
    expect(result.key).toBe(key);
    expect(JSON.parse(readFileSync(keyPath(dir), "utf8"))).toEqual(key);
  });

  it("keeps the cache when the key is the same", async () => {
    const dir = newGitFolder();
    await openCache({ gitCommonDir: dir }, key);
    const planted = plant(dir);
    const result = await openCache({ gitCommonDir: dir }, { ...key });
    expect(result.rebuilt).toBe(false);
    expect(existsSync(planted)).toBe(true);
  });

  const changes: readonly (readonly [string, Partial<CacheKey>])[] = [
    ["formatVersion", { formatVersion: key.formatVersion + 1 }],
    ["analysisVersion", { analysisVersion: key.analysisVersion + 1 }],
    ["variantsHash", { variantsHash: "f".repeat(64) }],
  ];

  it.each(changes)("wipes the cache when %s changes", async (_n, change) => {
    const dir = newGitFolder();
    await openCache({ gitCommonDir: dir }, key);
    const planted = plant(dir);
    const next = { ...key, ...change };
    const result = await openCache({ gitCommonDir: dir }, next);
    expect(result.rebuilt).toBe(true);
    expect(existsSync(planted)).toBe(false);
    expect(JSON.parse(readFileSync(keyPath(dir), "utf8"))).toEqual(next);
  });

  const broken: readonly (readonly [string, () => string])[] = [
    ["invalid JSON", () => "{not json"],
    ["an array", () => "[]"],
    ["an extra key", () => JSON.stringify({ ...key, extra: 1 })],
    ["a missing key", () => JSON.stringify({ formatVersion: 1 })],
    ["a wrong type", () => JSON.stringify({ ...key, formatVersion: "1" })],
    ["padding over 4 KiB", () => `${JSON.stringify(key)}${" ".repeat(5120)}`],
  ];

  it.each(broken)("rebuilds when key.json has %s", async (_n, make) => {
    const dir = newGitFolder();
    await openCache({ gitCommonDir: dir }, key);
    const planted = plant(dir);
    writeFileSync(keyPath(dir), make());
    const result = await openCache({ gitCommonDir: dir }, key);
    expect(result.rebuilt).toBe(true);
    expect(existsSync(planted)).toBe(false);
    expect(JSON.parse(readFileSync(keyPath(dir), "utf8"))).toEqual(key);
  });

  it("rebuilds when key.json is not valid UTF-8", async () => {
    const dir = newGitFolder();
    await openCache({ gitCommonDir: dir }, key);
    writeFileSync(keyPath(dir), Uint8Array.from([0xff, 0xfe, 0x7b]));
    expect((await openCache({ gitCommonDir: dir }, key)).rebuilt).toBe(true);
  });

  it("rebuilds when a folder is in the place of key.json", async () => {
    const dir = newGitFolder();
    await openCache({ gitCommonDir: dir }, key);
    const planted = plant(dir);
    rmSync(keyPath(dir));
    mkdirSync(keyPath(dir));
    const result = await openCache({ gitCommonDir: dir }, key);
    expect(result.rebuilt).toBe(true);
    expect(existsSync(planted)).toBe(false);
    expect(JSON.parse(readFileSync(keyPath(dir), "utf8"))).toEqual(key);
  });

  it("keeps tulis/stats.json through every rebuild", async () => {
    const dir = newGitFolder();
    const statsFile = stats(dir);
    await openCache({ gitCommonDir: dir }, key);
    for (const [, change] of changes) {
      await openCache({ gitCommonDir: dir }, { ...key, ...change });
      await openCache({ gitCommonDir: dir }, key);
    }
    writeFileSync(keyPath(dir), "{not json");
    await openCache({ gitCommonDir: dir }, key);
    expect(readFileSync(statsFile, "utf8")).toBe("STATS");
  });

  it("survives two opens at once", async () => {
    const dir = newGitFolder();
    const results = await Promise.all(
      Array.from({ length: 6 }, () => openCache({ gitCommonDir: dir }, key)),
    );
    expect(results).toHaveLength(6);
    expect(JSON.parse(readFileSync(keyPath(dir), "utf8"))).toEqual(key);
  });
});
