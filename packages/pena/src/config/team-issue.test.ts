import { describe, expect, it } from "vitest";
import { TeamFileUseError, formatTeamIssue } from "./team-issue.js";

const FILE = ".tulis/config.yaml";

describe("TeamFileUseError message", () => {
  it("says fix this for one error, with the line", () => {
    const error = new TeamFileUseError(FILE, [
      { key: "minDocs", line: 4, message: "minDocs must be a whole number." },
    ]);
    expect(error.message.split("\n")).toEqual([
      "Tulis can't use .tulis/config.yaml until you fix this:",
      "  Line 4: minDocs must be a whole number.",
    ]);
  });

  it("says fix these for several errors", () => {
    const error = new TeamFileUseError(FILE, [
      { key: "a", line: 2, message: "First." },
      { key: "b", line: 3, message: "Second." },
    ]);
    expect(error.message.split("\n")).toEqual([
      "Tulis can't use .tulis/config.yaml until you fix these:",
      "  Line 2: First.",
      "  Line 3: Second.",
    ]);
  });

  it("shows an issue without a line as just the message", () => {
    const error = new TeamFileUseError(FILE, [
      { key: "", line: undefined, message: "The file is empty." },
    ]);
    expect(error.message.split("\n")).toEqual([
      "Tulis can't use .tulis/config.yaml until you fix this:",
      "  The file is empty.",
    ]);
  });

  it("lists warnings after the errors without changing the frame", () => {
    const error = new TeamFileUseError(
      FILE,
      [{ key: "a", line: 5, message: "Bad." }],
      [
        { key: "b", line: 2, message: "Careful." },
        { key: "", line: undefined, message: "Note." },
      ],
    );
    expect(error.message.split("\n")).toEqual([
      "Tulis can't use .tulis/config.yaml until you fix this:",
      "  Line 5: Bad.",
      "  Line 2: Careful.",
      "  Note.",
    ]);
  });

  it("keeps formatTeamIssue naming the file", () => {
    expect(formatTeamIssue(FILE, { key: "a", line: 4, message: "m" })).toBe(
      ".tulis/config.yaml line 4: m",
    );
    expect(
      formatTeamIssue(FILE, { key: "a", line: undefined, message: "m" }),
    ).toBe(".tulis/config.yaml: m");
  });
});
