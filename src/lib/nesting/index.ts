// File nesting of the explorer (issue #61): the nesting of each listed folder, computed once per
// listing and cached (a listing keeps its identity until the folder changes). The rules of a
// folder are the built-in ones, then the solution's `.filenesting.json`, then the one of the
// project that contains the folder; MSBuild's `DependentUpon` (Rust parse of the project
// file, then the evaluation by the workspace host) wins over them.
import type { FileEntry } from '../types';
import { childrenOf, nestFiles } from './engine';
import { BUILTIN_NESTING, mergeNesting, type NestingConfig, type NestingRules } from './rules';

export { BUILTIN_NESTING, mergeNesting, parseNestingConfig } from './rules';
export type { NestingConfig, NestingRules } from './rules';
export { childrenOf, descendantsOf, nestFiles, renamedChildren } from './engine';

/** A file and its MSBuild parent (`DependentUpon`), paths relative to the workspace root. */
export interface DependentFile {
  file: string;
  parent: string;
}

/** Nesting of one folder: paths relative to the workspace root (locations). */
export interface FolderNesting {
  /** `child → parent`. */
  parents: ReadonlyMap<string, string>;
  /** `parent → children`, in the order of the listing. */
  children: ReadonlyMap<string, readonly string[]>;
}

/** What the nesting of a workspace is made of. */
export interface NestingSources {
  /** The solution's (or folder's) `.filenesting.json`. */
  solution?: NestingConfig | null;
  /** `.filenesting.json` of each project, by project directory ('' = the root). */
  projects?: Readonly<Record<string, NestingConfig | null>>;
  /** `DependentUpon` of the projects (Rust parse and evaluation, the latter last). */
  dependentUpon?: readonly DependentFile[];
}

const dirOf = (path: string) => path.split('/').slice(0, -1).join('/');
const nameOf = (path: string) => path.split('/').pop() ?? path;

/** Function giving the nesting of a listed folder (`null`: nothing nested there). */
export type NestFolder = (dir: string, listing: readonly FileEntry[]) => FolderNesting | null;

/**
 * Nesting of the folders of a workspace from its sources. The rules are merged once per
 * project directory and the nesting computed once per listing (WeakMap): scrolling or
 * expanding re-uses them.
 */
export function folderNesting(sources: NestingSources): NestFolder {
  const projectDirs = Object.keys(sources.projects ?? {}).sort((a, b) => b.length - a.length);
  const rulesByProject = new Map<string, NestingRules>();
  const rulesOf = (dir: string): NestingRules => {
    // An attached folder (`@<id>/…`) has the built-in rules only.
    const project = dir.startsWith('@')
      ? '@'
      : (projectDirs.find((p) => p === '' || dir === p || dir.startsWith(`${p}/`)) ?? '');
    let rules = rulesByProject.get(project);
    if (!rules) {
      rules = project.startsWith('@')
        ? mergeNesting([BUILTIN_NESTING])
        : mergeNesting([BUILTIN_NESTING, sources.solution, sources.projects?.[project]]);
      rulesByProject.set(project, rules);
    }
    return rules;
  };
  // `DependentUpon` grouped by folder, the child's name lowercased.
  const declared = new Map<string, Map<string, string>>();
  for (const { file, parent } of sources.dependentUpon ?? []) {
    const dir = dirOf(file);
    if (dirOf(parent) !== dir) continue;
    let map = declared.get(dir);
    if (!map) declared.set(dir, (map = new Map()));
    map.set(nameOf(file).toLowerCase(), nameOf(parent));
  }
  const cache = new WeakMap<readonly FileEntry[], FolderNesting | null>();
  return (dir, listing) => {
    if (cache.has(listing)) return cache.get(listing)!;
    const files = listing.filter((e) => !e.isDir).map((e) => e.name);
    const parents = nestFiles(files, rulesOf(dir), declared.get(dir));
    let result: FolderNesting | null = null;
    if (parents.size) {
      const join = (name: string) => (dir ? `${dir}/${name}` : name);
      const children = childrenOf(files, parents);
      result = {
        parents: new Map([...parents].map(([c, p]) => [join(c), join(p)])),
        children: new Map([...children].map(([p, list]) => [join(p), list.map(join)])),
      };
    }
    cache.set(listing, result);
    return result;
  };
}

/** Chain of nesting parents of a file (outermost first), empty when it is not nested. */
export function nestingChain(nesting: FolderNesting | null, path: string): string[] {
  const chain: string[] = [];
  let current = nesting?.parents.get(path);
  while (current !== undefined && !chain.includes(current)) {
    chain.unshift(current);
    current = nesting?.parents.get(current);
  }
  return chain;
}

/** Every file nested under `path` in its folder, at any depth. */
export function nestedUnder(nesting: FolderNesting | null, path: string): string[] {
  if (!nesting) return [];
  const out: string[] = [];
  const visit = (parent: string) => {
    for (const child of nesting.children.get(parent) ?? []) {
      out.push(child);
      visit(child);
    }
  };
  visit(path);
  return out;
}
