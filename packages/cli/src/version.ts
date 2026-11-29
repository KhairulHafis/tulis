import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MAX_PACKAGE_JSON_BYTES = 64 * 1024;

/** The CLI package's version, read from its package.json (next to src/ and dist/). */
export function readCliVersion(): string {
  const file = fileURLToPath(new URL("../package.json", import.meta.url));
  const stats = statSync(file);
  if (!stats.isFile() || stats.size > MAX_PACKAGE_JSON_BYTES) {
    throw new Error(
      "The CLI package.json is not a regular file of a sane size.",
    );
  }
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (
    typeof parsed === "object" &&
    parsed !== null &&
    "version" in parsed &&
    typeof parsed.version === "string"
  ) {
    return parsed.version;
  }
  throw new Error("The CLI package.json has no version.");
}
