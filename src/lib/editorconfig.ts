// `.editorconfig` (https://editorconfig.org): the properties of a path, from the files found
// between its folder and the root (the nearest wins, a file with `root = true` stops the search),
// as editors do. Pure, tested (editorconfig.test.ts). Written for the generated files of the
// templates (issue #55, then in src/lib/templates/), shared since issue #63 with the editor
// (indentation, line ends, final newline, trailing whitespace and charset of an open document).
import type { TextEncoding } from './types';

export interface EditorConfigFile {
  /** Folder of the file, relative to the workspace ('' = root), `/` separators. */
  dir: string;
  text: string;
}

/** How a generated file is written. */
export interface TextStyle {
  indent: 'space' | 'tab';
  /** Spaces per level (also the width of a tab). */
  size: number;
  eol: '\n' | '\r\n';
  finalNewline: boolean;
}

/** The properties of a path that Baku honours (absent: not set, or `unset`). */
export interface EditorConfigProps {
  indentStyle?: 'space' | 'tab';
  /** Columns of an indentation level. */
  indentSize?: number;
  /** Width of a tab character. */
  tabWidth?: number;
  endOfLine?: 'lf' | 'crlf';
  trimTrailingWhitespace?: boolean;
  insertFinalNewline?: boolean;
  /** `charset`, when Baku can write it (`latin1` cannot: left out). */
  charset?: TextEncoding;
}

interface Section {
  glob: string;
  props: Record<string, string>;
}

export function parseEditorConfig(text: string): { root: boolean; sections: Section[] } {
  let root = false;
  const sections: Section[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const header = /^\[(.*)\]$/.exec(line);
    if (header) {
      sections.push({ glob: header[1], props: {} });
      continue;
    }
    const pair = /^([^=:]+)[=:](.*)$/.exec(line);
    if (!pair) continue;
    const key = pair[1].trim().toLowerCase();
    const value = pair[2].trim().toLowerCase();
    if (sections.length) sections.at(-1)!.props[key] = value;
    else if (key === 'root') root = value === 'true';
  }
  return { root, sections };
}

