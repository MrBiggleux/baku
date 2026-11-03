// Formatters, JSON schemas and exclusions of the demo engine (issue #72): a front-end with a
// `package.json` has "Prettier" (configured when a `.prettierrc` is beside it), a simplified
// Prettier and `dotnet format` reshape the text, and the exclusions of each root hide their
// paths from the listings, Find in files and Go to file (demo.ts, demoSearch.ts).
import { matcher } from '../globs';
import type { FormatterInfo, LanguagesBackend } from '../languages/backend';
import { DEMO_FILES } from './demoData';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const exclusions = new Map<string, (path: string) => boolean>();

/** Is a path of a demo root excluded by the user (a folder: `isDir`)? */
export function demoExcluded(root: string, path: string, isDir = false): boolean {
  const excluded = exclusions.get(root);
  return !!excluded && (excluded(path) || (isDir && excluded(`${path}/-`)));
}

/** Folders of a path, nearest first (`a/b/c.ts` → `a/b`, `a`, ``). */
function folders(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  return parts.map((_, i) => parts.slice(0, parts.length - i).join('/')).concat('');
}

function detect(root: string, path: string): FormatterInfo {
  const files = new Set((DEMO_FILES[root] ?? []).map((f) => f.path));
  const has = (dir: string, name: string) => files.has(dir ? `${dir}/${name}` : name);
  const dirs = folders(path);
  return {
    prettier: dirs.some((d) => has(d, 'package.json')),
    prettierConfig: dirs.some((d) => has(d, '.prettierrc')),
  };
}

/** A small Prettier: JSON reprinted, quotes and semicolons for scripts, blank lines folded. */
export function demoPrettier(path: string, text: string): string {
  if (/\.json$/i.test(path)) {
    try {
      return `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
    } catch {
      throw { code: 'format-failed', subject: 'Prettier', detail: `SyntaxError in ${path}` };
    }
  }
  const script = /\.[cm]?[jt]sx?$/i.test(path);
  const lines = text
    .replace(/\t/g, '  ')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/, ''))
    .map((line) =>
      script && !line.trim().startsWith('//')
        ? line.replace(/"([^"'\\]*)"/g, "'$1'").replace(/([)\w'\]])$/, '$1;')
        : line,
    );
  return `${lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`;
}

/** A small `dotnet format whitespace`: braces reindented by four spaces, spaces after keywords. */
export function demoDotnetFormat(text: string): string {
  let depth = 0;
  const out = text.split(/\r?\n/).map((raw) => {
    const line = raw.trim().replace(/\b(if|for|foreach|while|switch|catch|using)\(/g, '$1 (');
    if (!line) return '';
    if (line.startsWith('}')) depth = Math.max(0, depth - 1);
    const indented = `${'    '.repeat(depth)}${line}`;
    const opens = (line.match(/{/g) ?? []).length - (line.match(/}/g) ?? []).length;
    depth = Math.max(0, depth + opens + (line.startsWith('}') ? 1 : 0));
    return indented;
  });
  return `${out.join('\n').trimEnd()}\n`;
}

export const demoLanguages: LanguagesBackend = {
  async schemaDownloads() {},
  formatDetect: async (root, path) => detect(root, path),
  async formatPrettier(root, path, text) {
    if (!detect(root, path).prettier) return null;
    await sleep(150);
    return demoPrettier(path, text);
  },
  async formatDotnet(_root, _path, text) {
    await sleep(500);
    return demoDotnetFormat(text);
  },
  async setExclusions(root, patterns) {
    if (patterns.length) exclusions.set(root, matcher(patterns));
    else exclusions.delete(root);
  },
};
