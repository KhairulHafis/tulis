import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { CacheError } from "../cache/cache-error.js";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import { MIN_MAX_FILE_SIZE } from "../config/file-size.js";
import type { TulisConfig } from "../config/config-types.js";
import type { VariantGroup } from "../config/variants-types.js";
import { findGit, type GitExecutable } from "../git/find-git.js";
import { createGitRunner, type GitRunner } from "../git/git-runner.js";
import {
  buildIndex,
  createWarningList,
  MAX_INDEX_WARNINGS,
  runLimited,
  type BuildIndexOptions,
} from "./build-index.js";

// Each test indexes a real repo through a worker thread. Ubuntu CI runs these
// several times slower than a Mac, so each gets 60 seconds.
const T = 60_000;

const CONFIG: TulisConfig = {
  ...DEFAULT_CONFIG,
  include: ["docs/**/*.md", "docs/**/*.mdx"],
};
const GROUPS: VariantGroup[] = [
  {
    id: "sign-in",
    kind: "synonym",
    variants: ["sign in", "log in"],
    source: "team",
  },
];

let git: GitExecutable;
let repos: TestRepo[] = [];
let folders: string[] = [];

beforeAll(async () => {
  git = await findGit();
});

afterEach(() => {
  for (const repo of repos) repo.cleanup();
  for (const folder of folders)
    rmSync(folder, { recursive: true, force: true });
  repos = [];
  folders = [];
});

async function makeRepo(
  files: Readonly<Record<string, string>>,
): Promise<{ repo: TestRepo; runner: GitRunner }> {
  const repo = await createTestRepo();
  repos.push(repo);
  await repo.commit({ message: "docs", files });
  return { repo, runner: createGitRunner(git, repo.dir) };
}

function run(runner: GitRunner, extra: Partial<BuildIndexOptions> = {}) {
  // One worker: each worker thread takes seconds to load.
  return buildIndex({
    runner,
    config: CONFIG,
    groups: GROUPS,
    workers: 1,
    // These tests are about per-blob entries, so skip the saved-index shortcut.
    refresh: "full",
    ...extra,
  });
}

function entryFile(repo: TestRepo, blobId: string): string {
  return join(
    repo.dir,
    ".git",
    "tulis",
    "cache",
    "blobs",
    blobId.slice(0, 2),
    `${blobId}.json`,
  );
}

const TWO_DOCS = {
  "docs/a.md": "# Alpha doc\n\nYou log in first.\n",
  "docs/b.md": "# Beta doc\n\nYou sign in later.\n",
};

describe("damaged cache entries", () => {
  it(
    "re-analyses and overwrites an entry that is not valid",
    { timeout: T },
    async () => {
      const { repo, runner } = await makeRepo(TWO_DOCS);
      const first = await run(runner);
      const a = first.docs[0];
      if (a === undefined) throw new Error("no docs");
      // Control: the entries exist and are used on a plain second run.
      expect((await run(runner)).stats).toMatchObject({
        fromCache: 2,
        analysed: 0,
      });
      writeFileSync(entryFile(repo, a.blobId), "{ not json");
      const second = await run(runner);
      expect(second.stats).toMatchObject({ fromCache: 1, analysed: 1 });
      expect(second.counts).toEqual(first.counts);
      expect(second.warnings).toEqual([]);
      // The entry was overwritten, so the next run finds it again.
      expect((await run(runner)).stats).toMatchObject({
        fromCache: 2,
        analysed: 0,
      });
    },
  );

  it(
    "re-analyses an entry saved for another blob",
    { timeout: T },
    async () => {
      const { repo, runner } = await makeRepo(TWO_DOCS);
      const first = await run(runner);
      const [a, b] = first.docs;
      if (a === undefined || b === undefined) throw new Error("no docs");
      writeFileSync(
        entryFile(repo, b.blobId),
        readFileSync(entryFile(repo, a.blobId), "utf8"),
      );
      const second = await run(runner);
      expect(second.stats).toMatchObject({ fromCache: 1, analysed: 1 });
      expect(second.counts).toEqual(first.counts);
      expect((await run(runner)).stats).toMatchObject({ fromCache: 2 });
    },
  );
});

describe("a linked cache folder", () => {
  it(
    "rejects with not-a-real-folder and writes nothing outside",
    { timeout: T },
    async () => {
      const { repo, runner } = await makeRepo(TWO_DOCS);
      const outside = mkdtempSync(join(tmpdir(), "tulis-outside-"));
      folders.push(outside);
      symlinkSync(outside, join(repo.dir, ".git", "tulis"), "junction");
      // Control: a plain write through the link lands outside.
      writeFileSync(join(repo.dir, ".git", "tulis", "probe.txt"), "x");
      expect(readdirSync(outside)).toEqual(["probe.txt"]);
      rmSync(join(outside, "probe.txt"));

      const failure: unknown = await run(runner).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(CacheError);
      expect((failure as CacheError).problem).toBe("not-a-real-folder");
      expect(readdirSync(outside)).toEqual([]);
    },
  );
});

