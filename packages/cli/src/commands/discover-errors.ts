/** The review file could not be read or written; carries the path as typed. */
export class DiscoverReviewFileError extends Error {
  readonly path: string;
  /** One plain sentence from Pena, safe to show. */
  readonly reason: string;

  constructor(path: string, reason: string) {
    super("The review file could not be used.");
    this.name = "DiscoverReviewFileError";
    this.path = path;
    this.reason = reason;
  }
}
