import { openBlobReader, type BlobReader } from "../git/blob-reader.js";
import type { GitRunner } from "../git/git-runner.js";
import { MAX_EXAMPLE_LINE_LENGTH, type ExampleRef } from "./discovery-types.js";

/** The key readExampleLines uses for a ref: `${blobId}:${line}:${column}`. */
export function exampleKey(ref: ExampleRef): string {
  return `${ref.blobId}:${String(ref.line)}:${String(ref.column)}`;
}

const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/gu;
const WHITESPACE_RUN = /\s+/gu;
const ELLIPSIS = String.fromCodePoint(0x2026);
const BOM = String.fromCodePoint(0xfeff);

/** Characters before the spelling that the window keeps. */
const LEAD_UNITS = 100;
/** A window shorter than this (in UTF-16 code units) also takes the next line. */
const SHORT_WINDOW_UNITS = 200;

/** Controls, bidi controls and zero-width characters become spaces; whitespace runs shrink to one space. */
function cleanText(text: string): string {
  return text
    .replace(CONTROL_OR_FORMAT, " ")
    .replace(WHITESPACE_RUN, " ")
    .trim();
}

/** At most MAX_EXAMPLE_LINE_LENGTH code points: a longer text keeps the first 299 and an ellipsis. */
function cutText(text: string): string {
  let count = 0;
  let offset = 0;
  let cutAt = 0;
  for (const char of text) {
    if (count === MAX_EXAMPLE_LINE_LENGTH - 1) cutAt = offset;
    count += 1;
    if (count > MAX_EXAMPLE_LINE_LENGTH) {
      return text.slice(0, cutAt) + ELLIPSIS;
    }
    offset += char.length;
  }
  return text;
}

function isLowSurrogate(unit: number): boolean {
  return unit >= 0xdc00 && unit <= 0xdfff;
}

/** The cleaned example for a ref, or undefined when there is none. */
function exampleFor(
  lines: readonly string[],
  ref: ExampleRef,
): string | undefined {
  const raw = ref.line < 1 ? undefined : lines[ref.line - 1];
  if (raw === undefined) return undefined;
  if (!Number.isInteger(ref.column) || ref.column < 1) return undefined;
  if (ref.column > raw.length) return undefined;
  let start = 0;
  let moved = false;
  if (ref.column - 1 > LEAD_UNITS) {
    start = ref.column - 1 - LEAD_UNITS;
    if (isLowSurrogate(raw.charCodeAt(start))) start += 1;
    moved = true;
  }
  let window = raw.slice(start);
  const next = lines[ref.line];
  if (next !== undefined && raw.length - start < SHORT_WINDOW_UNITS) {
    window += " " + next;
  }
  const cleaned = cleanText(window);
  if (cleaned === "") return undefined;
  return cutText(moved ? ELLIPSIS + cleaned : cleaned);
}

/** Like readExampleLines, with the reader supplied (the caller closes it). */
export async function readExampleLinesWith(
  reader: BlobReader,
  refs: readonly ExampleRef[],
): Promise<ReadonlyMap<string, string>> {
  const byBlob = new Map<string, ExampleRef[]>();
  for (const ref of refs) {
    const list = byBlob.get(ref.blobId);
    if (list === undefined) byBlob.set(ref.blobId, [ref]);
    else list.push(ref);
  }
  const result = new Map<string, string>();
  for (const [blobId, wanted] of byBlob) {
    const blob = await reader.read(blobId);
    if (blob.kind !== "content") continue;
    let text = blob.content.toString("utf8");
    if (text.startsWith(BOM)) text = text.slice(1);
    const lines = text.split(/\r?\n/u);
    for (const ref of wanted) {
      const example = exampleFor(lines, ref);
      if (example !== undefined) result.set(exampleKey(ref), example);
    }
  }
  return result;
}

/** Reads the line each ref points at, cleaned, keyed by exampleKey. */
export async function readExampleLines(
  runner: GitRunner,
  refs: readonly ExampleRef[],
  maxFileSize: number,
): Promise<ReadonlyMap<string, string>> {
  const reader = openBlobReader(runner, { maxBlobBytes: maxFileSize });
  let result: ReadonlyMap<string, string>;
  try {
    result = await readExampleLinesWith(reader, refs);
  } catch (error) {
    // The real error wins over any failure to close.
    await Promise.allSettled([reader.close()]);
    throw error;
  }
  await reader.close();
  return result;
}
