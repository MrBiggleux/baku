// `.editorconfig` for the generated files (issue #55): indentation, line ends and final newline
// of a path, from the files found between its folder and the root (the nearest wins, a file with
// `root = true` stops the search), as editors do (https://editorconfig.org). Pure, tested.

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

/** Style of `path` (relative to the workspace) from the `.editorconfig` files, any order. */
export function styleFor(
  files: readonly EditorConfigFile[],
  path: string,
  fallback: TextStyle,
): TextStyle {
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
      if (matches(section.glob, relative)) Object.assign(props, section.props);
  }
  const indent =
    props.indent_style === 'tab'
      ? 'tab'
      : props.indent_style === 'space'
        ? 'space'
        : fallback.indent;
  const size =
    Number(props.indent_size === 'tab' ? props.tab_width : props.indent_size) ||
    Number(props.tab_width) ||
    fallback.size;
  const eol =
    props.end_of_line === 'crlf' ? '\r\n' : props.end_of_line === 'lf' ? '\n' : fallback.eol;
  const finalNewline =
    props.insert_final_newline === 'false'
      ? false
      : props.insert_final_newline === 'true'
        ? true
        : fallback.finalNewline;
  return { indent, size, eol, finalNewline };
}

/** Folders whose `.editorconfig` may apply to `dir`: itself and each parent up to the root. */
export function configDirs(dir: string): string[] {
  const parts = dir.split('/').filter(Boolean);
  const out: string[] = [];
  for (let i = parts.length; i >= 0; i--) out.push(parts.slice(0, i).join('/'));
  return out;
}
