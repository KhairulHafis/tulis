const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function unit(count: number, name: string): string {
  const shown = count.toLocaleString("en-US");
  return count === 1 ? `1 ${name} ago` : `${shown} ${name}s ago`;
}

/** How long ago a commit was made: "under an hour ago", "N hours ago" or "N days ago" (whole units, rounded down). A date in the future counts as "under an hour ago". `committedAt` is ISO 8601 as git prints %cI. */
export function describeCommitAge(committedAt: string, now: Date): string {
  const elapsed = now.getTime() - new Date(committedAt).getTime();
  if (!(elapsed >= HOUR_MS)) return "under an hour ago";
  if (elapsed < DAY_MS) return unit(Math.floor(elapsed / HOUR_MS), "hour");
  return unit(Math.floor(elapsed / DAY_MS), "day");
}

/** The commit's own calendar day, as written in the ISO string and never converted to another time zone, for example "26 Nov 2026". Returns the text unchanged when it does not start with a date. */
export function formatCommitDay(committedAt: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(committedAt);
  const year = match?.[1];
  const month = MONTHS[Number(match?.[2]) - 1];
  const day = match?.[3];
  if (year === undefined || month === undefined || day === undefined) {
    return committedAt;
  }
  return `${String(Number(day))} ${month} ${year}`;
}
