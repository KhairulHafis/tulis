import { describe, expect, it } from "vitest";
import {
  MAX_SAVED_LISTING_WARNINGS,
  parseSavedIndex,
  savedIndexData,
  type SavedIndex,
} from "./saved-index.js";

const HASH = "cd".repeat(32);
const BLOB = "2".repeat(40);

const GOOD: SavedIndex = {
  settingsHash: HASH,
  docs: [
    {
      path: "docs/a.md",
      blobId: BLOB,
      syntax: "markdown",
      outcome: "analysed",
      docType: { from: "rule", type: "cli", rule: 0 },
    },
    {
      path: "docs/b.md",
      blobId: BLOB,
      syntax: "mdx",
      outcome: "skipped",
      docType: undefined,
    },
  ],
  properNouns: ["alpha", "beta"],
  properNounForms: new Map([["alpha", "Alpha"]]),
  counts: {
    repo: {
      docs: 1,
      dimensions: new Map([
        ["d1", new Map([["v1", { observations: 2, docs: 1 }]])],
        ["d2", new Map()],
      ]),
      dimensionDocs: new Map([
        ["d1", 1],
        ["d2", 1],
      ]),
    },
    docTypes: new Map([
      [
        "cli",
        {
          docs: 1,
          dimensions: new Map(),
          dimensionDocs: new Map(),
          assignedBy: { frontmatter: 0, folder: 0, rules: new Map([[0, 1]]) },
        },
      ],
    ]),
    untypedDocs: 0,
  },
  stats: {
    docs: 2,
    blobs: 1,
    fromCache: 0,
    analysed: 1,
    skipped: 1,
    nonEnglish: 0,
    tooLarge: 0,
    missing: 0,
    sameContent: 0,
  },
  warnings: [
    {
      kind: "skipped-doc",
      path: "docs/b.md",
      reason: "invalid-mdx",
      message: "m",
      line: 1,
      column: 1,
    },
  ],
  moreWarnings: 0,
  listingWarnings: [{ kind: "undecodable-name", path: "x" }],
};

/** A fresh deep copy of the good data, as plain JSON, for a test to damage. */
function good(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(savedIndexData(GOOD))) as Record<
    string,
    unknown
  >;
}

function set(
  data: Record<string, unknown>,
  path: (string | number)[],
  value: unknown,
): void {
  let node: unknown = data;
  for (const key of path.slice(0, -1)) {
    node = (node as Record<string | number, unknown>)[key];
  }
  const last = path.at(-1);
  if (last === undefined) throw new Error("empty path");
  (node as Record<string | number, unknown>)[last] = value;
}

function refused(path: (string | number)[], value: unknown): void {
  const data = good();
  set(data, path, value);
  expect(parseSavedIndex(data)).toBeUndefined();
}

describe("parseSavedIndex control", () => {
  it("accepts the good data", () => {
    expect(parseSavedIndex(good())).toEqual(GOOD);
  });
});

describe("top level", () => {
  it("refuses a wrong version", () => {
    refused(["version"], 1);
    refused(["version"], 3);
    refused(["version"], "2");
    refused(["version"], undefined);
  });

  it("refuses a bad settings hash", () => {
    refused(["settingsHash"], "AB".repeat(32));
    refused(["settingsHash"], "ab".repeat(31));
    refused(["settingsHash"], `${"ab".repeat(32)}\n`);
    refused(["settingsHash"], 5);
  });

  it("refuses non-objects at the top", () => {
    for (const value of [null, undefined, 1, "x", [], [good()]]) {
      expect(parseSavedIndex(value)).toBeUndefined();
    }
  });

  it("refuses an extra or a missing top key", () => {
    const extra = good();
    extra["more"] = 1;
    expect(parseSavedIndex(extra)).toBeUndefined();
    const missing = good();
    delete missing["moreWarnings"];
    expect(parseSavedIndex(missing)).toBeUndefined();
  });

  it("refuses an object with a strange prototype", () => {
    const data = Object.assign(
      Object.create({ inherited: 1 }) as object,
      good(),
    );
    expect(parseSavedIndex(data)).toBeUndefined();
  });
});

