import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import type { TulisConfig } from "../config/config-types.js";
import { findGit, type GitExecutable } from "../git/find-git.js";
import { createGitRunner, type GitRunner } from "../git/git-runner.js";
import { buildIndex, type BuiltIndex } from "./build-index.js";

// Each test indexes a real repo through worker threads; Ubuntu CI is slow.
const T = 60_000;

const CONFIG: TulisConfig = {
  ...DEFAULT_CONFIG,
  include: ["docs/**/*.md"],
  docTypes: { frontmatterKey: "type", rules: [] },
};

function page(title: string): string {
  return (
    `# ${title}\n\n` +
    "We use GitLab and SSH with Kubernetes here. " +
    "Then GitLab and SSH and Kubernetes again. " +
    "Use this AND that, and use it AND again, and then stop. " +
    "The grpc layer and the grpc client use grpc, and gRPC once.\n"
  );
}

const FILES: Readonly<Record<string, string>> = {
  "docs/a.md": page("Alpha"),
  "docs/b.md": page("Bravo"),
  "docs/c.md": page("Charlie"),
};

let git: GitExecutable;
let repos: TestRepo[] = [];

beforeAll(async () => {
  git = await findGit();
});

afterEach(() => {
  for (const repo of repos) repo.cleanup();
  repos = [];
});

function run(runner: GitRunner): Promise<BuiltIndex> {
  return buildIndex({ runner, config: CONFIG, groups: [], workers: 1 });
}

function expectForms(index: BuiltIndex): void {
  expect(index.properNounForms.get("gitlab")).toBe("GitLab");
  expect(index.properNounForms.get("ssh")).toBe("SSH");
  expect(index.properNounForms.get("kubernetes")).toBe("Kubernetes");
  // "and" is a common word that is only sometimes written in capitals.
  expect(index.properNounForms.has("and")).toBe(false);
  // gRPC is mostly written in lower case, so it gets no form.
  expect(index.properNounForms.has("grpc")).toBe(false);
  expect([...index.properNounForms.keys()]).toEqual(
    [...index.properNounForms.keys()].sort(),
  );
}

describe("properNounForms", () => {
  it(
    "learns how GitLab, SSH and Kubernetes are written, on every path",
    { timeout: T },
    async () => {
      const repo = await createTestRepo();
      repos.push(repo);
      await repo.commit({ message: "docs", files: FILES });
      const runner = createGitRunner(git, repo.dir);

      const full = await run(runner);
      expect(full.freshness).toBe("full");
      expectForms(full);

      const unchanged = await run(runner);
      expect(unchanged.freshness).toBe("unchanged");
      expect(unchanged.properNounForms).toEqual(full.properNounForms);

      await repo.commit({
        message: "more",
        files: { "docs/d.md": page("Delta") },
      });
      const incremental = await run(runner);
      expect(incremental.freshness).toBe("incremental");
      expectForms(incremental);
      // Every learned proper noun that has a form is in the map.
      for (const key of incremental.properNouns) {
        expect(incremental.properNounForms.has(key)).toBe(true);
      }
    },
  );
});
