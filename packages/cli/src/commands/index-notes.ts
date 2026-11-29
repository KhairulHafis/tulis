import type { BuiltIndex, TulisConfig } from "@tulis/pena";
import { indexWarningMessage, moreWarningsMessage } from "../messages.js";

/** One line per index warning, then the count of warnings left out. */
export function warningLines(index: BuiltIndex, config: TulisConfig): string[] {
  const lines = index.warnings.map((warning) =>
    indexWarningMessage(warning, config.maxFileSize),
  );
  if (index.moreWarnings > 0) {
    lines.push(moreWarningsMessage(index.moreWarnings));
  }
  return lines;
}