describe("docs", () => {
  it("refuses bad paths", () => {
    for (const path of [
      "",
      "/abs.md",
      "a/../b.md",
      "a\\b.md",
      ".git/x.md",
      "a//b.md",
      "a\0.md",
      7,
    ]) {
      refused(["docs", 0, "path"], path);
    }
  });

  it("refuses bad blob IDs", () => {
    for (const id of ["abc", "G".repeat(40), "2".repeat(41), 5, null]) {
      refused(["docs", 0, "blobId"], id);
    }
  });

  it("refuses blob IDs of mixed length", () => {
    refused(["docs", 1, "blobId"], "2".repeat(64));
  });

  it("refuses an unknown outcome or syntax", () => {
    refused(["docs", 1, "outcome"], "done");
    refused(["docs", 0, "outcome"], "done");
    refused(["docs", 0, "syntax"], "rst");
    refused(["docs", 0, "outcome"], undefined);
  });

  it("refuses a docType on a doc that is not analysed", () => {
    refused(["docs", 1, "docType"], { from: "none" });
  });

  it("refuses a missing docType on an analysed doc", () => {
    refused(["docs", 0, "docType"], null);
  });

  it("refuses bad doc types", () => {
    refused(["docs", 0, "docType"], { from: "other", type: "x" });
    refused(["docs", 0, "docType"], { from: "rule", type: "x" });
    refused(["docs", 0, "docType"], { from: "rule", type: "x", rule: -1 });
    refused(["docs", 0, "docType"], { from: "rule", type: "x", rule: 1.5 });
    refused(["docs", 0, "docType"], { from: "folder", type: 1 });
    refused(["docs", 0, "docType"], { from: "folder" });
    refused(["docs", 0, "docType"], { from: "none", type: "x" });
    refused(["docs", 0, "docType"], "none");
    refused(["docs", 0, "docType"], [1]);
  });

  it("refuses extra or missing doc keys and non-objects", () => {
    refused(["docs", 0, "extra"], 1);
    const data = good();
    delete (data["docs"] as Record<string, unknown>[])[0]?.["path"];
    expect(parseSavedIndex(data)).toBeUndefined();
    refused(["docs", 0], null);
    refused(["docs", 0], "x");
    refused(["docs"], {});
  });
});

describe("numbers", () => {
  const places: (string | number)[][] = [
    ["stats", "docs"],
    ["stats", "missing"],
    ["stats", "sameContent"],
    ["moreWarnings"],
    ["counts", "untypedDocs"],
    ["counts", "repo", "docs"],
    ["counts", "repo", "dimensions", 0, 1, 0, 1, "observations"],
    ["counts", "repo", "dimensions", 0, 1, 0, 1, "docs"],
    ["counts", "docTypes", 0, 1, "docs"],
    ["counts", "docTypes", 0, 1, "assignedBy", "frontmatter"],
    ["counts", "docTypes", 0, 1, "assignedBy", "folder"],
    ["counts", "docTypes", 0, 1, "assignedBy", "rules", 0, 0],
    ["counts", "docTypes", 0, 1, "assignedBy", "rules", 0, 1],
    ["warnings", 0, "line"],
    ["warnings", 0, "column"],
  ];

  it("refuses negative, fractional, string and unsafe numbers", () => {
    for (const place of places) {
      for (const bad of [-1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1, null]) {
        // null is allowed for line and column only
        if (
          bad === null &&
          place.at(-1) !== undefined &&
          ["line", "column"].includes(String(place.at(-1)))
        )
          continue;
        refused(place, bad);
      }
    }
  });

  it("refuses a bad size or count in a warning", () => {
    const data = good();
    set(data, ["warnings"], [{ kind: "too-large", path: "a.md", size: -1 }]);
    expect(parseSavedIndex(data)).toBeUndefined();
    set(
      data,
      ["warnings"],
      [
        {
          kind: "extractor-problem",
          path: "a",
          extractorId: "e",
          problem: "threw",
          count: 0.5,
        },
      ],
    );
    expect(parseSavedIndex(data)).toBeUndefined();
  });
});

