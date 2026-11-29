import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listFolder, removeFile } from "./safe-file.js";
import { SafePathError } from "./safe-path.js";

const isWindows = process.platform === "win32";
const dirs: string[] = [];

function makeDir(): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "tulis-rf-")));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function problemOf(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error instanceof SafePathError ? error.problem : error;
  }
  return "no error";
}

function makeOutside(): string {
  const outside = makeDir();
  writeFileSync(join(outside, "keep.txt"), "KEEP");
  return outside;
}

describe("removeFile", () => {
  it("removes a regular file and returns true", async () => {
    const dir = makeDir();
    mkdirSync(join(dir, "a"));
    writeFileSync(join(dir, "a", "f.json"), "x");
    writeFileSync(join(dir, "a", "g.json"), "x");
    expect(await removeFile(dir, ["a", "f.json"])).toBe(true);
    expect(readdirSync(join(dir, "a"))).toEqual(["g.json"]);
  });

  it("returns false for a missing file or a missing folder", async () => {
    const dir = makeDir();
    mkdirSync(join(dir, "a"));
    expect(await removeFile(dir, ["a", "nope.json"])).toBe(false);
    expect(await removeFile(dir, ["nope", "deeper", "f.json"])).toBe(false);
    expect(readdirSync(dir)).toEqual(["a"]);
  });

  it("refuses a file where a folder on the way should be", async () => {
    const dir = makeDir();
    writeFileSync(join(dir, "a"), "x");
    expect(await problemOf(() => removeFile(dir, ["a", "f.json"]))).toBe(
      "not-a-real-folder",
    );
    expect(existsSync(join(dir, "a"))).toBe(true);
  });

  it("removes a flag-like name as itself", async () => {
    const dir = makeDir();
    writeFileSync(join(dir, "--x.json"), "x");
    writeFileSync(join(dir, "x.json"), "x");
    expect(await removeFile(dir, ["--x.json"])).toBe(true);
    expect(readdirSync(dir)).toEqual(["x.json"]);
  });

  it.each([
    ["dot-dot", ["..", "x"]],
    ["empty segment", ["a", "", "x"]],
    ["empty path", []],
  ])("refuses a bad path (%s) before touching disk", async (_n, path) => {
    const missingRoot = join(makeDir(), "no-such-root");
    expect(await problemOf(() => removeFile(missingRoot, path))).toBe(
      "bad-name",
    );
  });

  it.skipIf(isWindows)(
    "refuses a link to a file inside, and keeps both",
    async () => {
      const dir = makeDir();
      writeFileSync(join(dir, "real.json"), "REAL");
      symlinkSync(join(dir, "real.json"), join(dir, "link.json"));
      expect(await problemOf(() => removeFile(dir, ["link.json"]))).toBe(
        "not-a-file",
      );
      expect(readFileSync(join(dir, "link.json"), "utf8")).toBe("REAL");
      expect(readdirSync(dir).sort()).toEqual(["link.json", "real.json"]);
    },
  );

  it.skipIf(isWindows)(
    "refuses a link to a file outside, and keeps both",
    async () => {
      const dir = makeDir();
      const outside = makeOutside();
      symlinkSync(join(outside, "keep.txt"), join(dir, "link.json"));
      expect(await problemOf(() => removeFile(dir, ["link.json"]))).toBe(
        "not-a-file",
      );
      expect(readdirSync(dir)).toEqual(["link.json"]);
      expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("KEEP");
    },
  );

  it("refuses a link to a folder as the folder on the way", async () => {
    const dir = makeDir();
    const outside = makeOutside();
    writeFileSync(join(outside, "f.json"), "OUT");
    symlinkSync(outside, join(dir, "a"), "junction");
    // Control: reading through the link reaches the outside file.
    expect(readFileSync(join(dir, "a", "f.json"), "utf8")).toBe("OUT");
    expect(await problemOf(() => removeFile(dir, ["a", "f.json"]))).toBe(
      "not-a-real-folder",
    );
    expect(readdirSync(outside).sort()).toEqual(["f.json", "keep.txt"]);
  });

  it("refuses a folder as the target and leaves it", async () => {
    const dir = makeDir();
    mkdirSync(join(dir, "a", "sub"), { recursive: true });
    writeFileSync(join(dir, "a", "sub", "f"), "x");
    expect(await problemOf(() => removeFile(dir, ["a", "sub"]))).toBe(
      "not-a-file",
    );
    expect(existsSync(join(dir, "a", "sub", "f"))).toBe(true);
  });

  it("refuses a link to a folder as the target and leaves both", async () => {
    const dir = makeDir();
    const outside = makeOutside();
    symlinkSync(outside, join(dir, "l"), "junction");
    expect(await problemOf(() => removeFile(dir, ["l"]))).toBe("not-a-file");
    expect(readdirSync(outside)).toEqual(["keep.txt"]);
    expect(readdirSync(dir)).toEqual(["l"]);
  });
});

describe("listFolder", () => {
  it("lists names sorted by code unit", async () => {
    const dir = makeDir();
    mkdirSync(join(dir, "a"));
    for (const name of ["b.json", "C.json", "a.json", "_x", "--y", "z"]) {
      writeFileSync(join(dir, "a", name), "x");
    }
    mkdirSync(join(dir, "a", "sub"));
    expect(await listFolder(dir, ["a"])).toEqual([
      "--y",
      "C.json",
      "_x",
      "a.json",
      "b.json",
      "sub",
      "z",
    ]);
  });

  it("lists an empty folder as an empty array", async () => {
    const dir = makeDir();
    mkdirSync(join(dir, "a"));
    expect(await listFolder(dir, ["a"])).toEqual([]);
  });

  it("returns undefined when the folder or one on the way is missing", async () => {
    const dir = makeDir();
    expect(await listFolder(dir, ["nope"])).toBeUndefined();
    expect(await listFolder(dir, ["nope", "deeper"])).toBeUndefined();
  });

  it("refuses bad relative paths before touching disk", async () => {
    const missingRoot = join(makeDir(), "no-such-root");
    expect(await problemOf(() => listFolder(missingRoot, [".."]))).toBe(
      "bad-name",
    );
    expect(await problemOf(() => listFolder(missingRoot, ["a", ""]))).toBe(
      "bad-name",
    );
  });

  it("refuses a link at the last segment", async () => {
    const dir = makeDir();
    const outside = makeOutside();
    symlinkSync(outside, join(dir, "a"), "junction");
    // Control: a plain listing through the link shows the outside file.
    expect(readdirSync(join(dir, "a"))).toEqual(["keep.txt"]);
    expect(await problemOf(() => listFolder(dir, ["a"]))).toBe(
      "not-a-real-folder",
    );
  });

  it("refuses a link on the way", async () => {
    const dir = makeDir();
    const outside = makeOutside();
    mkdirSync(join(outside, "inner"));
    symlinkSync(outside, join(dir, "a"), "junction");
    expect(await problemOf(() => listFolder(dir, ["a", "inner"]))).toBe(
      "not-a-real-folder",
    );
  });

  it("refuses a file at the path", async () => {
    const dir = makeDir();
    writeFileSync(join(dir, "a"), "x");
    expect(await problemOf(() => listFolder(dir, ["a"]))).toBe(
      "not-a-real-folder",
    );
  });
});
