import { createTestRepo, type TestRepo } from "@tulis/testkit";
import type { CliIo } from "./cli-io.js";

/** What the commit and "now" in tests are fixed to, so the age is "3 days ago". */
export const COMMIT_DATE = new Date("2026-01-01T12:00:00Z");
export const NOW = new Date("2026-01-04T12:00:00Z");

export interface Captured {
  readonly io: CliIo;
  stdout(): string;
  stderr(): string;
  /** Every write to stderr, in order. */
  stderrWrites(): readonly string[];
}

export function capture(
  cwd: string,
  options: { tty?: boolean; env?: NodeJS.ProcessEnv } = {},
): Captured {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: {
      cwd,
      env: options.env ?? process.env,
      stdout: {
        write(text) {
          out.push(text);
        },
      },
      stderr: {
        isTTY: options.tty === true,
        write(text) {
          err.push(text);
        },
      },
      now: () => NOW,
    },
    stdout: () => out.join(""),
    stderr: () => err.join(""),
    stderrWrites: () => err,
  };
}

/** A repo on main with `count` short docs under docs/. */
export async function repoWithDocs(
  count = 7,
  extra: Readonly<Record<string, string>> = {},
): Promise<TestRepo> {
  const repo = await createTestRepo();
  const files: Record<string, string> = { ...extra };
  for (let i = 1; i <= count; i++) {
    files[`docs/guide-${String(i)}.md`] =
      `# Guide ${String(i)}\n\nThis page explains the setup.\n\n## Steps\n\nRun the tool.\n`;
  }
  await repo.commit({ message: "docs", files, date: COMMIT_DATE });
  return repo;
}