/** Regular expression of an EditorConfig glob (`*`, `**`, `?`, `[…]`, `{a,b}`). */
function globRegex(glob: string): RegExp {
  let out = '';
  let braces = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        out += '.*';
        i++;
      } else out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else if (c === '[') {
      const end = glob.indexOf(']', i);
      if (end < 0) out += '\\[';
      else {
        out += `[${glob
          .slice(i + 1, end)
          .replace(/^!/, '^')
          .replace(/\\/g, '\\\\')}]`;
        i = end;
      }
    } else if (c === '{') {
      braces++;
      out += '(?:';
    } else if (c === '}' && braces) {
      braces--;
      out += ')';
    } else if (c === ',' && braces) out += '|';
    else out += c.replace(/[.+^$()|\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

/** The section's glob matches `path` (relative to the folder of its `.editorconfig`). */
function matches(glob: string, path: string): boolean {
  // Without a `/`, a glob matches the name at any depth (`*.cs`); with one, from the folder.
  const anchored = glob.includes('/');
  const pattern = anchored ? glob.replace(/^\//, '') : `**/${glob}`;
  try {
    return globRegex(pattern).test(path) || (!anchored && globRegex(glob).test(path));
  } catch {
    return false;
  }
}

/**
 * Raw properties of `path` (relative to the workspace) from the `.editorconfig` files, any order:
 * lower-case keys and values, `unset` removing a property set by a farther section or file.
 */
export function rawPropertiesFor(
  files: readonly EditorConfigFile[],
  path: string,
): Record<string, string> {
  // Nearest first, up to the first `root = true`; then applied from the farthest.
  const nearest = [...files].sort((a, b) => b.dir.length - a.dir.length);
  const chain: { dir: string; sections: Section[] }[] = [];
  for (const file of nearest) {
    if (file.dir && path !== file.dir && !path.startsWith(`${file.dir}/`)) continue;
    const parsed = parseEditorConfig(file.text);
    chain.push({ dir: file.dir, sections: parsed.sections });
    if (parsed.root) break;
  }
  const props: Record<string, string> = {};
  for (const { dir, sections } of chain.reverse()) {
    const relative = dir ? path.slice(dir.length + 1) : path;
    for (const section of sections)
      if (matches(section.glob, relative))
        for (const [key, value] of Object.entries(section.props)) {
          if (value === 'unset') delete props[key];
          else props[key] = value;
        }
  }
  return props;
}

const CHARSETS: Record<string, TextEncoding> = {
  'utf-8': 'utf8',
  'utf-8-bom': 'utf8-bom',
  'utf-16le': 'utf16le',
  'utf-16be': 'utf16be',
};

/** Whole number from 1 to 32 (`indent_size = 0` or `abc` is not one). */
const size = (value: string | undefined) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 32 ? n : undefined;
};

const bool = (value: string | undefined) =>
  value === 'true' ? true : value === 'false' ? false : undefined;

/**
 * Properties of `path` that Baku honours, as the specification reads them: `indent_size = tab`
 * is the tab width; without `tab_width`, a tab is `indent_size` wide.
 */
export function propertiesFor(files: readonly EditorConfigFile[], path: string): EditorConfigProps {
  const raw = rawPropertiesFor(files, path);
  const out: EditorConfigProps = {};
  if (raw.indent_style === 'space' || raw.indent_style === 'tab')
    out.indentStyle = raw.indent_style;
  const tabWidth = size(raw.tab_width) ?? size(raw.indent_size);
  const indentSize = raw.indent_size === 'tab' ? tabWidth : size(raw.indent_size);
  if (indentSize !== undefined) out.indentSize = indentSize;
  if (tabWidth !== undefined) out.tabWidth = tabWidth;
  if (raw.end_of_line === 'lf' || raw.end_of_line === 'crlf') out.endOfLine = raw.end_of_line;
  const trim = bool(raw.trim_trailing_whitespace);
  if (trim !== undefined) out.trimTrailingWhitespace = trim;
  const finalNewline = bool(raw.insert_final_newline);
  if (finalNewline !== undefined) out.insertFinalNewline = finalNewline;
  const charset = raw.charset && CHARSETS[raw.charset];
  if (charset) out.charset = charset;
  return out;
}

/** Style of `path` (relative to the workspace) from the `.editorconfig` files, any order. */
export function styleFor(
  files: readonly EditorConfigFile[],
  path: string,
  fallback: TextStyle,
): TextStyle {
  const props = propertiesFor(files, path);
  return {
    indent: props.indentStyle ?? fallback.indent,
    size: props.indentSize ?? props.tabWidth ?? fallback.size,
    eol: props.endOfLine === 'crlf' ? '\r\n' : props.endOfLine === 'lf' ? '\n' : fallback.eol,
    finalNewline: props.insertFinalNewline ?? fallback.finalNewline,
  };
}

/** Folders whose `.editorconfig` may apply to `dir`: itself and each parent up to the root. */
export function configDirs(dir: string): string[] {
  const parts = dir.split('/').filter(Boolean);
  const out: string[] = [];
  for (let i = parts.length; i >= 0; i--) out.push(parts.slice(0, i).join('/'));
  return out;
}

/**
 * Locations of the folders whose `.editorconfig` may apply to the folder `dir`, nearest first: a
 * folder attached to the workspace (`@ui/src`, lib/locations.ts) stops at its own root (`@ui`).
 */
export function configLocations(dir: string): string[] {
  const attached = /^@[^/]+/.exec(dir)?.[0];
  if (!attached) return configDirs(dir);
  return configDirs(dir.slice(attached.length + 1)).map((d) => (d ? `${attached}/${d}` : attached));
}

/** A location without its attached folder (`@ui/src` → `src`): relative to its own root. */
export const withinRoot = (location: string) => location.replace(/^@[^/]+\/?/, '');
