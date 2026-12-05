import {
  GitSetupError,
  NoProdRefError,
  TeamFileUseError,
  type HouseStyleReport,
  type IndexStats,
  type CheckVerdict,
  type IndexWarning,
  type Observation,
  type ProdRef,
  type ReportDimension,
  type UndecidedCheck,
} from "@tulis/pena";
import { describe, expect, it } from "vitest";
import { errorMessage } from "./error-message.js";
import { CheckFileError } from "./commands/check-result.js";
import {
  cacheRebuiltMessage,
  checkFileErrorMessage,
  checkWhyMessages,
  notJudgedMessage,
  observationLines,
  plainCheckName,
  gitMissingMessage,
  indexSummaryMessage,
  indexWarningMessage,
  missingFolderMessage,
  moreWarningsMessage,
  notGitRepoMessage,
  noProdRefMessage,
  progressMessage,
  prunedMessage,
  refreshMessage,
  reportSummaryMessage,
  teamFileMessage,
  unexpectedErrorMessage,
  unmatchedDisabledMessage,
} from "./messages.js";

const ESC = String.fromCodePoint(0x1b);
const BIDI = String.fromCodePoint(0x202e);
/** A hostile value: colour code, newline and bidi override. */
const HOSTILE = `a${ESC}[31m\nb${BIDI}c`;
const HOSTILE_SAFE = "a?[31m?b?c";

const MB = 1024 * 1024;
const COMMIT = "9f2c1e4aabbccddeeff00112233445566778899a";

const PROD: ProdRef = {
  branch: "main",
  ref: "refs/remotes/origin/main",
  commit: COMMIT,
  source: "remote",
};

const STATS: IndexStats = {
  docs: 1727,
  blobs: 1727,
  fromCache: 7,
  analysed: 1716,
  skipped: 3,
  nonEnglish: 1,
  tooLarge: 1,
  missing: 1,
  sameContent: 2,
};

function hasUnsafeCharacter(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x202e) {
      return true;
    }
  }
  return false;
}

function warn(path: string, size = 0): readonly IndexWarning[] {
  return [
    { kind: "skipped-entry", path, reason: "symlink" },
    { kind: "skipped-entry", path, reason: "submodule" },
    { kind: "skipped-entry", path, reason: "unsafe-path" },
    { kind: "undecodable-name", path },
    { kind: "too-large", path, size },
    { kind: "missing-blob", path },
    {
      kind: "skipped-doc",
      path,
      reason: "invalid-mdx",
      message: undefined,
      line: undefined,
      column: undefined,
    },
    {
      kind: "skipped-doc",
      path,
      reason: "too-deep",
      message: undefined,
      line: undefined,
      column: undefined,
    },
    {
      kind: "skipped-doc",
      path,
      reason: "preparation-error",
      message: undefined,
      line: undefined,
      column: undefined,
    },
    {
      kind: "skipped-doc",
      path,
      reason: "time-limit",
      message: undefined,
      line: undefined,
      column: undefined,
    },
    {
      kind: "extractor-problem",
      path,
      extractorId: "shape.title",
      problem: "threw",
      count: 1,
    },
    {
      kind: "extractor-problem",
      path,
      extractorId: "shape.title",
      problem: "bad-finding",
      count: 3,
    },
    {
      kind: "extractor-problem",
      path,
      extractorId: "shape.title",
      problem: "too-many",
      count: 37,
    },
  ];
}

function dimension(
  name: string,
  status: ReportDimension["status"],
): ReportDimension {
  return {
    dimension: name,
    status,
    winner: undefined,
    totalObservations: 0,
    docs: 0,
    values: [],
    otherValues: 0,
    otherObservations: 0,
  };
}

function makeReport(
  conventionCount: number,
  dimensions: readonly ReportDimension[],
  analysedDocs = 1727,
): HouseStyleReport {
  return {
    prod: {
      branch: "main",
      ref: "refs/remotes/origin/main",
      commit: COMMIT,
      committedAt: "2026-11-26T10:00:00Z",
    },
    settings: {
      threshold: 0.7,
      minDocs: 5,
      docTypeMinDocs: 5,
      frontmatterKey: undefined,
    },
    totals: {
      listedDocs: analysedDocs,
      analysedDocs,
      skipped: 0,
      nonEnglish: 0,
      tooLarge: 0,
      missing: 0,
      untypedDocs: 0,
    },
    tooFewDocs: undefined,
    conventionCount,
    repo: { docs: analysedDocs, dimensions, commonSections: [] },
    docTypes: [],
    evidenceUnavailableDocs: 0,
  };
}

