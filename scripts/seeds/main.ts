import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runSeedApply } from "./apply-review.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const reviewPath = process.argv[2];

if (reviewPath === undefined) {
  console.log("Usage: pnpm seeds:apply <review file>");
  process.exitCode = 1;
} else {
  try {
    process.exitCode = await runSeedApply({
      reviewPath,
      seedPath: join(root, "packages", "pena", "seeds", "variants.yaml"),
      out: console.log,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error(`Seed merge failed: ${message}`);
    process.exitCode = 1;
  }
}
