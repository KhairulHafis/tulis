import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { Worker } from "node:worker_threads";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import type { TulisConfig } from "../config/config-types.js";
import { findGit, type GitExecutable } from "../git/find-git.js";
import { createGitRunner, type GitRunner } from "../git/git-runner.js";
import { collectRepoSpellings } from "./collect-repo-spellings.js";

const hooks = vi.hoisted(() => ({
  failStart: false,
  closed: 0,
  /** Replaces the worker: "gate" holds the doc "GATE" until released; "boom" fails the doc "BOOM". */
  fake: undefined as "gate" | "boom" | undefined,
  started: [] as string[],
  release: () => {},
}));

// Wraps the real counter so a test can make the worker fail to start; off by default.
vi.mock("./spelling-counter.js", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("./spelling-counter.js")>();
  return {
    ...original,
    createSpellingCounter: (
      options: Parameters<typeof original.createSpellingCounter>[0],
    ) => {
      if (hooks.fake !== undefined) {
        const emptyCount = {
          kind: "counted" as const,
          spellings: { spellings: [], truncated: false },
        };
        return {
          count: (text: string) => {
            hooks.started.push(text);
            if (hooks.fake === "gate" && text.startsWith("GATE")) {
              return new Promise((resolve) => {
                hooks.release = () => {
                  resolve(emptyCount);
                };
              });
            }
            if (hooks.fake === "boom" && text.startsWith("BOOM")) {
              return new Promise((_resolve, reject) => {
                setTimeout(() => {
                  reject(new Error("boom"));
                }, 50);
              });
            }
            return Promise.resolve(emptyCount);
          },
          close: () => {
            hooks.closed += 1;
            return Promise.resolve();
          },
        };
      }
      const counter = hooks.failStart
        ? original.createSpellingCounterWith({
            timeLimitMs: 1000,
            startUpLimitMs: 100,
            startWorker: () =>
              new Worker("setInterval(() => {}, 1000);", { eval: true }),
          })
        : original.createSpellingCounter(options);
      return {
        count: (text: string, syntax: "markdown" | "mdx") =>
          counter.count(text, syntax),
        close: async () => {
          hooks.closed += 1;
          await counter.close();
        },
      };
    },
  };
});

// Each test counts a real repo through worker threads, so each gets 60 seconds.
const T = 60_000;

const CONFIG: TulisConfig = {
  ...DEFAULT_CONFIG,
  include: ["docs/**/*.md", "docs/**/*.mdx"],
};

let git: GitExecutable;
let repos: TestRepo[] = [];

beforeAll(async () => {
  git = await findGit();
});

afterEach(() => {
  hooks.failStart = false;
  hooks.closed = 0;
  hooks.fake = undefined;
  hooks.started = [];
  hooks.release = () => {};
  for (const repo of repos) repo.cleanup();
  repos = [];
});

async function makeRepo(
  files: Readonly<Record<string, string>>,
): Promise<{ repo: TestRepo; runner: GitRunner }> {
  const repo = await createTestRepo();
  repos.push(repo);
  await repo.commit({ message: "docs", files });
  return { repo, runner: createGitRunner(git, repo.dir) };
}

describe("collectRepoSpellings with hostile repos", () => {
  it("reads a path that looks like a flag", { timeout: T }, async () => {
    const { runner } = await makeRepo({
      "docs/--help.md": "The setup works.\n",
      "docs/-rf.md": "The setup works.\n",
    });
    const result = await collectRepoSpellings({
      runner,
      config: CONFIG,
      repo: "docs",
    });
    expect(result.docsCounted).toBe(2);
    expect(result.spellings.get("setup")).toMatchObject({ uses: 2, docs: 2 });
  });

  it("does not follow a symlink entry", { timeout: T }, async () => {
    const { repo, runner } = await makeRepo({
      "docs/real.md": "The setup works.\n",
    });
    const target = await repo.git(["hash-object", "-w", "--", "docs/real.md"]);
    expect(target.trim()).toHaveLength(40);
    await repo.git([
      "update-index",
      "--add",
      "--cacheinfo",
      `120000,${target.trim()},docs/link.md`,
    ]);
    await repo.git(["commit", "-q", "-m", "link"]);
    const result = await collectRepoSpellings({
      runner,
      config: CONFIG,
      repo: "docs",
    });
    expect(result.docsListed).toBe(1);
    expect(result.docsCounted).toBe(1);
  });

  it(
    "never puts doc text in an error, and still closes everything",
    { timeout: T },
    async () => {
      const marker = "ZQXMARKERZQX";
      const { runner } = await makeRepo({
        "docs/a.md": `The ${marker} doc.\n`,
        "docs/b.md": `The ${marker} again.\n`,
      });
      hooks.failStart = true;
      let message = "";
      try {
        await collectRepoSpellings({
          runner,
          config: CONFIG,
          repo: "docs",
          workers: 2,
        });
      } catch (error) {
        message = error instanceof Error ? error.message : "not an error";
      }
      expect(message).toBe("The spelling worker could not start.");
      expect(message).not.toContain(marker);
      expect(hooks.closed).toBe(2);
    },
  );

  it("holds back docs while an earlier doc is still counting", async () => {
    const files: Record<string, string> = { "docs/a.md": "GATE first.\n" };
    for (const name of ["b", "c", "d", "e", "f"]) {
      files[`docs/${name}.md`] = `Doc ${name}.\n`;
    }
    const { runner } = await makeRepo(files);
    hooks.fake = "gate";
    const run = collectRepoSpellings({
      runner,
      config: CONFIG,
      repo: "docs",
      workers: 2,
    });
    await vi.waitFor(() => {
      expect(hooks.started.length).toBeGreaterThanOrEqual(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    // The first doc is stuck, so only one more may start: finished results
    // never pile up waiting for it.
    expect(hooks.started).toHaveLength(2);
    hooks.release();
    const result = await run;
    expect(result.docsCounted).toBe(6);
    expect(hooks.started).toHaveLength(6);
  });

  it("stops when one lane fails while another waits", async () => {
    const files: Record<string, string> = { "docs/a.md": "BOOM first.\n" };
    for (const name of ["b", "c", "d"]) {
      files[`docs/${name}.md`] = `Doc ${name}.\n`;
    }
    const { runner } = await makeRepo(files);
    hooks.fake = "boom";
    await expect(
      collectRepoSpellings({
        runner,
        config: CONFIG,
        repo: "docs",
        workers: 2,
      }),
    ).rejects.toThrow("boom");
    expect(hooks.closed).toBe(2);
  });
});