describe("notGitRepoMessage", () => {
  const first =
    "Tulis learns from your prod branch in git, and this folder isn't a git repo. Run Tulis from inside a git repo.";

  it("is one line without git's words", () => {
    expect(notGitRepoMessage(undefined)).toBe(first);
  });

  it("adds git's own words on a second line", () => {
    expect(notGitRepoMessage("detected dubious ownership")).toBe(
      `${first}\ngit said: detected dubious ownership`,
    );
  });

  it("makes git's words safe", () => {
    const text = notGitRepoMessage(HOSTILE);
    expect(text).toBe(`${first}\ngit said: ${HOSTILE_SAFE}`);
  });
});

describe("noProdRefMessage", () => {
  it("names the branch and the refs tried, short", () => {
    const error = new NoProdRefError("main", [
      "refs/remotes/origin/main",
      "refs/heads/main",
    ]);
    expect(noProdRefMessage(error)).toBe(
      `Tulis couldn't find the prod branch "main". It tried origin/main and main. Fetch it with "git fetch origin main", or set prodBranch in .tulis/config.yaml.`,
    );
  });

  it("joins three refs with commas and 'and'", () => {
    const error = new NoProdRefError("dev", ["refs/a", "refs/heads/b", "c"]);
    expect(noProdRefMessage(error)).toContain("It tried refs/a, b and c.");
  });

  it("handles one ref and no refs", () => {
    expect(
      noProdRefMessage(new NoProdRefError("dev", ["refs/heads/dev"])),
    ).toContain("It tried dev.");
    expect(noProdRefMessage(new NoProdRefError("dev", []))).not.toContain(
      "It tried",
    );
  });

  it("makes the branch and refs safe", () => {
    const error = new NoProdRefError(HOSTILE, [
      `refs/heads/${HOSTILE}`,
      `refs/remotes/origin/${HOSTILE}`,
    ]);
    const text = noProdRefMessage(error);
    expect(text).toBe(
      `Tulis couldn't find the prod branch "${HOSTILE_SAFE}". It tried ${HOSTILE_SAFE} and origin/${HOSTILE_SAFE}. Fetch it with "git fetch origin ${HOSTILE_SAFE}", or set prodBranch in .tulis/config.yaml.`,
    );
  });
});

describe("gitMissingMessage", () => {
  it("returns the error's message", () => {
    const error = new GitSetupError("not-found", "Git is not installed.");
    expect(gitMissingMessage(error)).toBe("Git is not installed.");
  });

  it("makes the message safe and caps it at 500 characters", () => {
    const hostile = new GitSetupError("not-found", HOSTILE);
    expect(gitMissingMessage(hostile)).toBe(HOSTILE_SAFE);
    const long = new GitSetupError("not-found", "x".repeat(600));
    expect(gitMissingMessage(long)).toBe(`${"x".repeat(500)}...`);
  });
});

describe("teamFileMessage", () => {
  it("returns the error's multi-line message as is", () => {
    const error = new TeamFileUseError(".tulis/config.yaml", [
      { key: "include", line: 4, message: "Must be a list." },
    ]);
    expect(teamFileMessage(error)).toBe(
      "Could not use .tulis/config.yaml.\n  .tulis/config.yaml line 4: Must be a list.",
    );
  });
});

describe("unexpectedErrorMessage", () => {
  it("uses an Error's message, never its stack", () => {
    const text = unexpectedErrorMessage(new Error("boom"));
    expect(text).toBe("Tulis stopped because of an unexpected problem: boom");
    expect(text).not.toContain("at ");
  });

  it("uses String() for anything else", () => {
    expect(unexpectedErrorMessage("plain")).toBe(
      "Tulis stopped because of an unexpected problem: plain",
    );
    expect(unexpectedErrorMessage(42)).toContain(": 42");
    expect(unexpectedErrorMessage(undefined)).toContain(": undefined");
  });

  it("makes the message safe", () => {
    expect(unexpectedErrorMessage(new Error(HOSTILE))).toBe(
      `Tulis stopped because of an unexpected problem: ${HOSTILE_SAFE}`,
    );
    expect(unexpectedErrorMessage(HOSTILE)).toContain(HOSTILE_SAFE);
  });
});

