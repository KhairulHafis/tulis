/**
 * The two outputs of `tulis check`: plain text for writers and JSON for
 * scripts. All wording lives in `messages.ts`; this file lays it out.
 */
import type { CheckRun, ReportedFlag } from "./check-result.js";
import { CHECK_SCHEMA_VERSION } from "./check-result.js";
import { shortRef } from "../format.js";
import {
  CHECK_EXAMPLES_HEADING,
  NOT_JUDGED_HEADING,
  checkCheckNameMessage,
  checkExampleMessage,
  checkFlagTitleMessage,
  checkHouseStyleMessage,
  checkIntroMessage,
  checkScopeMessage,
  checkWarningMessage,
  checkWhyMessages,
  checkYouWroteMessage,
  notCheckedMessages,
  notJudgedMessage,
  observationLines,
  plainCheckName,
  wholePageFallbackMessage,
} from "../messages.js";

const SEPARATOR = "-".repeat(60);

function flagBlock(
  flag: ReportedFlag,
  position: number,
  docType: string | undefined,
  prodBranch: string,
): string[] {
  const { observation, winner, verdict } = flag.flag;
  const lines = [
    checkFlagTitleMessage(
      position,
      flag.range.start.line,
      observation.dimension,
    ),
    checkYouWroteMessage(observation),
    checkHouseStyleMessage(observation.dimension, winner),
    ...checkWhyMessages(verdict, winner, docType, prodBranch),
  ];
  if (flag.evidence.length > 0) {
    lines.push(CHECK_EXAMPLES_HEADING);
    for (const evidence of flag.evidence) {
      lines.push(checkExampleMessage(evidence));
    }
  }
  lines.push(checkCheckNameMessage(observation.dimension));
  return lines;
}

/** stdout for --format text, ending with one line break. */
export function renderCheckText(run: CheckRun): string {
  const { result } = run;
  if (result.kind === "not-checked") {
    return `${notCheckedMessages(run.file, result.reason).join("\n")}\n`;
  }
  const lines = [
    checkIntroMessage(run.file, run.prodDocs, run.prodRef),
    checkScopeMessage(result.linesChecked, result.flags.length),
  ];
  if (result.flags.length > 0) {
    lines.push("", SEPARATOR);
    result.flags.forEach((flag, index) => {
      if (index > 0) {
        lines.push("");
      }
      lines.push(...flagBlock(flag, index + 1, result.docType, run.prodBranch));
    });
    lines.push(SEPARATOR);
  }
  if (result.noClearConvention.length > 0) {
    lines.push("", NOT_JUDGED_HEADING);
    for (const check of result.noClearConvention) {
      lines.push(notJudgedMessage(check));
    }
  }
  return `${lines.join("\n")}\n`;
}

/** The warning lines: notes, the whole-page fallback, then each warning. */
export function checkWarningLines(run: CheckRun): string[] {
  const lines = [...run.notes];
  const { result } = run;
  if (
    result.kind === "checked" &&
    result.linesChecked.kind === "whole-page-fallback"
  ) {
    lines.push(
      wholePageFallbackMessage(
        result.linesChecked.reason,
        run.prodBranch,
        run.file,
      ),
    );
  }
  for (const warning of run.warnings) {
    lines.push(checkWarningMessage(warning, run.prodBranch, run.file));
  }
  return lines;
}

/** Docs per listed value; a null-prototype-safe build so "__proto__" is a plain key. */
function countsOf(
  values: readonly { readonly value: string; readonly docs: number }[],
): Record<string, number> {
  return Object.fromEntries(values.map((entry) => [entry.value, entry.docs]));
}

/** stdout for --format json: two-space indent and one line break. */
export function renderCheckJson(
  run: CheckRun,
  options: { readonly tulisVersion: string },
): string {
  const { result } = run;
  const checked = result.kind === "checked" ? result : undefined;
  const notChecked = result.kind === "not-checked" ? result : undefined;
  const output = {
    schemaVersion: CHECK_SCHEMA_VERSION,
    tulisVersion: options.tulisVersion,
    prodRef: shortRef(run.prodRef),
    prodCommit: run.prodCommit,
    file: run.file,
    scope: run.scopeOption,
    checked: checked !== undefined,
    linesChecked:
      checked === undefined
        ? undefined
        : checked.linesChecked.kind === "whole-page-fallback"
          ? "whole-page"
          : checked.linesChecked.kind,
    notChecked:
      notChecked === undefined
        ? undefined
        : {
            reason: notChecked.reason.kind,
            message: notCheckedMessages(run.file, notChecked.reason).join(" "),
          },
    warnings: checkWarningLines(run),
    flags: (checked?.flags ?? []).map((reported) => {
      const { observation, winner, verdict } = reported.flag;
      return {
        file: run.file,
        range: {
          start: {
            line: reported.range.start.line,
            col: reported.range.start.column,
          },
          end: {
            line: reported.range.end.line,
            col: reported.range.end.column,
          },
        },
        checkId: observation.dimension,
        name: plainCheckName(observation.dimension),
        found: observation.value,
        expected: winner,
        counts: countsOf(verdict.decision.values),
        countsFrom: verdict.scope,
        evidence: reported.evidence.map((line) => ({
          file: line.file,
          line: line.line,
          text: line.text,
        })),
      };
    }),
    noClearConvention: (checked?.noClearConvention ?? []).map((check) => ({
      checkId: check.verdict.dimension,
      name: plainCheckName(check.verdict.dimension),
      lines: observationLines(check.observations),
      counts: countsOf(check.verdict.decision.values),
    })),
  };
  return `${JSON.stringify(output, null, 2)}\n`;
}