describe("strings", () => {
  const long = "x".repeat(10_001);
  const edge = "x".repeat(10_000);

  it("refuses a string of 10,001 characters everywhere", () => {
    const places: (string | number)[][] = [
      ["properNouns", 0],
      ["counts", "repo", "dimensions", 0, 0],
      ["counts", "repo", "dimensions", 0, 1, 0, 0],
      ["counts", "docTypes", 0, 0],
      ["docs", 0, "docType", "type"],
      ["warnings", 0, "message"],
      ["warnings", 0, "path"],
      ["listingWarnings", 0, "path"],
    ];
    for (const place of places) refused(place, long);
    const data = good();
    set(
      data,
      ["warnings"],
      [
        {
          kind: "extractor-problem",
          path: "a",
          extractorId: long,
          problem: "threw",
          count: 1,
        },
      ],
    );
    expect(parseSavedIndex(data)).toBeUndefined();
  });

  it("accepts a string of exactly 10,000 characters", () => {
    const data = good();
    set(data, ["warnings", 0, "message"], edge);
    expect(parseSavedIndex(data)).toBeDefined();
  });
});

describe("proper nouns", () => {
  it("refuses unsorted nouns", () => {
    refused(["properNouns"], ["beta", "alpha"]);
  });
  it("refuses duplicate nouns", () => {
    refused(["properNouns"], ["alpha", "alpha"]);
  });
  it("sorts by code unit, not by locale", () => {
    const data = good();
    set(data, ["properNouns"], ["B", "a"]);
    expect(parseSavedIndex(data)?.properNouns).toEqual(["B", "a"]);
    refused(["properNouns"], ["a", "B"]);
  });
  it("refuses a non-string noun or a non-list", () => {
    refused(["properNouns"], [1]);
    refused(["properNouns"], "alpha");
  });
});

describe("properNounForms", () => {
  const place = ["properNounForms"];

  it("accepts sorted forms that are not in properNouns", () => {
    const data = good();
    set(data, place, [
      ["alpha", "Alpha"],
      ["ssh", "SSH"],
    ]);
    expect(parseSavedIndex(data)).toBeDefined();
  });

  it("refuses unsorted and repeated keys", () => {
    refused(place, [
      ["ssh", "SSH"],
      ["alpha", "Alpha"],
    ]);
    refused(place, [
      ["ssh", "SSH"],
      ["ssh", "SSH"],
    ]);
  });

  it("refuses a form that does not map back to its key", () => {
    refused(place, [["ssh", "Ssl"]]);
  });

  it("refuses an empty, too long or non-string form or key", () => {
    refused(place, [["ssh", ""]]);
    refused(place, [["", ""]]);
    const long = "S" + "s".repeat(100);
    refused(place, [[long.toLowerCase(), long]]);
    refused(place, [["ssh", 5]]);
    refused(place, [[5, "SSH"]]);
  });

  it("refuses a control character in the form", () => {
    refused(place, [["ssh", "SSH\n"]]);
    // The key matches the form, so only the control character check refuses it.
    refused(place, [["ssh\n", "SSH\n"]]);
  });

  it("refuses more than MAX_PROPER_NOUNS entries", () => {
    const entries = Array.from({ length: 10_001 }, (_, i) => {
      const key = "k" + String(i).padStart(6, "0");
      return [key, key];
    });
    refused(place, entries);
    const data = good();
    set(data, place, entries.slice(0, 10_000));
    expect(parseSavedIndex(data)).toBeDefined();
  });

  it("refuses a wrong shape", () => {
    refused(place, { ssh: "SSH" });
    refused(place, [["ssh"]]);
    refused(place, [["ssh", "SSH", 1]]);
    const data = good();
    delete data["properNounForms"];
    expect(parseSavedIndex(data)).toBeUndefined();
  });
});

