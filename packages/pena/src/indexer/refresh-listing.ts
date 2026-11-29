import type { TreeDiff } from "../git/diff-tree.js";
import {
  createDocSelector,
  sortByPath,
  type DocFile,
  type DocListing,
  type DocListingWarning,
  type DocSelectionConfig,
} from "./list-docs.js";

export interface ListingBase {
  /** The base commit's manifest files: doc path to blob ID. */
  readonly files: ReadonlyMap<string, string>;
  /** The base run's listing warnings. */
  readonly warnings: readonly DocListingWarning[];
}

const REPLACEMENT_CHARACTER = String.fromCodePoint(0xfffd);

/** The listing at the new commit, from the base listing and diffTrees(base, new). Equals listDocs at the new commit: docs in comparePaths order, warnings sorted by path. Throws GlobError for an unsupported pattern. */
export function refreshListing(
  base: ListingBase,
  diff: TreeDiff,
  config: DocSelectionConfig,
): DocListing {
  const selector = createDocSelector(config);
  const touched = new Set(diff.paths);

  const docs: DocFile[] = [];
  const warnings: DocListingWarning[] = [];

  // Unchanged base docs keep their blob; their syntax comes from the selector.
  for (const [path, blobId] of base.files) {
    if (touched.has(path)) {
      continue;
    }
    const syntax = selector(path);
    if (syntax !== undefined) {
      docs.push({ path, blobId, syntax });
    }
  }
  for (const warning of base.warnings) {
    if (!touched.has(warning.path)) {
      warnings.push(warning);
    }
  }

  for (const change of diff.changes) {
    if (change.kind === "deleted" || change.newBlobId === undefined) {
      continue;
    }
    const syntax = selector(change.path);
    if (syntax === undefined) {
      continue;
    }
    if (change.path.includes(REPLACEMENT_CHARACTER)) {
      warnings.push({ kind: "undecodable-name", path: change.path });
    } else {
      docs.push({ path: change.path, blobId: change.newBlobId, syntax });
    }
  }
  for (const entry of diff.skipped) {
    if (selector(entry.path) !== undefined) {
      warnings.push({
        kind: "skipped-entry",
        path: entry.path,
        reason: entry.reason,
      });
    }
  }

  return { docs: sortByPath(docs), warnings: sortByPath(warnings) };
}
