import { basename, dirname, resolve } from "node:path";
import {
  planWrite,
  readRegularFileCapped,
  writeFileAtomic,
} from "../paths/safe-file.js";
import {
  isMissingError,
  resolveForRead,
  resolveRealRoot,
  SafePathError,
} from "../paths/safe-path.js";
import type { SafePathProblem } from "../paths/safe-path.js";
import { MAX_REVIEW_BYTES } from "./review-types.js";

/** Reading or writing the review file failed. `reason` is one plain sentence, safe to show. */
export class ReviewFileError extends Error {
  readonly reason: string;

  constructor(reason: string, options?: { readonly cause?: unknown }) {
    super(reason, options);
    this.name = "ReviewFileError";
    this.reason = reason;
  }
}

const SIZE_TEXT = `${String(MAX_REVIEW_BYTES / (1024 * 1024))} MB`;

const READ_MESSAGES: Partial<Record<SafePathProblem, string>> = {
  "bad-name": "The review file name is not allowed.",
  "link-refused": "The review file is a link, so Tulis did not read it.",
  "not-a-file":
    "The review file is not a regular file, so Tulis did not read it.",
  "too-large": `The review file is larger than ${SIZE_TEXT}, so Tulis did not read it.`,
};
const READ_FALLBACK = "The review file could not be read.";

const WRITE_MESSAGES: Partial<Record<SafePathProblem, string>> = {
  "bad-name": "The review file name is not allowed.",
  "not-a-file":
    "The review file already exists but is not a regular file (it may be a link), so nothing was written.",
  "not-a-real-folder":
    "The folder for the review file is not a real folder, so nothing was written.",
};
const WRITE_FALLBACK = "The review file could not be written.";

function explain(
  error: unknown,
  messages: Partial<Record<SafePathProblem, string>>,
  fallback: string,
): ReviewFileError {
  if (error instanceof ReviewFileError) {
    return error;
  }
  if (error instanceof SafePathError) {
    return new ReviewFileError(messages[error.problem] ?? fallback, {
      cause: error,
    });
  }
  return new ReviewFileError(fallback, { cause: error });
}

/** The real folder holding the file, or undefined when it does not exist. */
async function openFolder(folder: string): Promise<string | undefined> {
  try {
    return await resolveRealRoot(folder);
  } catch (error) {
    if (error instanceof SafePathError && isMissingError(error.cause)) {
      return undefined;
    }
    throw error;
  }
}

/** Reads a review file as UTF-8 text, at most MAX_REVIEW_BYTES; null when missing. */
export async function readReviewText(filePath: string): Promise<string | null> {
  const absolute = resolve(filePath);
  let bytes: Buffer;
  try {
    const folder = await openFolder(dirname(absolute));
    if (folder === undefined) {
      return null;
    }
    const real = await resolveForRead(folder, [basename(absolute)], {
      allowLinks: false,
    });
    if (real === undefined) {
      return null;
    }
    bytes = await readRegularFileCapped(real, MAX_REVIEW_BYTES);
  } catch (error) {
    throw explain(error, READ_MESSAGES, READ_FALLBACK);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch (error) {
    throw new ReviewFileError("The review file is not valid UTF-8 text.", {
      cause: error,
    });
  }
}

/** Writes a review file atomically, refusing links and non-regular files. The folder must already exist. */
export async function writeReviewText(
  filePath: string,
  text: string,
): Promise<void> {
  if (Buffer.byteLength(text, "utf8") > MAX_REVIEW_BYTES) {
    throw new ReviewFileError(
      `The review is larger than ${SIZE_TEXT}, so it was not written.`,
    );
  }
  const absolute = resolve(filePath);
  try {
    const folder = await openFolder(dirname(absolute));
    if (folder === undefined) {
      throw new ReviewFileError(
        "The folder for the review file does not exist, so nothing was written.",
      );
    }
    const plan = await planWrite(folder, [basename(absolute)]);
    const mode = plan.target.kind === "file" ? plan.target.mode : 0o644;
    await writeFileAtomic(plan.existingFolder, plan.fileName, text, mode);
  } catch (error) {
    throw explain(error, WRITE_MESSAGES, WRITE_FALLBACK);
  }
}