describe("dimensionDocs", () => {
  const places: (string | number)[][] = [
    ["counts", "repo", "dimensionDocs"],
    ["counts", "docTypes", 0, 1, "dimensionDocs"],
  ];

  it("accepts a sorted map of positive integers", () => {
    const data = good();
    set(
      data,
      ["counts", "repo", "dimensionDocs"],
      [
        ["d1", 1],
        ["d2", 1],
      ],
    );
    expect(parseSavedIndex(data)).toBeDefined();
  });

  it("refuses an unsorted map", () => {
    refused(places[0] ?? [], [
      ["d2", 1],
      ["d1", 1],
    ]);
  });

  it("refuses zero, negative, fractional and unsafe counts", () => {
    for (const bad of [0, -1, 1.5, "1", null, Number.MAX_SAFE_INTEGER + 1]) {
      refused(places[0] ?? [], [
        ["d1", bad],
        ["d2", 1],
      ]);
    }
  });

  it("refuses a count above the docs of the scope", () => {
    refused(places[0] ?? [], [
      ["d1", 2],
      ["d2", 1],
    ]);
  });

  it("refuses an extra key, a missing key and a duplicate key", () => {
    refused(places[0] ?? [], [
      ["d1", 1],
      ["d2", 1],
      ["d3", 1],
    ]);
    refused(places[0] ?? [], [["d1", 1]]);
    refused(places[0] ?? [], [
      ["d1", 1],
      ["d1", 1],
    ]);
    // The right number of keys, but one is not a dimension of the scope.
    refused(places[0] ?? [], [
      ["d1", 1],
      ["d3", 1],
    ]);
  });

  it("refuses a doc type scope with an extra key", () => {
    refused(places[1] ?? [], [["d1", 1]]);
  });

  it("refuses a wrong shape or a missing field", () => {
    refused(places[0] ?? [], { d1: 1, d2: 1 });
    refused(places[0] ?? [], [["d1"], ["d2", 1]]);
    refused(places[0] ?? [], [
      ["d1", 1, 1],
      ["d2", 1],
    ]);
    const data = good();
    const repo = (data["counts"] as Record<string, Record<string, unknown>>)[
      "repo"
    ];
    if (repo === undefined) throw new Error("no repo");
    delete repo["dimensionDocs"];
    expect(parseSavedIndex(data)).toBeUndefined();
  });
});

describe("counts", () => {
  it("refuses a duplicate dimension", () => {
    const data = good();
    set(
      data,
      ["counts", "repo", "dimensions"],
      [
        ["d", []],
        ["d", []],
      ],
    );
    expect(parseSavedIndex(data)).toBeUndefined();
  });
  it("refuses a duplicate value key", () => {
    const data = good();
    const one = { observations: 1, docs: 1 };
    set(
      data,
      ["counts", "repo", "dimensions"],
      [
        [
          "d",
          [
            ["v", one],
            ["v", one],
          ],
        ],
      ],
    );
    expect(parseSavedIndex(data)).toBeUndefined();
  });
  it("refuses a duplicate doc type or rule key", () => {
    const data = good();
    const entry = (good()["counts"] as { docTypes: unknown[] }).docTypes[0];
    set(data, ["counts", "docTypes"], [entry, entry]);
    expect(parseSavedIndex(data)).toBeUndefined();
    refused(
      ["counts", "docTypes", 0, 1, "assignedBy", "rules"],
      [
        [0, 1],
        [0, 2],
      ],
    );
  });
  it("refuses rule keys that are not non-negative integers", () => {
    for (const key of [-1, 0.5, "0"]) {
      refused(["counts", "docTypes", 0, 1, "assignedBy", "rules"], [[key, 1]]);
    }
  });
  it("refuses pairs of the wrong shape", () => {
    refused(["counts", "repo", "dimensions"], [["d"]]);
    refused(["counts", "repo", "dimensions"], [["d", [], 1]]);
    refused(["counts", "repo", "dimensions"], [{ d: [] }]);
    refused(["counts", "docTypes"], "x");
  });
  it("refuses extra or missing keys and non-objects", () => {
    refused(["counts", "extra"], 1);
    refused(["counts", "repo", "extra"], 1);
    refused(["counts", "repo"], null);
    refused(["counts", "docTypes", 0, 1, "assignedBy"], []);
    refused(["counts", "docTypes", 0, 1, "assignedBy", "extra"], 1);
    refused(["stats", "extra"], 1);
    refused(["stats"], []);
    const data = good();
    delete (data["stats"] as Record<string, unknown>)["blobs"];
    expect(parseSavedIndex(data)).toBeUndefined();
    refused(["counts", "repo", "dimensions", 0, 1, 0, 1], 3);
  });
});

