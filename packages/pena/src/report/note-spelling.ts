/**
 * The marker a repo uses for a note, read from one line of a doc: `> [!note]`,
 * `{{< note >}}` or `:::note`. The line is doc text, so it is cut to 200
 * characters and matched with strict, bounded patterns; anything else gives
 * undefined and the report keeps its fixed example.
 */

/** Longest part of a line looked at. */
const MAX_LINE_CHARS = 200;

const ALERT = /^> ?\[![A-Za-z]{1,20}\]/;
const SHORTCODE = /^\{\{([<%]) ?[A-Za-z][A-Za-z_-]{0,30} ?([>%])\}\}/;
const DIRECTIVE = /^:::[A-Za-z][A-Za-z_-]{0,30}/;

/** Syntaxes whose marker is shown. */
export const SPELLING_SYNTAXES: ReadonlySet<string> = new Set([
  "github-alert",
  "hugo-shortcode",
  "directive",
]);

function skipChars(text: string, skip: string): string {
  let at = 0;
  while (at < text.length && skip.includes(text.charAt(at))) at += 1;
  return text.slice(at);
}

/** The marker at the start of `line` for the given note syntax, or undefined. */
export function noteSpelling(syntax: string, line: string): string | undefined {
  const cut = line.slice(0, MAX_LINE_CHARS);
  if (syntax === "github-alert") {
    return ALERT.exec(skipChars(cut, " \t"))?.[0];
  }
  if (syntax === "hugo-shortcode") {
    const match = SHORTCODE.exec(skipChars(cut, " \t>"));
    if (match === null) return undefined;
    const matching = (match[1] === "<") === (match[2] === ">");
    return matching ? match[0] : undefined;
  }
  if (syntax === "directive") {
    return DIRECTIVE.exec(skipChars(cut, " \t"))?.[0];
  }
  return undefined;
}
