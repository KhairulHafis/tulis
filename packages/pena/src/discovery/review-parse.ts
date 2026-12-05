import { checkVariants } from "../config/check-variants.js";
import { closestKey } from "../config/closest-key.js";
import {
  INVALID_VERSION_MESSAGE,
  newerVersionMessage,
  readFileVersion,
} from "../config/file-version.js";
import {
  addError,
  addIssue,
  finishList,
  formatKey,
  isMap,
  isSet,
} from "../config/issue-collector.js";
import type { Checker, ConfigMap } from "../config/issue-collector.js";
import { YamlParseError, parseYaml } from "../config/parse-yaml.js";
import { toSafeText } from "../git/safe-text.js";
import {
  MAX_REVIEW_BYTES,
  MAX_REVIEW_ENTRIES,
  REVIEW_FORMAT_VERSION,
} from "./review-types.js";
import type {
  ProposedGroup,
  ReviewDecision,
  ReviewParseResult,
  ReviewedCandidate,
} from "./review-types.js";

const TOP_KEYS = ["version", "repos", "candidates", "added"] as const;
const GROUP_KEYS = ["id", "kind", "variants", "noun", "verb"] as const;
const CANDIDATE_KEYS = [
  "key",
  "decision",
  ...GROUP_KEYS,
  "reposWithVariation",
  "reposUsing",
  "uses",
  "spellings",
] as const;

type Section = "candidates" | "added";

/** checkVariants names the one group it is given "groups[1]". */
const CHECKED_NAME = "groups[1]";

function reportUnknownKeys(
  ctx: Checker,
  map: ConfigMap,
  known: readonly string[],
  path: readonly (string | number)[],
): void {
  for (const name of Object.keys(map)) {
    if (known.includes(name)) {
      continue;
    }
    const safe = toSafeText(name, { maxLength: 60 });
    const suggestion = closestKey(name, known);
    const hint =
      suggestion === undefined ? "" : ` Did you mean "${suggestion}"?`;
    const parent = formatKey(path);
    addIssue(ctx.errors, {
      key: parent === "" ? safe : `${parent}.${safe}`,
      line: ctx.lineOf?.([...path, name]),
      message: `"${safe}" is not a setting Tulis knows here.${hint}`,
    });
  }
}

function readDecision(
  ctx: Checker,
  map: ConfigMap,
  path: readonly (string | number)[],
): { readonly ok: boolean; readonly decision: ReviewDecision | undefined } {
  const raw = map["decision"];
  if (!isSet(map, "decision")) {
    return { ok: true, decision: undefined };
  }
  if (typeof raw === "string") {
    const word = raw.trim().toLowerCase();
    if (word === "") {
      return { ok: true, decision: undefined };
    }
    if (word === "accept" || word === "reject") {
      return { ok: true, decision: word };
    }
  }
  addError(
    ctx,
    [...path, "decision"],
    `${formatKey(path)}.decision must be accept, reject or empty.`,
  );
  return { ok: false, decision: undefined };
}

function toProposed(
  group: NonNullable<
    ReturnType<typeof checkVariants>["variants"]["groups"][number]
  >,
): ProposedGroup {
  return group.kind === "synonym"
    ? { id: group.id, kind: "synonym", variants: [...group.variants] }
    : { id: group.id, kind: "verb-noun", noun: group.noun, verb: group.verb };
}

/**
 * Checks one group with checkVariants, so the rules and messages match
 * variants.yaml. Only the group's own fields are given to it.
 */
function checkGroupEntry(
  ctx: Checker,
  map: ConfigMap,
  section: Section,
  index: number,
  ids: Map<string, string>,
): ProposedGroup | undefined {
  const picked: ConfigMap = {};
  for (const name of GROUP_KEYS) {
    if (Object.hasOwn(map, name)) {
      picked[name] = map[name];
    }
  }
  const result = checkVariants(
    { version: REVIEW_FORMAT_VERSION, groups: [picked] },
    (path) =>
      path[0] === "groups" && path[1] === 0
        ? ctx.lineOf?.([section, index, ...path.slice(2)])
        : undefined,
  );
  const label = formatKey([section, index]);
  for (const issue of result.errors) {
    addIssue(ctx.errors, {
      key: issue.key.split(CHECKED_NAME).join(label),
      line: issue.line,
      message: issue.message.split(CHECKED_NAME).join(label),
    });
  }
  const checked = result.variants.groups[0];
  if (result.errors.length > 0 || checked === undefined) {
    return undefined;
  }
  const group = toProposed(checked);
  const first = ids.get(group.id);
  if (first !== undefined) {
    addError(
      ctx,
      [section, index, "id"],
      `${label}.id is already used by ${first}. Each id can be used once.`,
    );
    return undefined;
  }
  ids.set(group.id, label);
  return group;
}