describe("warnings", () => {
  const WARNING = { kind: "undecodable-name", path: "x" };

  it("refuses more than 1,000 warnings and accepts 1,000", () => {
    refused(
      ["warnings"],
      Array.from({ length: 1001 }, () => WARNING),
    );
    const data = good();
    set(
      data,
      ["warnings"],
      Array.from({ length: 1000 }, () => WARNING),
    );
    expect(parseSavedIndex(data)).toBeDefined();
  });

  it("refuses more than 10,000 listing warnings and accepts 10,000", () => {
    refused(
      ["listingWarnings"],
      Array.from({ length: MAX_SAVED_LISTING_WARNINGS + 1 }, () => WARNING),
    );
    const data = good();
    set(
      data,
      ["listingWarnings"],
      Array.from({ length: MAX_SAVED_LISTING_WARNINGS }, () => WARNING),
    );
    expect(parseSavedIndex(data)).toBeDefined();
  });

  it("refuses an unknown warning kind", () => {
    refused(["warnings", 0, "kind"], "mystery");
    refused(["warnings"], [{ kind: "mystery", path: "x" }]);
    refused(["listingWarnings"], [{ kind: "too-large", path: "x", size: 1 }]);
    refused(["listingWarnings"], [{ kind: "mystery", path: "x" }]);
  });

  it("refuses unknown reasons and problem kinds", () => {
    refused(["warnings", 0, "reason"], "non-english");
    refused(["warnings", 0, "reason"], "other");
    refused(
      ["listingWarnings"],
      [{ kind: "skipped-entry", path: "x", reason: "other" }],
    );
    refused(
      ["warnings"],
      [
        {
          kind: "extractor-problem",
          path: "a",
          extractorId: "e",
          problem: "boom",
          count: 1,
        },
      ],
    );
  });

  it("refuses extra or missing warning keys and non-objects", () => {
    refused(["warnings", 0, "extra"], 1);
    refused(["warnings", 0, "message"], undefined);
    refused(["warnings", 0], null);
    refused(["warnings", 0], 5);
    refused(["listingWarnings", 0, "extra"], 1);
    refused(["listingWarnings", 0], []);
    refused(["warnings"], {});
    refused(["listingWarnings"], {});
    refused(["listingWarnings"], undefined);
  });
});

describe("savedIndexData", () => {
  it("throws for more than 10,000 listing warnings", () => {
    const many = Array.from(
      { length: MAX_SAVED_LISTING_WARNINGS + 1 },
      () => ({ kind: "undecodable-name", path: "x" }) as const,
    );
    expect(() => savedIndexData({ ...GOOD, listingWarnings: many })).toThrow(
      Error,
    );
  });

  it("throws for a bad value without echoing it", () => {
    const secret = "SECRET-DOC-TEXT";
    try {
      savedIndexData({ ...GOOD, properNouns: ["b", secret, "a"] });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain(secret);
    }
  });

  it("never holds undefined", () => {
    const text = JSON.stringify(savedIndexData(GOOD));
    expect(JSON.parse(text)).toEqual(savedIndexData(GOOD));
  });
});