describe("indexWarningMessage", () => {
  const P = "docs/a.md";

  it("words every kind and reason", () => {
    const expected = [
      `Skipped ${P}: it's a symbolic link, which Tulis doesn't follow.`,
      `Skipped ${P}: it's a git submodule, which Tulis doesn't read.`,
      `Skipped ${P}: its name isn't safe to use as a file path.`,
      `Skipped ${P}: git couldn't read its file name as UTF-8.`,
      `Skipped ${P}: it's 2.3 MB, over the 1 MB limit (maxFileSize in .tulis/config.yaml).`,
      `Skipped ${P}: its content isn't in this clone. A partial clone may not have downloaded it.`,
      `Skipped ${P}: it isn't valid MDX.`,
      `Skipped ${P}: its Markdown is nested too deeply to read safely.`,
      `Skipped ${P}: Tulis couldn't read it.`,
      `Skipped ${P}: it took too long to read. Tulis will try again next time.`,
      `Some results are missing for ${P}: the shape.title check failed on it.`,
      `Some results are missing for ${P}: the shape.title check returned 3 results Tulis couldn't use.`,
      `Some results are missing for ${P}: the shape.title check found 37 more results than Tulis keeps for one doc.`,
    ];
    const actual = warn(P, Math.round(2.3 * MB)).map((w) =>
      indexWarningMessage(w, MB),
    );
    expect(actual).toEqual(expected);
  });

  it("adds the position and parser message for invalid MDX", () => {
    const base = {
      kind: "skipped-doc",
      path: P,
      reason: "invalid-mdx",
    } as const;
    const full = indexWarningMessage(
      { ...base, message: "Unexpected token.", line: 12, column: 4 },
      MB,
    );
    expect(full).toBe(
      `Skipped ${P} (line 12, column 4): it isn't valid MDX. Unexpected token.`,
    );
    expect(
      indexWarningMessage(
        { ...base, message: undefined, line: 12, column: undefined },
        MB,
      ),
    ).toBe(`Skipped ${P} (line 12): it isn't valid MDX.`);
    expect(
      indexWarningMessage(
        { ...base, message: undefined, line: undefined, column: 4 },
        MB,
      ),
    ).toBe(`Skipped ${P} (column 4): it isn't valid MDX.`);
  });

  it("adds the message for a preparation error when given", () => {
    const text = indexWarningMessage(
      {
        kind: "skipped-doc",
        path: P,
        reason: "preparation-error",
        message: "Bad front matter.",
        line: undefined,
        column: undefined,
      },
      MB,
    );
    expect(text).toBe(
      `Skipped ${P}: Tulis couldn't read it. Bad front matter.`,
    );
  });

  it("pluralises extractor results", () => {
    const base = {
      kind: "extractor-problem",
      path: P,
      extractorId: "x",
    } as const;
    expect(
      indexWarningMessage({ ...base, problem: "bad-finding", count: 1 }, MB),
    ).toContain("returned 1 result Tulis");
    expect(
      indexWarningMessage({ ...base, problem: "too-many", count: 1 }, MB),
    ).toContain("found 1 more result than");
    expect(
      indexWarningMessage({ ...base, problem: "too-many", count: 1234 }, MB),
    ).toContain("found 1,234 more results than");
  });

  it("shows sizes in the right unit", () => {
    const text = indexWarningMessage(
      { kind: "too-large", path: P, size: 12800 },
      2048,
    );
    expect(text).toContain("it's 12.5 KB, over the 2 KB limit");
  });

  it("makes paths, ids and parser messages safe in every kind", () => {
    const all = [
      ...warn(HOSTILE, MB),
      {
        kind: "skipped-doc",
        path: HOSTILE,
        reason: "invalid-mdx",
        message: HOSTILE,
        line: 1,
        column: 1,
      },
      {
        kind: "skipped-doc",
        path: HOSTILE,
        reason: "preparation-error",
        message: HOSTILE,
        line: undefined,
        column: undefined,
      },
      {
        kind: "extractor-problem",
        path: "ok.md",
        extractorId: HOSTILE,
        problem: "threw",
        count: 1,
      },
    ] satisfies readonly IndexWarning[];
    for (const warning of all) {
      const text = indexWarningMessage(warning, MB);
      expect(hasUnsafeCharacter(text)).toBe(false);
      expect(text).toContain(HOSTILE_SAFE);
    }
  });

  it("cuts a long path at 300 characters", () => {
    const text = indexWarningMessage(
      { kind: "missing-blob", path: "p".repeat(400) },
      MB,
    );
    expect(text).toContain(`${"p".repeat(300)}...`);
    expect(text).not.toContain("p".repeat(301));
  });
});

