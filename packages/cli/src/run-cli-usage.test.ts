import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runCli } from "./run-cli.js";
import { capture } from "./test-support.js";

function packageVersion(): string {
  const parsed: unknown = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  if (
    typeof parsed === "object" &&
    parsed !== null &&
    "version" in parsed &&
    typeof parsed.version === "string"
  ) {
    return parsed.version;
  }
  throw new Error("no version");
}

// These never reach git, so any folder works.
const HERE = process.cwd();

describe("usage errors", () => {
  const cases: readonly (readonly [string, readonly string[], string])[] = [
    ["an unknown command", ["frobnicate"], "unknown command"],
    ["an unknown option", ["index", "--nope"], "unknown option"],
    ["a bad --format value", ["report", "--format", "html"], "html"],
    ["an extra argument", ["index", "extra"], "extra"],
    ["an unknown top-level option", ["--nope"], "unknown option"],
  ];

  it.each(cases)("%s exits 2 with stdout empty", async (_name, args, text) => {
    const run = capture(HERE);
    expect(await runCli(args, run.io)).toBe(2);
    expect(run.stdout()).toBe("");
    expect(run.stderr()).toContain(text);
  });

  it("shows help on stderr and exits 2 with no command", async () => {
    const run = capture(HERE);
    expect(await runCli([], run.io)).toBe(2);
    expect(run.stdout()).toBe("");
    expect(run.stderr()).toContain("Usage: tulis");
    expect(run.stderr()).toContain(
      "Rebuild the index of your prod branch's docs.",
    );
  });
});

describe("help and version", () => {
  it.each([["--help"], ["-h"]])("%s prints help on stdout", async (flag) => {
    const run = capture(HERE);
    expect(await runCli([flag], run.io)).toBe(0);
    expect(run.stderr()).toBe("");
    expect(run.stdout()).toContain("Usage: tulis");
    expect(run.stdout()).toContain("Learns your docs' house style from git.");
    expect(run.stdout()).toContain("Print the house style report.");
  });

  it("describes the report format option", async () => {
    const run = capture(HERE);
    expect(await runCli(["report", "--help"], run.io)).toBe(0);
    expect(run.stdout()).toContain("Report format: markdown or json.");
  });

  it.each([["--version"], ["-V"]])(
    "%s prints the package version on stdout",
    async (flag) => {
      const run = capture(HERE);
      expect(await runCli([flag], run.io)).toBe(0);
      expect(run.stdout()).toBe(`${packageVersion()}\n`);
      expect(run.stderr()).toBe("");
    },
  );
});