describe("odd docs", () => {
  it(
    "indexes a doc named like a git option as itself",
    { timeout: T },
    async () => {
      const { runner } = await makeRepo({
        "docs/--output=x.md": "# Flag doc\n\nYou log in.\n",
        "docs/other.md": "# Other doc\n\nYou sign in.\n",
      });
      const index = await run(runner);
      const doc = index.docs.find((d) => d.path === "docs/--output=x.md");
      expect(doc?.outcome).toBe("analysed");
      expect(index.counts.repo.docs).toBe(2);
      expect(existsSync(join(runner.repoDir, "x.md"))).toBe(false);
      expect(existsSync(join(runner.repoDir, "docs", "--output=x.md"))).toBe(
        true,
      );
    },
  );

  it(
    "gives a too-large warning, does not analyse it and stores no entry",
    { timeout: T },
    async () => {
      const big = "# Big doc\n\n" + "You log in. ".repeat(200) + "\n";
      expect(big.length).toBeGreaterThan(MIN_MAX_FILE_SIZE);
      const { repo, runner } = await makeRepo({
        "docs/big.md": big,
        "docs/small.md": "# Small doc\n\nYou log in.\n",
      });
      const index = await run(runner, {
        config: { ...CONFIG, maxFileSize: MIN_MAX_FILE_SIZE },
      });
      expect(index.warnings).toEqual([
        { kind: "too-large", path: "docs/big.md", size: big.length },
      ]);
      expect(index.stats).toMatchObject({
        tooLarge: 1,
        analysed: 1,
        fromCache: 0,
      });
      const bigDoc = index.docs.find((d) => d.path === "docs/big.md");
      expect(bigDoc?.outcome).toBe("too-large");
      expect(index.counts.repo.docs).toBe(1);
      expect(existsSync(entryFile(repo, bigDoc?.blobId ?? ""))).toBe(false);
    },
  );

  it("keeps no doc text in warnings", { timeout: T }, async () => {
    const secret = "SECRET_PASSPHRASE_XYZ";
    const { runner } = await makeRepo({
      "docs/bad.mdx": `<div ${secret}`,
      "docs/ja.md": `---\nlang: ja\n---\n\n${secret}\n`,
      "docs/ok.md": `# Fine doc\n\nA ${secret} here.\n`,
    });
    const index = await run(runner);
    expect(index.warnings.length).toBeGreaterThan(0);
    expect(JSON.stringify(index.warnings)).not.toContain(secret);
    expect(JSON.stringify(index.stats)).not.toContain(secret);
  });
});

describe("the warning cap", () => {
  it("keeps the first 1000 warnings and counts the rest", () => {
    const list = createWarningList(MAX_INDEX_WARNINGS);
    for (let i = 0; i < MAX_INDEX_WARNINGS + 25; i += 1) {
      list.add({ kind: "missing-blob", path: `docs/${String(i)}.md` });
    }
    expect(list.warnings.length).toBe(MAX_INDEX_WARNINGS);
    expect(list.more()).toBe(25);
    expect(list.warnings[0]).toEqual({
      kind: "missing-blob",
      path: "docs/0.md",
    });
    expect(list.warnings.at(-1)).toEqual({
      kind: "missing-blob",
      path: "docs/999.md",
    });
    expect(MAX_INDEX_WARNINGS).toBe(1000);
  });

  it("keeps everything below the cap", () => {
    const list = createWarningList(3);
    list.add({ kind: "missing-blob", path: "a" });
    expect(list.warnings.length).toBe(1);
    expect(list.more()).toBe(0);
  });
});

describe("the blob limiter", () => {
  it("never runs more than the limit and keeps every lane busy", async () => {
    let running = 0;
    let peak = 0;
    const items = Array.from({ length: 20 }, (_, i) => i);
    await runLimited(items, 4, async (item) => {
      running += 1;
      peak = Math.max(peak, running);
      // Uneven durations: a fixed window would idle behind the slow one.
      await new Promise((resolve) => setTimeout(resolve, item === 0 ? 40 : 1));
      running -= 1;
    });
    expect(peak).toBe(4);
  });

  it("starts the next item as soon as one ends", async () => {
    const started: number[] = [];
    let releaseSlow: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    const all = runLimited([0, 1, 2, 3, 4, 5], 2, async (item) => {
      started.push(item);
      if (item === 0) await slow;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Item 0 still runs; the other lane has gone through all the rest.
    expect(started).toEqual([0, 1, 2, 3, 4, 5]);
    releaseSlow();
    await all;
  });

  it("stops starting items after a failure and rethrows it", async () => {
    const started: number[] = [];
    await expect(
      runLimited([0, 1, 2, 3, 4, 5], 1, (item) => {
        started.push(item);
        return item === 1
          ? Promise.reject(new Error("boom"))
          : Promise.resolve();
      }),
    ).rejects.toThrow("boom");
    expect(started).toEqual([0, 1]);
  });
});
