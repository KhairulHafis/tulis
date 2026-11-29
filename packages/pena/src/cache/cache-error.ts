export type CacheProblem =
  "no-git-folder" | "not-a-real-folder" | "unreadable" | "bad-id" | "too-large";

const MESSAGES: Readonly<Record<CacheProblem, string>> = {
  "no-git-folder": "The git folder of this repository could not be found.",
  "not-a-real-folder":
    "A folder or file in the cache location is a link or not a real folder.",
  unreadable: "The cache could not be read or written.",
  "bad-id": "The ID is not a full lower-case object ID.",
  "too-large": "The cache entry is too large.",
};

/** A cache problem. The message is a fixed sentence; the cause is kept. */
export class CacheError extends Error {
  readonly problem: CacheProblem;

  constructor(problem: CacheProblem, options?: { readonly cause?: unknown }) {
    super(MESSAGES[problem], options);
    this.name = "CacheError";
    this.problem = problem;
  }
}
