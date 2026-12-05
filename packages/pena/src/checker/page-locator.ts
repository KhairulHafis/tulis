import type { SourceRange } from "../markdown/ignored-ranges.js";
import { SourceLines } from "../markdown/source-lines.js";
import type { PagePosition, PageRange } from "./check-model.js";

const BOM = String.fromCodePoint(0xfeff);

/**
 * Turns observation ranges of a page into lines and columns. Ranges are
 * offsets into the parsed source (the text without a leading byte order
 * mark); positions point into the text as given. Throws RangeError for an
 * offset outside the page.
 */
export function createPageLocator(
  text: string,
): (range: SourceRange) => PageRange {
  const lines = new SourceLines(text);
  const shift = text.startsWith(BOM) ? BOM.length : 0;
  const sourceLength = text.length - shift;
  const place = (offset: number): PagePosition => {
    if (!Number.isInteger(offset) || offset < 0 || offset > sourceLength) {
      throw new RangeError("The offset is out of range.");
    }
    return lines.at(offset + shift);
  };
  return (range) => ({ start: place(range.start), end: place(range.end) });
}