describe("moreWarningsMessage", () => {
  it("pluralises and adds commas", () => {
    expect(moreWarningsMessage(1234)).toBe(
      "...and 1,234 more warnings not shown.",
    );
    expect(moreWarningsMessage(1)).toBe("...and 1 more warning not shown.");
  });
});

describe("unmatchedDisabledMessage", () => {
  it("names the id in double quotes", () => {
    expect(unmatchedDisabledMessage("ids")).toBe(
      `.tulis/variants.yaml switches off a group that doesn't exist: "ids". Check the id against the seeded list.`,
    );
  });

  it("makes the id safe", () => {
    expect(unmatchedDisabledMessage(HOSTILE)).toContain(`"${HOSTILE_SAFE}"`);
  });
});

describe("progressMessage", () => {
  it("shows done and total with commas", () => {
    expect(progressMessage({ done: 240, total: 1727 })).toBe(
      "Reading docs 240 / 1,727",
    );
    expect(progressMessage({ done: 0, total: 0 })).toBe("Reading docs 0 / 0");
  });
});

describe("indexSummaryMessage", () => {
  it("summarises the run", () => {
    expect(
      indexSummaryMessage({
        prod: PROD,
        prodAge: "3 days ago",
        stats: STATS,
        elapsedMs: 11300,
      }),
    ).toBe(
      "Indexed 1,727 docs from origin/main at 9f2c1e4 (prod as of 3 days ago) in 11.3 s: 1,716 read, 7 reused from the cache, 1 too large, 1 missing, 2 with the same content as another doc. 3 of these docs were skipped.",
    );
  });

  it("matches the GitLab numbers", () => {
    const text = indexSummaryMessage({
      prod: PROD,
      prodAge: "3 days ago",
      stats: {
        docs: 3159,
        blobs: 3156,
        fromCache: 0,
        analysed: 3155,
        skipped: 0,
        nonEnglish: 0,
        tooLarge: 1,
        missing: 0,
        sameContent: 3,
      },
      elapsedMs: 46700,
    });
    expect(text).toBe(
      "Indexed 3,159 docs from origin/main at 9f2c1e4 (prod as of 3 days ago) in 46.7 s: 3,155 read, 0 reused from the cache, 1 too large, 3 with the same content as another doc.",
    );
  });

  it("says one doc was skipped, and many were", () => {
    const base = { prod: PROD, prodAge: "today", elapsedMs: 0 };
    const stats = { ...STATS, tooLarge: 0, missing: 0, sameContent: 0 };
    expect(
      indexSummaryMessage({ ...base, stats: { ...stats, skipped: 1 } }),
    ).toMatch(/cache\. 1 of these docs was skipped\.$/);
    expect(
      indexSummaryMessage({ ...base, stats: { ...stats, skipped: 1200 } }),
    ).toMatch(/cache\. 1,200 of these docs were skipped\.$/);
  });

  it("shows only read and reused when there is nothing else", () => {
    const text = indexSummaryMessage({
      prod: PROD,
      prodAge: "today",
      stats: {
        ...STATS,
        tooLarge: 0,
        missing: 0,
        sameContent: 0,
        skipped: 0,
      },
      elapsedMs: 0,
    });
    expect(text.endsWith(": 1,716 read, 7 reused from the cache.")).toBe(true);
  });

  it("uses the singular for one doc and a short local ref", () => {
    const text = indexSummaryMessage({
      prod: { ...PROD, ref: "refs/heads/main", source: "local" },
      prodAge: "today",
      stats: {
        ...STATS,
        docs: 1,
        analysed: 1,
        fromCache: 0,
        skipped: 0,
        tooLarge: 0,
        missing: 0,
        sameContent: 0,
      },
      elapsedMs: 40,
    });
    expect(text).toBe(
      "Indexed 1 doc from main at 9f2c1e4 (prod as of today) in 0.0 s: 1 read, 0 reused from the cache.",
    );
  });

  it("makes the ref safe", () => {
    const text = indexSummaryMessage({
      prod: { ...PROD, ref: `refs/heads/${HOSTILE}` },
      prodAge: "today",
      stats: STATS,
      elapsedMs: 0,
    });
    expect(text).toContain(`from ${HOSTILE_SAFE} at`);
  });

  it("makes the commit safe", () => {
    const text = indexSummaryMessage({
      prod: { ...PROD, commit: `${ESC}[31m\nabcdef` },
      prodAge: "today",
      stats: STATS,
      elapsedMs: 0,
    });
    expect(text).toContain("at ?[31m?a (prod");
  });
});

