import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { COMMIT_DATE } from "./test-support.js";

/** Three docs that use "set up" and "drop-down", for the first repo. */
export function spacedFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (let i = 1; i <= 3; i++) {
    files[`docs/page-${String(i)}.md`] =
      `# Page ${String(i)}\n\nFirst set up the agent. Then set up the tool.\n\nPick one from the drop-down. Close the drop-down.\n`;
  }
  return files;
}

/** Three docs that use "setup" and "dropdown", for the second repo. */
export function joinedFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (let i = 1; i <= 3; i++) {
    files[`docs/page-${String(i)}.md`] =
      `# Page ${String(i)}\n\nRun the setup now. The setup is short.\n\nPick one from the dropdown. Close the dropdown.\n`;
  }
  return files;
}

/** Docs with no spelling variation at all. */
export function plainFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (let i = 1; i <= 3; i++) {
    files[`docs/page-${String(i)}.md`] =
      `# Page ${String(i)}\n\nThis page explains the tool.\n`;
  }
  return files;
}

export async function repoWith(
  files: Readonly<Record<string, string>>,
): Promise<TestRepo> {
  const repo = await createTestRepo();
  await repo.commit({ message: "docs", files, date: COMMIT_DATE });
  return repo;
}

/** A fresh empty folder to run in; call the returned cleanup when done. */
export function makeWorkFolder(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "tulis-discover-"));
  return {
    dir,
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
