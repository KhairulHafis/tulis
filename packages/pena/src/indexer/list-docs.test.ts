import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import { findGit, type GitExecutable } from "../git/find-git.js";
import { createGitRunner } from "../git/git-runner.js";
import type { TreeListing } from "../git/list-tree.js";
import {
  comparePaths,
  listDocs,
  selectDocs,
  sortByPath,
  type DocSelectionConfig,
} from "./list-docs.js";

const T = 30_000;
const ID = "a".repeat(40);
const BAD = String.fromCodePoint(0xfffd);

function listingOf(
  paths: readonly string[],
  skipped: TreeListing["skipped"] = [],
): TreeListing {
  return {
    files: paths.map((path, i) => ({
      path,
      blobId: i.toString(16).padStart(40, "0"),
      executable: false,
    })),
    skipped,
  };
}

function pick(
  paths: readonly string[],
  config: Partial<DocSelectionConfig> = {},
): string[] {
  return selectDocs(listingOf(paths), {
    ...DEFAULT_CONFIG,
    ...config,
  }).docs.map((d) => d.path);
}

describe("selectDocs", () => {
  it("keeps md and mdx with their syntax and drops other files", () => {
    const result = selectDocs(
      listingOf(["a.md", "b.mdx", "c.txt", "d.png", "f"]),
      DEFAULT_CONFIG,
    );
    expect(result.docs.map((d) => [d.path, d.syntax])).toEqual([
      ["a.md", "markdown"],
      ["b.mdx", "mdx"],
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("narrows with include", () => {
    expect(
      pick(["docs/a/b.md", "other/c.md"], { include: ["docs/**/*.md"] }),
    ).toEqual(["docs/a/b.md"]);
  });

  it("applies a team exclude", () => {
    expect(
      pick(["docs/a.md", "docs/drafts/b.md"], { exclude: ["**/drafts/**"] }),
    ).toEqual(["docs/a.md"]);
  });

  it("drops README by default and keeps it with defaultExcludes false", () => {
    expect(pick(["README.md", "docs/README.md", "a.md"])).toEqual(["a.md"]);
    expect(pick(["README.md", "a.md"], { defaultExcludes: false })).toEqual([
      "README.md",
      "a.md",
    ]);
  });

  it("keeps team excludes when defaultExcludes is false", () => {
    expect(
      pick(["README.md", "a.md"], {
        defaultExcludes: false,
        exclude: ["a.md"],
      }),
    ).toEqual(["README.md"]);
  });

  it("handles the Kubernetes and GitLab layouts with the default config", () => {
    expect(
      pick([
        "content/en/docs/a.md",
        "content/ja/docs/a.md",
        "doc-locale/ja-jp/ci/a.md",
        "doc/ci/a.md",
        "doc/ee/a.md",
      ]),
    ).toEqual(["content/en/docs/a.md", "doc/ci/a.md", "doc/ee/a.md"]);
  });

  it("keeps git's order and two paths with the same blob", () => {
    const listing: TreeListing = {
      files: [
        { path: "a.md", blobId: ID, executable: false },
        { path: "b.md", blobId: ID, executable: false },
        { path: "c.mdx", blobId: ID, executable: true },
      ],
      skipped: [],
    };
    expect(selectDocs(listing, DEFAULT_CONFIG).docs).toEqual([
      { path: "a.md", blobId: ID, syntax: "markdown" },
      { path: "b.md", blobId: ID, syntax: "markdown" },
      { path: "c.mdx", blobId: ID, syntax: "mdx" },
    ]);
  });

  it("leaves out a doc with U+FFFD and warns, but not a non-doc", () => {
    const result = selectDocs(
      listingOf([`docs/a${BAD}.md`, `docs/b${BAD}.txt`, "docs/ok.md"]),
      DEFAULT_CONFIG,
    );
    expect(result.docs.map((d) => d.path)).toEqual(["docs/ok.md"]);
    expect(result.warnings).toEqual([
      { kind: "undecodable-name", path: `docs/a${BAD}.md` },
    ]);
  });

  it("warns about skipped entries only when they would have been docs", () => {
    const result = selectDocs(
      listingOf(
        ["ok.md"],
        [
          { path: "docs/a.md", reason: "symlink" },
          { path: "bin/tool", reason: "symlink" },
          { path: "README.md", reason: "symlink" },
          { path: "mods/x.md", reason: "submodule" },
          { path: "../evil.md", reason: "unsafe-path" },
        ],
      ),
      DEFAULT_CONFIG,
    );
    expect(result.warnings).toEqual([
      { kind: "skipped-entry", path: "../evil.md", reason: "unsafe-path" },
      { kind: "skipped-entry", path: "docs/a.md", reason: "symlink" },
      { kind: "skipped-entry", path: "mods/x.md", reason: "submodule" },
    ]);
  });

  it("returns warnings in path order across both sources", () => {
    const result = selectDocs(
      listingOf(
        [`b${BAD}.md`, `d${BAD}.md`],
        [
          { path: "a.md", reason: "symlink" },
          { path: "c.md", reason: "symlink" },
        ],
      ),
      DEFAULT_CONFIG,
    );
    expect(result.warnings.map((w) => w.path)).toEqual([
      "a.md",
      `b${BAD}.md`,
      "c.md",
      `d${BAD}.md`,
    ]);
  });

  it("orders warnings by UTF-8 bytes like git, not UTF-16 units", () => {
    // U+FF5E sorts before U+1F600 in bytes but after it in UTF-16 units.
    const wide = String.fromCodePoint(0xff5e);
    const emoji = String.fromCodePoint(0x1f600);
    const result = selectDocs(
      listingOf(
        [],
        [
          { path: `${emoji}.md`, reason: "symlink" },
          { path: `${wide}.md`, reason: "symlink" },
        ],
      ),
      DEFAULT_CONFIG,
    );
    expect(result.warnings.map((w) => w.path)).toEqual([
      `${wide}.md`,
      `${emoji}.md`,
    ]);
  });
});

describe("listDocs with a real repo", () => {
  let git: GitExecutable;
  const repos: TestRepo[] = [];

  beforeAll(async () => {
    git = await findGit();
  });

  afterEach(() => {
    for (const repo of repos.splice(0)) {
      repo.cleanup();
    }
  });

  it(
    "lists docs at a commit",
    async () => {
      const repo = await createTestRepo();
      repos.push(repo);
      await repo.commit({
        message: "docs",
        files: {
          "README.md": "r",
          "docs/guide/intro.md": "intro",
          "docs/page.mdx": "page",
          "src/code.ts": "x",
          "notes.txt": "n",
        },
      });
      // A link is added through the index, so it also works on Windows.
      writeFileSync(join(repo.dir, "payload.txt"), "payload\n");
      const payload = (
        await repo.git(["hash-object", "-w", "--", "payload.txt"])
      ).trim();
      await repo.git([
        "update-index",
        "--add",
        "--cacheinfo",
        `120000,${payload},docs/link.md`,
      ]);
      await repo.git(["commit", "-q", "-m", "link"]);
      const commit = (await repo.git(["rev-parse", "HEAD"])).trim();
      const introId = (
        await repo.git(["rev-parse", `${commit}:docs/guide/intro.md`])
      ).trim();

      const result = await listDocs(
        createGitRunner(git, repo.dir),
        commit,
        DEFAULT_CONFIG,
      );
      expect(result.docs.map((d) => [d.path, d.syntax])).toEqual([
        ["docs/guide/intro.md", "markdown"],
        ["docs/page.mdx", "mdx"],
      ]);
      expect(result.docs[0]?.blobId).toBe(introId);
      expect(result.warnings).toEqual([
        { kind: "skipped-entry", path: "docs/link.md", reason: "symlink" },
      ]);
    },
    T,
  );

  it("rejects a commit that is not an object ID", async () => {
    const repo = await createTestRepo();
    repos.push(repo);
    await expect(
      listDocs(createGitRunner(git, repo.dir), "HEAD", DEFAULT_CONFIG),
    ).rejects.toThrow();
  });
});

describe("sortByPath", () => {
  it("gives the same order as comparePaths, also above U+FFFF", () => {
    const emoji = String.fromCodePoint(0x1f600);
    const bmp = String.fromCodePoint(0xffee);
    const paths = ["b", "a/b", "a-b", "a0", emoji, bmp, "a", "A", "é"];
    const sorted = sortByPath(paths.map((path) => ({ path })));
    expect(sorted.map((item) => item.path)).toEqual(
      [...paths].sort(comparePaths),
    );
    expect(sorted.map((item) => item.path).indexOf(bmp)).toBeLessThan(
      sorted.map((item) => item.path).indexOf(emoji),
    );
  });
});
