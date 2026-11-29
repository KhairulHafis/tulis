import type { TestRepo } from "@tulis/testkit";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "./run-cli.js";
import { capture, repoWithDocs } from "./test-support.js";

const repos: TestRepo[] = [];
afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.cleanup();
  }
});

async function makeRepo(): Promise<TestRepo> {
  const repo = await repoWithDocs();
  repos.push(repo);
  return repo;
}

describe("team files", () => {
  it("exits 2 for a config file that is not valid", async () => {
    const repo = await makeRepo();
    repo.writeFile(".tulis/config.yaml", "version: 1\ninclude: [unclosed\n");
    const run = capture(repo.dir);
    expect(await runCli(["index"], run.io)).toBe(2);
    expect(run.stdout()).toBe("");
    expect(run.stderr()).toContain("Could not use .tulis/config.yaml.");
  });

  // Builds a real index in a worker; Ubuntu CI is about 7 times slower.
  it(
    "warns about an unknown config key and carries on",
    { timeout: 30_000 },
    async () => {
      const repo = await makeRepo();
      repo.writeFile(".tulis/config.yaml", "version: 1\nbogusKey: 1\n");
      const run = capture(repo.dir);
      expect(await runCli(["index"], run.io)).toBe(0);
      expect(run.stderr()).toContain('Unknown key "bogusKey" is ignored.');
      expect(run.stdout()).toContain("Indexed 7 docs");
    },
  );

  it("exits 2 for a variants file that is not valid", async () => {
    const repo = await makeRepo();
    repo.writeFile(".tulis/variants.yaml", "version: 1\ngroups: [unclosed\n");
    const run = capture(repo.dir);
    expect(await runCli(["report"], run.io)).toBe(2);
    expect(run.stdout()).toBe("");
    expect(run.stderr()).toContain("Could not use .tulis/variants.yaml.");
  });

  // Builds a real index in a worker; Ubuntu CI is about 7 times slower.
  it(
    "names a disabled group that no seed has, before the summary",
    { timeout: 30_000 },
    async () => {
      const repo = await makeRepo();
      repo.writeFile(
        ".tulis/variants.yaml",
        "version: 1\ngroups:\n  - id: no-such-group\n    enabled: false\n",
      );
      const run = capture(repo.dir);
      expect(await runCli(["index"], run.io)).toBe(0);
      expect(run.stderr()).toContain(
        `.tulis/variants.yaml switches off a group that doesn't exist: "no-such-group".`,
      );
      expect(run.stdout()).toContain("Indexed 7 docs");
    },
  );
});
