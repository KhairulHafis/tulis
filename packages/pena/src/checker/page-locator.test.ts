import { describe, expect, it } from "vitest";
import { createPageLocator } from "./page-locator.js";

const BOM = String.fromCodePoint(0xfeff);
const EMOJI = String.fromCodePoint(0x1f600);
const E_ACUTE = String.fromCodePoint(0xe9);

/** Offsets of "login" in the text without a leading BOM, as an observation range. */
function loginRange(source: string): { start: number; end: number } {
  const start = source.indexOf("login");
  return { start, end: start + "login".length };
}

function located(text: string, source: string) {
  const range = createPageLocator(text)(loginRange(source));
  return [range.start, range.end];
}

describe("createPageLocator", () => {
  it("locates a range on line 1", () => {
    const text = "You login first.\n";
    expect(located(text, text)).toEqual([
      { line: 1, column: 5 },
      { line: 1, column: 10 },
    ]);
  });

  it("locates a range on a later line", () => {
    const text = "# Install it\n\nSome text.\n\nYou login first.\n";
    expect(located(text, text)).toEqual([
      { line: 5, column: 5 },
      { line: 5, column: 10 },
    ]);
  });

  it("counts columns in UTF-16 code units", () => {
    // The emoji is two code units.
    const text = "# Install it\n\n" + EMOJI + E_ACUTE + " You login first.\n";
    expect(located(text, text)).toEqual([
      { line: 3, column: 9 },
      { line: 3, column: 14 },
    ]);
  });

  it("handles CRLF line endings", () => {
    const text = "# Install it\r\n\r\nSome text.\r\n\r\nYou login first.\r\n";
    expect(located(text, text)).toEqual([
      { line: 5, column: 5 },
      { line: 5, column: 10 },
    ]);
  });

  it("points into the text as given when it has a BOM", () => {
    const source = "You login first.\n";
    expect(located(BOM + source, source)).toEqual([
      { line: 1, column: 6 },
      { line: 1, column: 11 },
    ]);
  });

  it("throws RangeError for an offset outside the page", () => {
    const locate = createPageLocator("You login first.\n");
    expect(() => locate({ start: 0, end: 1000 })).toThrow(RangeError);
    expect(() => locate({ start: -1, end: 2 })).toThrow(RangeError);
    const bom = createPageLocator(BOM + "You login first.\n");
    expect(() => bom({ start: 0, end: 18 })).toThrow(RangeError);
    expect(() => bom({ start: -1, end: 2 })).toThrow(RangeError);
    expect(bom({ start: 0, end: 17 }).end).toEqual({ line: 2, column: 1 });
  });
});
