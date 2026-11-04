// File nesting engine (issue #61): the parent of each file of a folder, from MSBuild's
// `DependentUpon` metadata first, then from the merged rules (rules.ts). A file has one parent
// at most, chosen by the first rule that finds an existing file, as in Visual Studio; a parent
// may itself be nested (`X.js.map` under `X.js` under `X.ts` with custom rules). Names are
// compared without case. Pure, tested (nesting.test.ts).
import type { NestingRules, Provider } from './rules';

/** Extension of a lowercased name with its dot (`.json`), '' when it has none. */
function lastExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot) : '';
}

/** Potential parents of a lowercased file name for one provider, in the order to try. */
function* candidates(name: string, provider: Provider): Generator<string> {
  switch (provider.kind) {
    case 'extensionToExtension':
      for (const [child, parents] of provider.rules) {
        const ext = child === '*' ? lastExtension(name) : child;
        if (!ext || name.length <= ext.length || !name.endsWith(ext)) continue;
        const base = name.slice(0, -ext.length);
        for (const parent of parents) yield base + parent;
      }
      break;
    case 'fileSuffixToExtension':
      for (const [suffix, parents] of provider.rules) {
        if (name.length <= suffix.length || !name.endsWith(suffix)) continue;
        const base = name.slice(0, -suffix.length);
        for (const parent of parents) yield base + parent;
      }
      break;
    case 'addedExtension': {
      // `file.html.css` under `file.html`: the parent has an extension of its own.
      const ext = lastExtension(name);
      const parent = ext ? name.slice(0, -ext.length) : '';
      if (lastExtension(parent)) yield parent;
      break;
    }
    case 'pathSegment': {
      // `jquery.min.js` under `jquery.js`: a segment in the middle of the name. Without
      // extensions listed, every extension.
      const ext = lastExtension(name);
      if (!ext) break;
      const listed = provider.rules.flatMap(([, parents]) => parents);
      if (listed.length && !listed.includes(ext)) break;
      const stem = name.slice(0, -ext.length);
      const dot = stem.lastIndexOf('.');
      if (dot <= 0) break;
      yield stem.slice(0, dot) + ext;
      // `a.b.c.js`: `a.b.js` first, then `a.js`.
      const first = stem.indexOf('.');
      if (first > 0 && first !== dot) yield stem.slice(0, first) + ext;
      break;
    }
    case 'allExtensions': {
      const ext = lastExtension(name);
      if (!ext) break;
      const base = name.slice(0, -ext.length);
      for (const [, parents] of provider.rules) for (const parent of parents) yield base + parent;
      break;
    }
    case 'fileToFile':
      for (const [child, parents] of provider.rules) if (child === name) yield* parents;
      break;
  }
}

/**
 * Parents of the files of one folder: `child name → parent name` (names as listed). `files`
 * are the file names of the folder (not its sub-folders); `dependentUpon` maps a lowercased
 * file name to the name of its MSBuild parent (`DependentUpon`), which wins over the rules.
 */
export function nestFiles(
  files: readonly string[],
  rules: NestingRules,
  dependentUpon?: ReadonlyMap<string, string>,
): Map<string, string> {
  const byLower = new Map<string, string>();
  for (const name of files) byLower.set(name.toLowerCase(), name);
  const parents = new Map<string, string>();
  for (const name of files) {
    const lower = name.toLowerCase();
    let parent: string | undefined;
    const declared = dependentUpon?.get(lower);
    if (declared) parent = byLower.get(declared.toLowerCase());
    if (!parent)
      search: for (const provider of rules.providers)
        for (const candidate of candidates(lower, provider)) {
          const found = candidate !== lower ? byLower.get(candidate) : undefined;
          if (found) {
            parent = found;
            break search;
          }
        }
    if (parent && parent !== name) parents.set(name, parent);
  }
  // A cycle (two rules or `DependentUpon` pointing at each other) is cut where it closes.
  for (const name of [...parents.keys()]) {
    const seen = new Set([name]);
    let current = parents.get(name);
    while (current !== undefined) {
      if (seen.has(current)) {
        parents.delete(name);
        break;
      }
      seen.add(current);
      current = parents.get(current);
    }
  }
  return parents;
}

/** Children of each parent (names), in the order of `files`. */
export function childrenOf(
  files: readonly string[],
  parents: ReadonlyMap<string, string>,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const name of files) {
    const parent = parents.get(name);
    if (parent === undefined) continue;
    const list = out.get(parent);
    if (list) list.push(name);
    else out.set(parent, [name]);
  }
  return out;
}

/** Every file nested under `name`, at any depth (a parent's children before theirs). */
export function descendantsOf(name: string, children: ReadonlyMap<string, string[]>): string[] {
  const out: string[] = [];
  const visit = (parent: string) => {
    for (const child of children.get(parent) ?? []) {
      out.push(child);
      visit(child);
    }
  };
  visit(name);
  return out;
}

/** Stem of a file name for a rename of its nested files: the name without its last extension. */
const stemOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
};

/**
 * New names of the nested files when their parent is renamed: those that start with the
 * parent's stem (`Strings.fr.resx`, `Strings.Designer.cs` of `Strings.resx`) take the new stem;
 * the others (`package-lock.json` of `package.json`) keep their name and are left out.
 */
export function renamedChildren(
  parent: string,
  renamed: string,
  descendants: readonly string[],
): [string, string][] {
  const from = stemOf(parent);
  const to = stemOf(renamed);
  if (from === to) return [];
  const lower = from.toLowerCase();
  return descendants
    .filter(
      (name) => name.toLowerCase().startsWith(lower) && /^[.\-_]/.test(name.slice(from.length)),
    )
    .map((name) => [name, to + name.slice(from.length)]);
}
