import { afterEach, describe, expect, it } from "vitest";
import type { TestRepo } from "@tulis/testkit";
import { runCli } from "./run-cli.js";
import { capture, repoWithDocs } from "./test-support.js";

const ESC = String.fromCodePoint(0x1b);
const BIDI = String.fromCodePoint(0x202e);

const repos: TestRepo[] = [];
afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.cleanup();
  }
});

/** Adds a doc under a name only the git index can hold (control characters). */
async function addIndexOnlyDoc(
  repo: TestRepo,
  path: string,
  content: string,
): Promise<void> {
  await repo.git(["config", "core.protectNTFS", "false"]);
  repo.writeFile("blob-source.txt", content);
  const id = (
    await repo.git(["hash-object", "-w", "--", "blob-source.txt"])
  ).trim();
  await repo.git([
    "update-index",
    "--add",
    "--cacheinfo",
    `100644,${id},${path}`,
  ]);
  await repo.git(["commit", "-q", "-m", "hostile"]);
}

describe("hostile names", () => {
  // Builds a real index in a worker; Ubuntu CI is about 7 times slower.
  it(
    "shows control and bidi characters in a path as ?",
    { timeout: 30_000 },
    async () => {
      const repo = await repoWithDocs(7, {
        ".tulis/config.yaml": "version: 1\nmaxFileSize: 1KB\n",
      });
      repos.push(repo);
      await addIndexOnlyDoc(
        repo,
        `docs/a${ESC}[31m${BIDI}x.md`,
        `# Big\n\n${"word ".repeat(400)}\n`,
      );
      for (const args of [["index"], ["report"]]) {
        const run = capture(repo.dir);
        expect(await runCli(args, run.io)).toBe(0);
        const all = run.stdout() + run.stderr();
        expect(all).not.toContain(ESC);
        expect(all).not.toContain(BIDI);
        expect(run.stderr()).toContain("Skipped docs/a?[31m?x.md: it's ");
        expect(run.stderr()).toContain("over the 1 KB limit");
      }
    },
  );

  // Builds a real index in a worker; Ubuntu CI is about 7 times slower.
  it(
    "indexes docs named like options as docs",
    { timeout: 30_000 },
    async () => {
      const repo = await repoWithDocs(5, {
        "docs/--version.md": "# Version\n\nSome text here.\n",
        "docs/-h.md": "# Help\n\nSome text here.\n",
      });
      repos.push(repo);
      const run = capture(repo.dir);
      expect(await runCli(["index"], run.io)).toBe(0);
      expect(run.stdout()).toMatch(/^Indexed 7 docs from main/);
    },
  );
});
