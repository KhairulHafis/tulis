import { GitSetupError, NoProdRefError, TeamFileUseError } from "@tulis/pena";
import { CheckFileError } from "./commands/check-result.js";
import {
  checkFileErrorMessage,
  gitMissingMessage,
  missingFolderMessage,
  noProdRefMessage,
  notGitRepoMessage,
  teamFileMessage,
  unexpectedErrorMessage,
} from "./messages.js";

/** The current folder is missing or is not a folder. */
export class MissingFolderError extends Error {
  constructor() {
    super("The current folder cannot be opened.");
    this.name = "MissingFolderError";
  }
}

/** The current folder is not inside a git repo. */
export class NotGitRepoError extends Error {
  /** Git's first stderr line, already safe; undefined when it said nothing. */
  readonly gitSaid: string | undefined;

  constructor(gitSaid: string | undefined) {
    super("The current folder is not a git repo.");
    this.name = "NotGitRepoError";
    this.gitSaid = gitSaid;
  }
}

/** The text to print on stderr for an error. Never a stack trace. */
export function errorMessage(error: unknown): string {
  if (error instanceof CheckFileError) {
    return checkFileErrorMessage(error.problem, error.argument);
  }
  if (error instanceof MissingFolderError) {
    return missingFolderMessage();
  }
  if (error instanceof NotGitRepoError) {
    return notGitRepoMessage(error.gitSaid);
  }
  if (error instanceof NoProdRefError) {
    return noProdRefMessage(error);
  }
  if (error instanceof GitSetupError) {
    return gitMissingMessage(error);
  }
  if (error instanceof TeamFileUseError) {
    return teamFileMessage(error);
  }
  return unexpectedErrorMessage(error);
}
