import { describe, expect, it } from "vitest";
import type { BlobReader, BlobResult } from "../git/blob-reader.js";
import { MAX_EXAMPLE_LINE_LENGTH } from "./discovery-types.js";
import { exampleKey, readExampleLinesWith } from "./example-lines.js";

const ID_A = "a".repeat(40);
const ID_B = "b".repeat(40);
const ID_GONE = "c".repeat(40);
const ID_BIG = "d".repeat(40);

/** A reader over fixed blobs that counts reads. */
function fakeReader(blobs: Record<string, Buffer>): {
  reader: BlobReader;
  reads: string[];
} {
  const reads: string[] = [];
  const reader: BlobReader = {
    read: (blobId): Promise<BlobResult> => {
      reads.push(blobId);
      const content = blobs[blobId];
      if (blobId === ID_BIG) {
        return Promise.resolve({ kind: "too-large", blobId, size: 99 });
      }
      if (content === undefined) {
        return Promise.resolve({ kind: "missing", blobId });
      }
      return Promise.resolve({
        kind: "content",
        blobId,
        size: content.length,
        content,
      });
    },
    close: () => Promise.resolve(),
  };
  return { reader, reads };
}

function ref(blobId: string, line: number, column = 1) {
  return { path: "docs/x.md", blobId, line, column };
}

async function lines(
  text: string | Buffer,
  wanted: number[],
  column = 1,
): Promise<(string | undefined)[]> {
  const { reader } = fakeReader({ [ID_A]: Buffer.from(text) });
  const refs = wanted.map((line) => ref(ID_A, line, column));
  const result = await readExampleLinesWith(reader, refs);
  return refs.map((r) => result.get(exampleKey(r)));
}