describe("refreshMessage", () => {
  it("says nothing when unchanged", () => {
    expect(refreshMessage("unchanged", STATS)).toBeUndefined();
  });

  it("describes an incremental update", () => {
    expect(
      refreshMessage("incremental", {
        ...STATS,
        analysed: 20,
        fromCache: 1707,
      }),
    ).toBe("Updated the index: 20 docs read, 1,707 reused from the cache.");
  });

  it("describes a full build", () => {
    expect(refreshMessage("full", STATS)).toBe(
      "Built the index: 1,716 docs read, 7 reused from the cache.",
    );
    expect(refreshMessage("full", { ...STATS, analysed: 1 })).toContain(
      "1 doc read,",
    );
  });
});

describe("cacheRebuiltMessage", () => {
  it("is a fixed sentence", () => {
    expect(cacheRebuiltMessage()).toBe(
      "Tulis started a new cache, so every doc is read this time.",
    );
  });
});

describe("prunedMessage", () => {
  it("says nothing when every count is 0", () => {
    expect(
      prunedMessage({ manifests: 0, savedIndexes: 0, blobs: 0 }),
    ).toBeUndefined();
  });

  it("sums the three counts", () => {
    expect(prunedMessage({ manifests: 2, savedIndexes: 3, blobs: 7 })).toBe(
      "Cleaned up 12 old cache files.",
    );
    expect(prunedMessage({ manifests: 0, savedIndexes: 0, blobs: 1 })).toBe(
      "Cleaned up 1 old cache file.",
    );
    expect(prunedMessage({ manifests: 0, savedIndexes: 0, blobs: 1500 })).toBe(
      "Cleaned up 1,500 old cache files.",
    );
  });
});

describe("reportSummaryMessage", () => {
  it("counts conventions and dimensions with no clear convention", () => {
    const dimensions = [
      ...Array.from({ length: 4 }, (_, i) =>
        dimension(`d${String(i)}`, "no-clear-convention"),
      ),
      dimension("e", "convention"),
      dimension("f", "too-few-docs"),
    ];
    expect(
      reportSummaryMessage({
        report: makeReport(23, dimensions),
        prodAge: "3 days ago",
        elapsedMs: 600,
      }),
    ).toBe(
      "Report from 1,727 docs at origin/main (9f2c1e4, prod as of 3 days ago) in 0.6 s: 23 conventions, 4 with no clear convention.",
    );
  });

  it("uses the singular and handles zero", () => {
    const text = reportSummaryMessage({
      report: makeReport(1, [], 1),
      prodAge: "today",
      elapsedMs: 0,
    });
    expect(text).toBe(
      "Report from 1 doc at origin/main (9f2c1e4, prod as of today) in 0.0 s: 1 convention, 0 with no clear convention.",
    );
  });

  it("makes the ref and commit safe", () => {
    const base = makeReport(0, []);
    const report: HouseStyleReport = {
      ...base,
      prod: {
        branch: "main",
        ref: `refs/heads/${HOSTILE}`,
        commit: `${ESC}[31m\nabcdef`,
        committedAt: "2026-11-26T10:00:00Z",
      },
    };
    const text = reportSummaryMessage({
      report,
      prodAge: "today",
      elapsedMs: 0,
    });
    expect(text).toContain(`at ${HOSTILE_SAFE} (?[31m?a, prod`);
  });
});

