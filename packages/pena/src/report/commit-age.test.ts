import { describe, expect, it } from "vitest";
import { describeCommitAge, formatCommitDay } from "./commit-age.js";

const COMMITTED = "2026-11-26T14:03:11+01:00";
const COMMITTED_MS = Date.parse(COMMITTED);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function ageAfter(ms: number, committedAt = COMMITTED): string {
  return describeCommitAge(committedAt, new Date(COMMITTED_MS + ms));
}

describe("describeCommitAge", () => {
  it("says under an hour for 0 and 59 minutes", () => {
    expect(ageAfter(0)).toBe("under an hour ago");
    expect(ageAfter(59 * MINUTE)).toBe("under an hour ago");
    expect(ageAfter(HOUR - 1)).toBe("under an hour ago");
  });

  it("says 1 hour at exactly one hour", () => {
    expect(ageAfter(HOUR)).toBe("1 hour ago");
    expect(ageAfter(HOUR + 59 * MINUTE)).toBe("1 hour ago");
  });

  it("counts whole hours, rounded down, under a day", () => {
    expect(ageAfter(2 * HOUR)).toBe("2 hours ago");
    expect(ageAfter(23 * HOUR)).toBe("23 hours ago");
    expect(ageAfter(DAY - 1)).toBe("23 hours ago");
  });

  it("says 1 day at exactly 24 hours", () => {
    expect(ageAfter(DAY)).toBe("1 day ago");
    expect(ageAfter(2 * DAY - 1)).toBe("1 day ago");
  });

  it("counts whole days, rounded down", () => {
    expect(ageAfter(3 * DAY)).toBe("3 days ago");
    expect(ageAfter(3 * DAY + 23 * HOUR)).toBe("3 days ago");
  });

  it("puts a comma in numbers over 999", () => {
    expect(ageAfter(1204 * DAY)).toBe("1,204 days ago");
    expect(ageAfter(999 * DAY)).toBe("999 days ago");
    expect(ageAfter(1000 * DAY)).toBe("1,000 days ago");
  });

  it("treats a date in the future as under an hour ago", () => {
    expect(ageAfter(-MINUTE)).toBe("under an hour ago");
    expect(ageAfter(-30 * DAY)).toBe("under an hour ago");
  });

  it("gives the same age for the same instant written with two offsets", () => {
    const now = new Date("2026-11-29T14:03:11+01:00");
    expect(describeCommitAge("2026-11-26T14:03:11+01:00", now)).toBe(
      "3 days ago",
    );
    expect(describeCommitAge("2026-11-26T13:03:11Z", now)).toBe("3 days ago");
    expect(describeCommitAge("2026-11-27T03:03:11+14:00", now)).toBe(
      "3 days ago",
    );
    expect(describeCommitAge("2026-11-26T08:03:11-05:00", now)).toBe(
      "3 days ago",
    );
  });
});

describe("formatCommitDay", () => {
  it("formats the day as written", () => {
    expect(formatCommitDay("2026-11-26T14:03:11+01:00")).toBe("26 Nov 2026");
  });

  it("keeps the commit's own calendar day at the extreme offsets", () => {
    // 2026-11-26T23:30:00+14:00 is still 25 Nov in UTC.
    expect(formatCommitDay("2026-11-26T01:30:00+14:00")).toBe("26 Nov 2026");
    expect(formatCommitDay("2026-11-26T23:30:00-12:00")).toBe("26 Nov 2026");
  });

  it("handles January and December", () => {
    expect(formatCommitDay("2026-01-15T10:00:00+00:00")).toBe("15 Jan 2026");
    expect(formatCommitDay("2026-12-31T23:59:59Z")).toBe("31 Dec 2026");
  });

  it("drops the leading zero of day 1", () => {
    expect(formatCommitDay("2026-03-01T00:00:00+00:00")).toBe("1 Mar 2026");
    expect(formatCommitDay("2026-03-09T00:00:00+00:00")).toBe("9 Mar 2026");
  });

  it("returns text unchanged when it is not a date", () => {
    expect(formatCommitDay("nope")).toBe("nope");
    expect(formatCommitDay("2026-13-01T00:00:00Z")).toBe(
      "2026-13-01T00:00:00Z",
    );
  });
});