describe("readExampleLines", () => {
  it("reads lines of a CRLF file", async () => {
    expect(await lines("one\r\ntwo\r\nthree\r\n", [1, 2, 3])).toEqual([
      "one two",
      "two three",
      "three",
    ]);
  });

  it("drops one leading BOM", async () => {
    const bom = String.fromCodePoint(0xfeff);
    expect(await lines(`${bom}first\nsecond\n`, [1, 2])).toEqual([
      "first second",
      "second",
    ]);
  });

  it("turns control, bidi and zero-width characters into spaces", async () => {
    const bidi = String.fromCodePoint(0x202e);
    const zeroWidth = String.fromCodePoint(0x200b);
    const bell = String.fromCodePoint(7);
    const nbsp = String.fromCodePoint(0xa0);
    const text = `  a${bidi}b${zeroWidth}c${bell}d \t  e${nbsp}${nbsp}f  \n`;
    expect(await lines(text, [1])).toEqual(["a b c d e f"]);
  });

  it("cuts a long line to 300 code points ending in an ellipsis", async () => {
    const [cut] = await lines("x".repeat(1000), [1]);
    const ellipsis = String.fromCodePoint(0x2026);
    expect(cut).toBe("x".repeat(MAX_EXAMPLE_LINE_LENGTH - 1) + ellipsis);
    expect(Array.from(cut ?? "")).toHaveLength(MAX_EXAMPLE_LINE_LENGTH);
  });

  it("keeps a line of exactly 300 code points", async () => {
    const exact = "y".repeat(MAX_EXAMPLE_LINE_LENGTH);
    expect(await lines(exact, [1])).toEqual([exact]);
  });

  it("does not split an emoji at the cut point", async () => {
    const emoji = String.fromCodePoint(0x1f600);
    const text = "x".repeat(MAX_EXAMPLE_LINE_LENGTH - 2) + emoji + emoji + "z";
    const [cut] = await lines(text, [1]);
    const ellipsis = String.fromCodePoint(0x2026);
    expect(cut).toBe(
      "x".repeat(MAX_EXAMPLE_LINE_LENGTH - 2) + emoji + ellipsis,
    );
    expect(Array.from(cut ?? "")).toHaveLength(MAX_EXAMPLE_LINE_LENGTH);
  });

  it("gives no entry for line 0, a line past the end or an empty line", async () => {
    const bell = String.fromCodePoint(7);
    const text = `one\n\n ${bell} `;
    expect(await lines(text, [0, 5, 2, 3, -1])).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("gives no entry for a missing or too-large blob", async () => {
    const { reader } = fakeReader({ [ID_A]: Buffer.from("one\n") });
    const refs = [ref(ID_GONE, 1), ref(ID_BIG, 1), ref(ID_A, 1)];
    const result = await readExampleLinesWith(reader, refs);
    expect([...result.keys()]).toEqual([exampleKey(ref(ID_A, 1))]);
  });

  it("reads each blob once, and keys by blob and line", async () => {
    const { reader, reads } = fakeReader({
      [ID_A]: Buffer.from("one\ntwo\n"),
      [ID_B]: Buffer.from("other\n"),
    });
    const refs = [ref(ID_A, 1), ref(ID_B, 1), ref(ID_A, 2)];
    const result = await readExampleLinesWith(reader, refs);
    expect(reads).toEqual([ID_A, ID_B]);
    expect(result.get(`${ID_A}:1:1`)).toBe("one two");
    expect(result.get(`${ID_A}:2:1`)).toBe("two");
    expect(result.get(`${ID_B}:1:1`)).toBe("other");
  });

  it("starts a long line near the spelling, with an ellipsis in front", async () => {
    const text = "a".repeat(499) + "setup" + "b".repeat(496);
    expect(text).toHaveLength(1000);
    const [shown] = await lines(text, [1], 500);
    const ellipsis = String.fromCodePoint(0x2026);
    expect(shown?.startsWith(ellipsis + "a".repeat(100) + "setup")).toBe(true);
    expect(shown).toContain("setup");
    expect(Array.from(shown ?? "")).toHaveLength(MAX_EXAMPLE_LINE_LENGTH);
    expect(shown?.endsWith(ellipsis)).toBe(true);
  });

  it("adds no ellipsis in front when the spelling is near the start", async () => {
    const text = "a".repeat(49) + "setup" + "b".repeat(300);
    const [shown] = await lines(text, [1], 50);
    expect(shown?.startsWith("a".repeat(49) + "setup")).toBe(true);
  });

  it("shows both words of a spelling split over a line break", async () => {
    const [shown] = await lines("Please set\nup the box.\n", [1], 8);
    expect(shown).toBe("Please set up the box.");
  });

  it("does not pull in the next line after a long first line", async () => {
    const [shown] = await lines("y".repeat(250) + "\nNEXTLINE\n", [1]);
    expect(shown).toBe("y".repeat(250));
  });

  it("measures the short window from where it starts, not from the line start", async () => {
    // The raw line is 300 units long, but the window from column 250 is only
    // about 60, so the next line is pulled in.
    const first = "x".repeat(249) + "set " + "y".repeat(47);
    const [shown] = await lines(first + "\nup now\n", [1], 250);
    expect(shown?.endsWith("y up now")).toBe(true);
  });

  it("does not split a surrogate pair at the start of the window", async () => {
    const emoji = String.fromCodePoint(0x1f600);
    const text = "x".repeat(49) + emoji + "x".repeat(99) + "setup";
    const [shown] = await lines(text, [1], 151);
    const ellipsis = String.fromCodePoint(0x2026);
    expect(shown).toBe(ellipsis + "x".repeat(99) + "setup");
  });

  it("gives no entry for column 0 or a column past the end of the line", async () => {
    expect(await lines("hello", [1], 0)).toEqual([undefined]);
    expect(await lines("hello", [1], -3)).toEqual([undefined]);
    expect(await lines("hello", [1], 6)).toEqual([undefined]);
    expect(await lines("hello", [1], 5)).toEqual(["hello"]);
  });
});
