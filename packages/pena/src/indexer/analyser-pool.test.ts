import { describe, expect, it } from "vitest";
import type { DocAnalysis } from "./doc-analysis.js";
import { createAnalyserPool } from "./analyser-pool.js";
import type { DocAnalyser } from "./doc-analyser.js";

const RESULT: DocAnalysis = {
  kind: "skipped",
  syntax: "markdown",
  reason: "non-english",
  message: undefined,
  line: undefined,
  column: undefined,
};

interface Fake {
  readonly analyser: DocAnalyser;
  readonly texts: string[];
  readonly pending: (() => void)[];
  closed: number;
}

/** An analyser that answers a doc only when the test calls `pending.shift()()`. */
function fake(closeError?: Error): Fake {
  const texts: string[] = [];
  const pending: (() => void)[] = [];
  const state: Fake = {
    texts,
    pending,
    closed: 0,
    analyser: {
      analyse(text) {
        texts.push(text);
        return new Promise<DocAnalysis>((resolve) => {
          pending.push(() => {
            resolve(RESULT);
          });
        });
      },
      close() {
        state.closed += 1;
        return closeError === undefined
          ? Promise.resolve()
          : Promise.reject(closeError);
      },
    },
  };
  return state;
}

function poolOf(fakes: Fake[]) {
  let next = 0;
  return createAnalyserPool(fakes.length, () => {
    const made = fakes[next];
    next += 1;
    if (made === undefined) throw new Error("too many");
    return made.analyser;
  });
}

describe("createAnalyserPool", () => {
  it("sends each doc to the analyser with the fewest docs waiting", async () => {
    const fakes = [fake(), fake(), fake()];
    const pool = poolOf(fakes);
    const calls = ["a", "b", "c", "d"].map((text) =>
      pool.analyse(text, "markdown"),
    );
    // The first three spread out, the fourth goes to the first on a tie.
    expect(fakes.map((f) => f.texts)).toEqual([["a", "d"], ["b"], ["c"]]);
    // Finish the first analyser's docs; the next doc goes to it again.
    fakes[0]?.pending.shift()?.();
    fakes[0]?.pending.shift()?.();
    await calls[0];
    await calls[3];
    const fifth = pool.analyse("e", "markdown");
    const sixth = pool.analyse("f", "markdown");
    expect(fakes.map((f) => f.texts)).toEqual([
      ["a", "d", "e", "f"],
      ["b"],
      ["c"],
    ]);
    for (const f of fakes) {
      while (f.pending.length > 0) f.pending.shift()?.();
    }
    await Promise.all([...calls, fifth, sixth]);
  });

  it("counts a failed doc as finished", async () => {
    const broken = fake();
    const idle = fake();
    const failing: DocAnalyser = {
      analyse: () => Promise.reject(new Error("boom")),
      close: () => Promise.resolve(),
    };
    const pool = createAnalyserPool(
      2,
      (() => {
        const queue = [failing, idle.analyser];
        return () => queue.shift() ?? broken.analyser;
      })(),
    );
    await expect(pool.analyse("a", "markdown")).rejects.toThrow("boom");
    // The failed doc no longer counts, so the first analyser is chosen again.
    await expect(pool.analyse("b", "markdown")).rejects.toThrow("boom");
    expect(idle.texts).toEqual([]);
    await pool.close();
    expect(idle.closed).toBe(1);
  });

  it("closes every analyser, and twice is fine", async () => {
    const fakes = [fake(), fake(), fake()];
    const pool = poolOf(fakes);
    await pool.close();
    expect(fakes.map((f) => f.closed)).toEqual([1, 1, 1]);
    await pool.close();
  });

  it("closes the others when one fails to close, then rethrows", async () => {
    const fakes = [fake(), fake(new Error("stuck")), fake()];
    const pool = poolOf(fakes);
    await expect(pool.close()).rejects.toThrow("stuck");
    expect(fakes.map((f) => f.closed)).toEqual([1, 1, 1]);
  });

  it("can be closed after its docs finished", async () => {
    const fakes = [fake()];
    const pool = poolOf(fakes);
    const call = pool.analyse("a", "markdown");
    fakes[0]?.pending.shift()?.();
    await call;
    await pool.close();
    expect(fakes[0]?.closed).toBe(1);
  });
});
