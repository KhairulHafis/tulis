import { isObjectId } from "../git/ref-name.js";
import { isSafeTreePath } from "../git/list-tree.js";
import { readCacheJson, writeCacheText, type CacheRead } from "./cache-file.js";
import { CacheError } from "./cache-error.js";
import { CACHE_PATH } from "./cache-location.js";
import type { OpenCache } from "./open-cache.js";

export const MAX_MANIFEST_FILES = 200_000;
/** The largest manifest file, 64 MiB. */
export const MAX_MANIFEST_BYTES = 64 * 1024 * 1024;

export interface Manifest {
  readonly commit: string;
  /** Doc path (POSIX, relative to the repo root) to blob ID. */
  readonly files: ReadonlyMap<string, string>;
}

function manifestPath(commit: string): readonly string[] {
  if (!isObjectId(commit)) {
    throw new CacheError("bad-id");
  }
  return [...CACHE_PATH, "manifests", `${commit}.json`];
}

/** Saves the manifest, with the files sorted by path. Replaces an earlier one. */
export async function writeManifest(
  cache: OpenCache,
  manifest: Manifest,
): Promise<void> {
  const path = manifestPath(manifest.commit);
  if (manifest.files.size > MAX_MANIFEST_FILES) {
    throw new CacheError("too-large");
  }
  const pairs: [string, string][] = [];
  for (const [file, blobId] of manifest.files) {
    if (!isObjectId(blobId) || blobId.length !== manifest.commit.length) {
      throw new CacheError("bad-id");
    }
    if (!isSafeTreePath(file)) {
      throw new Error("The manifest holds a path that is not allowed.");
    }
    pairs.push([file, blobId]);
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const text = JSON.stringify({ commit: manifest.commit, files: pairs });
  await writeCacheText(cache, path, text, MAX_MANIFEST_BYTES);
}

function bad(reason: string): CacheRead<Manifest> {
  return { kind: "bad", reason };
}

/** Reads the manifest of one commit. Any damage reads back as "bad". */
export async function readManifest(
  cache: OpenCache,
  commit: string,
): Promise<CacheRead<Manifest>> {
  const path = manifestPath(commit);
  const read = await readCacheJson(cache, path, MAX_MANIFEST_BYTES);
  if (read.kind !== "found") {
    return read;
  }
  const { value } = read;
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    !("commit" in value) ||
    value.commit !== commit ||
    !("files" in value) ||
    !Array.isArray(value.files)
  ) {
    return bad("The manifest has the wrong shape.");
  }
  const list = value.files as readonly unknown[];
  if (list.length > MAX_MANIFEST_FILES) {
    return bad("The manifest has too many files.");
  }
  const files = new Map<string, string>();
  let previous: string | undefined;
  for (const pair of list) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      typeof pair[0] !== "string" ||
      typeof pair[1] !== "string"
    ) {
      return bad("The manifest has a file entry of the wrong shape.");
    }
    const file = pair[0];
    const blobId = pair[1];
    if (!isSafeTreePath(file)) {
      return bad("The manifest has a path that is not allowed.");
    }
    if (!isObjectId(blobId) || blobId.length !== commit.length) {
      return bad("The manifest has a bad blob ID.");
    }
    if (files.has(file)) {
      return bad("The manifest has a duplicate path.");
    }
    if (previous !== undefined && file < previous) {
      return bad("The manifest is not sorted.");
    }
    previous = file;
    files.set(file, blobId);
  }
  return { kind: "found", value: { commit, files } };
}
