import { compileGlob, type CompiledGlob } from "../globs/glob.js";
import {
  DEFAULT_CONFIG,
  effectiveExcludes,
} from "../config/config-defaults.js";
import type { TulisConfig } from "../config/config-types.js";
import type { GitRunner } from "../git/git-runner.js";
import {
  listTree,
  type SkipReason,
  type TreeListing,
} from "../git/list-tree.js";
import {
  syntaxForPath,
  type MarkdownSyntax,
} from "../markdown/parse-markdown.js";

export interface DocFile {
  /** Repo-relative path with "/" separators, as stored in git. */
  readonly path: string;
  readonly blobId: string;
  readonly syntax: MarkdownSyntax;
}

export type DocListingWarning =
  | {
      readonly kind: "skipped-entry";
      readonly path: string;
      readonly reason: SkipReason;
    }
  | { readonly kind: "undecodable-name"; readonly path: string };

export interface DocListing {
  /** In git's order (sorted by path). */
  readonly docs: readonly DocFile[];
  /** In path order. */
  readonly warnings: readonly DocListingWarning[];
}

export type DocSelectionConfig = Pick<
  TulisConfig,
  "include" | "exclude" | "defaultExcludes"
>;

const REPLACEMENT_CHARACTER = String.fromCodePoint(0xfffd);

/** Orders paths by their UTF-8 bytes, as git does (UTF-16 order differs for characters above U+FFFF). */
function comparePaths(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

/** Pure: picks the docs out of a tree listing. Throws GlobError for an unsupported pattern. */
export function selectDocs(
  listing: TreeListing,
  config: DocSelectionConfig,
): DocListing {
  // Compile every pattern once for the whole listing.
  const includes: CompiledGlob[] = config.include.map((glob) =>
    compileGlob(glob),
  );
  const excludes: CompiledGlob[] = effectiveExcludes({
    ...DEFAULT_CONFIG,
    ...config,
  }).map((glob) => compileGlob(glob));

  /** Syntax first: only doc paths reach the globs. */
  function docSyntax(path: string): MarkdownSyntax | undefined {
    const syntax = syntaxForPath(path);
    if (syntax === undefined) {
      return undefined;
    }
    if (!includes.some((glob) => glob.matches(path))) {
      return undefined;
    }
    if (excludes.some((glob) => glob.matches(path))) {
      return undefined;
    }
    return syntax;
  }

  const docs: DocFile[] = [];
  const warnings: DocListingWarning[] = [];
  for (const file of listing.files) {
    const syntax = docSyntax(file.path);
    if (syntax === undefined) {
      continue;
    }
    if (file.path.includes(REPLACEMENT_CHARACTER)) {
      warnings.push({ kind: "undecodable-name", path: file.path });
    } else {
      docs.push({ path: file.path, blobId: file.blobId, syntax });
    }
  }
  for (const entry of listing.skipped) {
    if (docSyntax(entry.path) !== undefined) {
      warnings.push({
        kind: "skipped-entry",
        path: entry.path,
        reason: entry.reason,
      });
    }
  }
  warnings.sort((a, b) => comparePaths(a.path, b.path));
  return { docs, warnings };
}

/** listTree at `commit`, then selectDocs. Rejects as listTree does. */
export async function listDocs(
  runner: GitRunner,
  commit: string,
  config: DocSelectionConfig,
): Promise<DocListing> {
  return selectDocs(await listTree(runner, commit), config);
}
