import {
  mkdirSync,
  mkdtempSync,
  openSync,
  closeSync,
  ftruncateSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ReviewFileError,
  readReviewText,
  writeReviewText,
} from "./review-file-io.js";
import { MAX_REVIEW_BYTES } from "./review-types.js";

const isWindows = process.platform === "win32";
const folders: string[] = [];

function makeFolder(): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "tulis-revsec-")));
  folders.push(dir);
  return dir;
}

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

async function reasonOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ReviewFileError) {
      return error.reason;
    }
    throw error;
  }
  throw new Error("expected a ReviewFileError");
}

/** A file of `size` bytes without writing them all. */
function sparseFile(file: string, size: number): void {
  const fd = openSync(file, "w");
  try {
    ftruncateSync(fd, size);
  } finally {
    closeSync(fd);
  }
}

describe("readReviewText refusals", () => {
  it.skipIf(isWindows)(
    "refuses a link, and does not read the target",
    async () => {
      const dir = makeFolder();
      writeFileSync(join(dir, "secret.txt"), "SECRET\n");
      symlinkSync(join(dir, "secret.txt"), join(dir, "review.yaml"));
      expect(await reasonOf(readReviewText(join(dir, "review.yaml")))).toBe(
        "The review file is a link, so Tulis did not read it.",
      );
    },
  );

  it.skipIf(isWindows)("refuses a link that points nowhere", async () => {
    const dir = makeFolder();
    symlinkSync(join(dir, "gone"), join(dir, "review.yaml"));
    expect(await reasonOf(readReviewText(join(dir, "review.yaml")))).toContain(
      "is a link",
    );
  });

  it.skipIf(isWindows)("refuses a folder", async () => {
    const dir = makeFolder();
    mkdirSync(join(dir, "review.yaml"));
    expect(await reasonOf(readReviewText(join(dir, "review.yaml")))).toBe(
      "The review file is not a regular file, so Tulis did not read it.",
    );
  });

  it("refuses a file over the size limit and reads one at the limit", async () => {
    const dir = makeFolder();
    sparseFile(join(dir, "big.yaml"), MAX_REVIEW_BYTES + 1);
    expect(await reasonOf(readReviewText(join(dir, "big.yaml")))).toBe(
      "The review file is larger than 32 MB, so Tulis did not read it.",
    );
    sparseFile(join(dir, "edge.yaml"), MAX_REVIEW_BYTES);
    expect((await readReviewText(join(dir, "edge.yaml")))?.length).toBe(
      MAX_REVIEW_BYTES,
    );
  });

  it("refuses text that is not valid UTF-8", async () => {
    const dir = makeFolder();
    writeFileSync(join(dir, "bad.yaml"), Buffer.from([0x76, 0xff, 0xfe, 0x0a]));
    expect(await reasonOf(readReviewText(join(dir, "bad.yaml")))).toBe(
      "The review file is not valid UTF-8 text.",
    );
  });

  it("keeps a byte order mark in the text", async () => {
    const dir = makeFolder();
    const bom = String.fromCodePoint(0xfeff);
    writeFileSync(join(dir, "bom.yaml"), `${bom}version: 1\n`);
    expect(await readReviewText(join(dir, "bom.yaml"))).toBe(
      `${bom}version: 1\n`,
    );
  });

  it("never puts the path or file text in a reason", async () => {
    const dir = makeFolder();
    writeFileSync(join(dir, "bad.yaml"), Buffer.from([0xff]));
    expect(await reasonOf(readReviewText(join(dir, "bad.yaml")))).not.toContain(
      dir,
    );
  });
});

describe("writeReviewText refusals", () => {
  it.skipIf(isWindows)(
    "refuses a link and leaves the target alone",
    async () => {
      const dir = makeFolder();
      const target = join(dir, "target.txt");
      writeFileSync(target, "KEEP\n");
      symlinkSync(target, join(dir, "review.yaml"));
      expect(
        await reasonOf(writeReviewText(join(dir, "review.yaml"), "NEW\n")),
      ).toContain("nothing was written");
      expect(readFileSync(target, "utf8")).toBe("KEEP\n");
      expect(readdirSync(dir).sort()).toEqual(["review.yaml", "target.txt"]);
    },
  );

  it("refuses a folder in the target's place", async () => {
    const dir = makeFolder();
    mkdirSync(join(dir, "review.yaml"));
    expect(
      await reasonOf(writeReviewText(join(dir, "review.yaml"), "NEW\n")),
    ).toContain("nothing was written");
    expect(readdirSync(dir)).toEqual(["review.yaml"]);
  });

  it("does not create a missing folder", async () => {
    const dir = makeFolder();
    expect(
      await reasonOf(
        writeReviewText(join(dir, "nope", "review.yaml"), "NEW\n"),
      ),
    ).toBe(
      "The folder for the review file does not exist, so nothing was written.",
    );
    expect(readdirSync(dir)).toEqual([]);
  });

  it("refuses a text over the size limit and writes nothing", async () => {
    const dir = makeFolder();
    const reason = await reasonOf(
      writeReviewText(
        join(dir, "review.yaml"),
        "a".repeat(MAX_REVIEW_BYTES + 1),
      ),
    );
    expect(reason).toContain("so it was not written");
    expect(readdirSync(dir)).toEqual([]);
  });

  it.skipIf(isWindows)("leaves the old file when a write fails", async () => {
    const dir = makeFolder();
    writeFileSync(join(dir, "review.yaml"), "OLD\n");
    symlinkSync(join(dir, "review.yaml"), join(dir, "link.yaml"));
    await reasonOf(writeReviewText(join(dir, "link.yaml"), "NEW\n"));
    expect(readFileSync(join(dir, "review.yaml"), "utf8")).toBe("OLD\n");
  });
});

describe("paths that start with a dash", () => {
  it.skipIf(isWindows)("treats them as plain file names", async () => {
    const dir = makeFolder();
    const before = process.cwd();
    process.chdir(dir);
    try {
      await writeReviewText("-rf", "x\n");
      await writeReviewText("--output=evil", "y\n");
      expect(await readReviewText("-rf")).toBe("x\n");
    } finally {
      process.chdir(before);
    }
    expect(readdirSync(dir).sort()).toEqual(["--output=evil", "-rf"]);
    expect(statSync(join(dir, "-rf")).isFile()).toBe(true);
  });
});
