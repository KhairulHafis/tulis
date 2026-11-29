import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createCacheKey } from "./cache-key.js";
import {
  MAX_MANIFEST_BYTES,
  MAX_MANIFEST_FILES,
  readManifest,
  writeManifest,
} from "./manifests.js";
import { openCache, type OpenCache } from "./open-cache.js";

const folders: string[] = [];
const COMMIT = "12".repeat(20);
const BLOB = "ab".repeat(20);
const key = createCacheKey([]);

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

async function newCache(): Promise<{ cache: OpenCache; dir: string }> {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "tulis-mf-")));
  folders.push(dir);
  return { cache: await openCache({ gitCommonDir: dir }, key), dir };
}

function plant(dir: string, content: string, commit = COMMIT): void {
  const folder = join(dir, "tulis", "cache", "manifests");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${commit}.json`), content);
}

function manifestText(files: unknown, commit = COMMIT): string {
  return JSON.stringify({ commit, files });
}

function blobFor(n: number): string {
  return n.toString(16).padStart(40, "0");
}

describe("manifests", () => {
  it("reads as missing before a write", async () => {
    const { cache } = await newCache();
    expect(await readManifest(cache, COMMIT)).toEqual({ kind: "missing" });
  });

  it("round trips a few thousand files, keeping every pair and the order", async () => {
    const { cache } = await newCache();
    const files = new Map<string, string>();
    for (let i = 0; i < 3000; i += 1) {
      files.set(`docs/file-${String(i).padStart(5, "0")}.md`, blobFor(i));
    }
    await writeManifest(cache, { commit: COMMIT, files });
    const read = await readManifest(cache, COMMIT);
    expect(read.kind).toBe("found");
    if (read.kind === "found") {
      expect(read.value.commit).toBe(COMMIT);
      expect([...read.value.files]).toEqual([...files]);
    }
  });

  it("sorts unsorted input by code unit order", async () => {
    const { cache } = await newCache();
    const files = new Map([
      ["b.md", BLOB],
      ["B.md", BLOB],
      ["a/z.md", BLOB],
      ["a.md", BLOB],
    ]);
    await writeManifest(cache, { commit: COMMIT, files });
    const read = await readManifest(cache, COMMIT);
    expect(read.kind === "found" && [...read.value.files.keys()]).toEqual([
      "B.md",
      "a.md",
      "a/z.md",
      "b.md",
    ]);
  });

  it("round trips a SHA-256 manifest", async () => {
    const { cache } = await newCache();
    const commit = "34".repeat(32);
    const files = new Map([["a.md", "56".repeat(32)]]);
    await writeManifest(cache, { commit, files });
    const read = await readManifest(cache, commit);
    expect(read.kind === "found" && [...read.value.files]).toEqual([...files]);
  });

  const good = [["a.md", BLOB]];
  const bad: readonly (readonly [string, string])[] = [
    ["a wrong commit", manifestText(good, "99".repeat(20))],
    [
      "unsorted files",
      manifestText([
        ["b.md", BLOB],
        ["a.md", BLOB],
      ]),
    ],
    [
      "a duplicate path",
      manifestText([
        ["a.md", BLOB],
        ["a.md", BLOB],
      ]),
    ],
    ["a .. path", manifestText([["a/../b.md", BLOB]])],
    ["a .git path", manifestText([[".git/config", BLOB]])],
    ["a leading slash", manifestText([["/a.md", BLOB]])],
    ["a backslash", manifestText([["a\\b.md", BLOB]])],
    ["an empty path", manifestText([["", BLOB]])],
    [
      "a blob ID of the wrong length",
      manifestText([["a.md", "ab".repeat(32)]]),
    ],
    ["an upper case blob ID", manifestText([["a.md", "AB".repeat(20)]])],
    ["a pair with three items", manifestText([["a.md", BLOB, "x"]])],
    ["a non-array files value", manifestText({})],
    ["invalid JSON", "{nope"],
  ];

  it.each(bad)("reads %s as bad", async (_n, content) => {
    const { cache, dir } = await newCache();
    plant(dir, content);
    expect((await readManifest(cache, COMMIT)).kind).toBe("bad");
  });

  it("reads 200,001 valid, sorted files as bad", async () => {
    // Every pair is valid, so only the count check can reject this file.
    const { cache, dir } = await newCache();
    const pairs: string[] = [];
    for (let n = 0; n <= MAX_MANIFEST_FILES; n += 1) {
      pairs.push(`["f${String(n).padStart(7, "0")}.md","${blobFor(n)}"]`);
    }
    plant(dir, `{"commit":"${COMMIT}","files":[${pairs.join(",")}]}`);
    expect((await readManifest(cache, COMMIT)).kind).toBe("bad");
  });

  it("reads a file over 64 MiB as bad, without reading it", async () => {
    const { cache, dir } = await newCache();
    plant(dir, "");
    truncateSync(
      join(dir, "tulis", "cache", "manifests", `${COMMIT}.json`),
      MAX_MANIFEST_BYTES + 1,
    );
    expect((await readManifest(cache, COMMIT)).kind).toBe("bad");
  });

  it("refuses bad input on write", async () => {
    const { cache, dir } = await newCache();
    await expect(
      writeManifest(cache, { commit: "nope", files: new Map() }),
    ).rejects.toMatchObject({ problem: "bad-id" });
    await expect(
      writeManifest(cache, {
        commit: COMMIT,
        files: new Map([["a.md", "ab".repeat(32)]]),
      }),
    ).rejects.toMatchObject({ problem: "bad-id" });
    for (const path of ["../x.md", ".git/x", "/x", "a\\b", ""]) {
      const error: unknown = await writeManifest(cache, {
        commit: COMMIT,
        files: new Map([[path, BLOB]]),
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain("x.md");
    }
    expect(existsSync(join(dir, "tulis", "cache", "manifests"))).toBe(false);
  });
});
