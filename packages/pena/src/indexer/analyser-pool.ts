import type { MarkdownSyntax } from "../markdown/parse-markdown.js";
import type { DocAnalysis } from "./doc-analysis.js";
import type { DocAnalyser } from "./doc-analyser.js";

export interface AnalyserPool {
  /** Sends the doc to the analyser with the fewest docs waiting (the first one on a tie). */
  analyse(text: string, syntax: MarkdownSyntax): Promise<DocAnalysis>;
  /** Closes every analyser, even if one fails to close; then rethrows the first failure. Safe to call more than once. */
  close(): Promise<void>;
}

interface Member {
  readonly analyser: DocAnalyser;
  waiting: number;
}

/** `size` analysers made by `create`. Analysers start their worker on first use. */
export function createAnalyserPool(
  size: number,
  create: () => DocAnalyser,
): AnalyserPool {
  const members: Member[] = [];
  for (let i = 0; i < size; i += 1) {
    members.push({ analyser: create(), waiting: 0 });
  }

  function leastBusy(): Member {
    let best = members[0];
    for (const member of members) {
      if (best === undefined || member.waiting < best.waiting) best = member;
    }
    if (best === undefined) throw new Error("The pool has no analysers.");
    return best;
  }

  async function analyse(
    text: string,
    syntax: MarkdownSyntax,
  ): Promise<DocAnalysis> {
    const member = leastBusy();
    member.waiting += 1;
    try {
      return await member.analyser.analyse(text, syntax);
    } finally {
      member.waiting -= 1;
    }
  }

  async function close(): Promise<void> {
    const results = await Promise.allSettled(
      members.map((member) => member.analyser.close()),
    );
    for (const result of results) {
      if (result.status === "rejected") throw result.reason as unknown;
    }
  }

  return { analyse, close };
}