describe("missingFolderMessage", () => {
  it("is a fixed sentence", () => {
    expect(missingFolderMessage()).toBe(
      "Tulis can't open the current folder. It may have been moved or deleted.",
    );
  });
});

describe("check messages", () => {
  it("words each file problem", () => {
    expect(checkFileErrorMessage("missing", "docs/a.md")).toBe(
      "Tulis can't find docs/a.md. Check the file name and try again.",
    );
    expect(checkFileErrorMessage("not-a-file", "docs")).toBe(
      "docs isn't a file. Give Tulis one Markdown page to check, for example docs/index.md.",
    );
    expect(checkFileErrorMessage("link", "docs/a.md")).toBe(
      "docs/a.md is a link, or is inside a linked folder. Tulis only checks real files, so give it the path of the file itself.",
    );
    expect(checkFileErrorMessage("outside-repo", "../a.md")).toBe(
      "../a.md is outside this git repo, so Tulis can't check it against your house style.",
    );
    expect(checkFileErrorMessage("bad-name", "a.md")).toBe(
      "Tulis can't check a.md: its name has characters Tulis doesn't accept.",
    );
  });

  it("maps a CheckFileError through errorMessage", () => {
    expect(errorMessage(new CheckFileError("missing", "x.md"))).toBe(
      "Tulis can't find x.md. Check the file name and try again.",
    );
  });

  it("keeps a long argument to 300 characters, then three dots", () => {
    const message = checkFileErrorMessage("missing", "a".repeat(400));
    expect(message).toContain(`${"a".repeat(300)}...`);
    expect(message).not.toContain("a".repeat(301));
  });

  it("makes the argument safe", () => {
    const message = checkFileErrorMessage(
      "missing",
      `a${ESC}[31m${String.fromCodePoint(0x202e)}b`,
    );
    expect(message).toContain("a?[31m?b");
    expect(message).not.toContain(ESC);
  });

  it("names checks: terms get a Wording prefix", () => {
    expect(plainCheckName("term.sign-in")).toBe("Wording: Sign in");
    expect(plainCheckName("term.sign-in.verb")).toBe("Wording: Sign in (verb)");
    expect(plainCheckName("heading.case.h1")).toBe("Page title case");
  });

  it("lists each observation line once, in order", () => {
    const at = (line: number): Observation => ({
      dimension: "d",
      value: "v",
      range: { start: 0, end: 1 },
      line,
      text: "t",
    });
    expect(observationLines([at(5), at(2), at(5), at(9)])).toEqual([5, 2, 9]);
  });

  it("says nothing about the doc type when the page has none", () => {
    const verdict: CheckVerdict = {
      dimension: "term.a",
      scope: { kind: "repo", reason: "doc-type-not-in-prod" },
      decision: {
        dimension: "term.a",
        status: "convention",
        winner: "a",
        totalObservations: 3,
        docs: 3,
        values: [
          {
            value: "a",
            observations: 3,
            docs: 3,
            share: 1,
            evidence: [],
            spelling: undefined,
          },
        ],
        otherValues: 0,
        otherObservations: 0,
      },
    };
    expect(checkWhyMessages(verdict, "a", undefined, "main")).toEqual([
      "   Why:          Used in 3 of the 3 docs where this comes up.",
    ]);
  });

  it("words a check with one value and a check with none", () => {
    const check = (values: number): UndecidedCheck => ({
      verdict: {
        dimension: "heading.case.h1",
        scope: { kind: "repo", reason: "no-doc-type" },
        decision: {
          dimension: "heading.case.h1",
          status: "no-clear-convention",
          winner: undefined,
          totalObservations: 1,
          docs: 1,
          values: Array.from({ length: values }, () => ({
            value: "title",
            observations: 1,
            docs: 1,
            share: 1,
            evidence: [],
            spelling: undefined,
          })),
          otherValues: 0,
          otherObservations: 0,
        },
      },
      observations: [],
    });
    expect(notJudgedMessage(check(1))).toBe(
      "   Page title case: 1 doc uses Title case.",
    );
    expect(notJudgedMessage(check(0))).toBe(
      "   Page title case: Tulis found no clear style.",
    );
  });
});
