import { createTestRepo, type TestRepo } from "@tulis/testkit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../config/config-defaults.js";
import type { VariantGroup } from "../config/variants-types.js";
import { findGit } from "../git/find-git.js";
import { createGitRunner, type GitRunner } from "../git/git-runner.js";
import { buildIndex, type BuiltIndex } from "../indexer/build-index.js";
import { collectCheckEvidence } from "./collect-check-evidence.js";
import type { CheckEvidenceRequest } from "./evidence-model.js";

// Indexing starts a worker thread.
const T = 60_000;

const GROUPS: VariantGroup[] = [];
const REQUEST: CheckEvidenceRequest = {
  dimension: "heading.case.h2plus",
  value: "sentence",
  scope: { kind: "repo", reason: "no-doc-type" },
};

const ODD_PATHS = [
  "docs/my page.md",
  "docs/page #1.md",
  `docs/caf${String.fromCodePoint(0xe9)} ${String.fromCodePoint(0x65e5, 0x672c)}.md`,
  "docs/a%20b.md",
  "docs/it's [x] (y).md",
];

function body(h2: string): string {
  return `# Title\n\n## ${h2}\n`;
}

let repo: TestRepo;
let runner: GitRunner;
let index: BuiltIndex;

beforeAll(async () => {
  repo = await createTestRepo();
  const files: Record<string, string> = {};
  for (const [n, path] of ODD_PATHS.entries()) {
    files[path] = body(`Odd heading ${String(n)}`);
  }
  files["docs/plain.md"] = body("Plain heading");
  await repo.commit({ message: "docs", files });
  runner = createGitRunner(await findGit(), repo.dir);
  index = await buildIndex({
    runner,
    config: DEFAULT_CONFIG,
    groups: GROUPS,
    workers: 1,
  });
}, T);

afterAll(() => {
  repo.cleanup();
});

describe("collectCheckEvidence with odd page paths", () => {
  it.each(ODD_PATHS)(
    "leaves the page %s out of its own evidence",
    { timeout: T },
    async (pagePath) => {
      const evidence = await collectCheckEvidence({
        runner,
        groups: GROUPS,
        index,
        pagePath,
        requests: [REQUEST],
      });
      const found = evidence.get(REQUEST).map((line) => line.file);
      expect(found).not.toContain(pagePath);
      // Control: every other doc is still there.
      expect(found).toHaveLength(ODD_PATHS.length);
      // Control: the same path is evidence for a page at another path.
      const other = await collectCheckEvidence({
        runner,
        groups: GROUPS,
        index,
        pagePath: "docs/other.md",
        requests: [REQUEST],
      });
      expect(other.get(REQUEST).map((line) => line.file)).toContain(pagePath);
    },
  );
});