/** A list setting: missing or null is empty; anything else must be a list of at most MAX_REVIEW_ENTRIES. */
function readList(
  ctx: Checker,
  map: ConfigMap,
  name: Section,
): readonly unknown[] {
  if (!isSet(map, name)) {
    return [];
  }
  const value = map[name];
  if (!Array.isArray(value)) {
    addError(ctx, [name], `${name} must be a list.`);
    return [];
  }
  if (value.length > MAX_REVIEW_ENTRIES) {
    addError(
      ctx,
      [name],
      `${name} can have at most ${String(MAX_REVIEW_ENTRIES)} entries.`,
    );
    return [];
  }
  return value as unknown[];
}

function readCandidates(
  ctx: Checker,
  map: ConfigMap,
  ids: Map<string, string>,
): ReviewedCandidate[] {
  const result: ReviewedCandidate[] = [];
  const keys = new Map<string, string>();
  const entries = readList(ctx, map, "candidates");
  for (let index = 0; index < entries.length; index++) {
    const path = ["candidates", index];
    const label = formatKey(path);
    const entry = entries[index];
    if (!isMap(entry)) {
      addError(
        ctx,
        path,
        `${label} must be a map with a key, a decision and the group's words.`,
      );
      continue;
    }
    const before = ctx.errors.total;
    reportUnknownKeys(ctx, entry, CANDIDATE_KEYS, path);

    const key = entry["key"];
    let validKey: string | undefined;
    if (typeof key !== "string" || key === "") {
      addError(ctx, [...path, "key"], `${label}.key must be a non-empty word.`);
    } else {
      const first = keys.get(key);
      if (first === undefined) {
        keys.set(key, label);
        validKey = key;
      } else {
        addError(
          ctx,
          [...path, "key"],
          `${label}.key is already used by ${first}. Each candidate can appear once.`,
        );
      }
    }
    const { decision } = readDecision(ctx, entry, path);
    const group = checkGroupEntry(ctx, entry, "candidates", index, ids);
    if (
      ctx.errors.total === before &&
      validKey !== undefined &&
      group !== undefined
    ) {
      result.push({ key: validKey, decision, group });
    }
  }
  return result;
}

function readAdded(
  ctx: Checker,
  map: ConfigMap,
  ids: Map<string, string>,
): ProposedGroup[] {
  const result: ProposedGroup[] = [];
  const entries = readList(ctx, map, "added");
  for (let index = 0; index < entries.length; index++) {
    const path = ["added", index];
    const entry = entries[index];
    if (!isMap(entry)) {
      addError(
        ctx,
        path,
        `${formatKey(path)} must be a map with an id, a kind and its words.`,
      );
      continue;
    }
    const before = ctx.errors.total;
    reportUnknownKeys(ctx, entry, GROUP_KEYS, path);
    const group = checkGroupEntry(ctx, entry, "added", index, ids);
    if (ctx.errors.total === before && group !== undefined) {
      result.push(group);
    }
  }
  return result;
}

function checkVersion(ctx: Checker, map: ConfigMap): boolean {
  const found = readFileVersion(map, REVIEW_FORMAT_VERSION);
  if (found.status === "supported") {
    return true;
  }
  if (found.status === "missing") {
    addError(
      ctx,
      ["version"],
      `The version line is missing. Add \`version: ${String(REVIEW_FORMAT_VERSION)}\` at the top.`,
    );
  } else if (found.status === "invalid") {
    addError(ctx, ["version"], INVALID_VERSION_MESSAGE);
  } else {
    addError(ctx, ["version"], newerVersionMessage(found.version));
  }
  return false;
}

const EMPTY: ReviewParseResult["decisions"] = { candidates: [], added: [] };

function failure(message: string, line?: number): ReviewParseResult {
  return {
    decisions: EMPTY,
    errors: [{ key: "", line, message }],
  };
}

/** Reads the decisions back from review file text (untrusted). Never throws. */
export function parseReviewFile(text: string): ReviewParseResult {
  let parsed;
  try {
    parsed = parseYaml(text, { maxBytes: MAX_REVIEW_BYTES });
  } catch (error) {
    if (error instanceof YamlParseError) {
      return failure(`Not valid YAML: ${error.reason}`, error.line);
    }
    return failure("The review file could not be read.");
  }

  const value = parsed.value;
  if (!isMap(value)) {
    return failure(
      value === null
        ? "The review file is empty. It should start with `version: 1`."
        : "The review file must be a list of settings, one `key: value` per line.",
    );
  }

  const ctx: Checker = {
    lineOf: parsed.lineOf,
    errors: { kept: [], total: 0 },
    warnings: { kept: [], total: 0 },
  };
  reportUnknownKeys(ctx, value, TOP_KEYS, []);
  if (!checkVersion(ctx, value)) {
    return { decisions: EMPTY, errors: finishList(ctx.errors, "problems") };
  }
  const ids = new Map<string, string>();
  const candidates = readCandidates(ctx, value, ids);
  const added = readAdded(ctx, value, ids);
  return {
    decisions: { candidates, added },
    errors: finishList(ctx.errors, "problems"),
  };
}
