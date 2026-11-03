// `.gitignore`-style patterns (issue #72), as the engine reads the exclusions
// (`baku_core::exclusions`): `dist/` (a folder), `*.min.js`, `**/generated/**`, `/build` (at
// the root only), a bare name for a file or folder anywhere, `!pattern` to keep a path again.
// Used where the UI decides by itself: the AI exclusions (lib/ai/exclusions.ts). Pure, tested.

interface Rule {
  regex: RegExp;
  dirOnly: boolean;
  negated: boolean;
}

/** Regular expression of one glob segment sequence (`**` crosses folders, `*` does not). */
function globBody(glob: string): string {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        // `**/` any folders (none included), a trailing `**` everything below.
        if (glob[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else if (c === '[') {
      const end = glob.indexOf(']', i + 1);
      if (end < 0) out += '\\[';
      else {
        out += `[${glob
          .slice(i + 1, end)
          .replace(/^!/, '^')
          .replace(/\\/g, '\\\\')}]`;
        i = end;
      }
    } else out += c.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  return out;
}

/** One rule of a pattern; `null` for a blank line or a comment. */
export function parseRule(pattern: string, caseInsensitive = false): Rule | null {
  let p = pattern.trim();
  if (!p || p.startsWith('#')) return null;
  const negated = p.startsWith('!');
  if (negated) p = p.slice(1);
  const dirOnly = p.endsWith('/');
  p = p.replace(/\/+$/, '');
  if (!p) return null;
  // A slash before the end anchors it at the root; otherwise it matches at any depth.
  const anchored = p.includes('/');
  p = p.replace(/^\//, '');
  const regex = new RegExp(
    `^${anchored ? '' : '(?:.*/)?'}${globBody(p)}$`,
    caseInsensitive ? 'i' : '',
  );
  return { regex, dirOnly, negated };
}

/**
 * Predicate of a list of patterns over paths relative to their root (`/` separators): a path
 * is matched when it, or one of its folders, matches; the last matching rule wins (`!`).
 */
export function matcher(
  patterns: readonly string[],
  caseInsensitive = false,
): (path: string) => boolean {
  const rules = patterns
    .map((p) => parseRule(p, caseInsensitive))
    .filter((r): r is Rule => r !== null);
  if (!rules.length) return () => false;
  return (path) => {
    const parts = path.replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(Boolean);
    let matched = false;
    // Each folder of the path, then the path itself.
    for (let depth = 1; depth <= parts.length; depth++) {
      const prefix = parts.slice(0, depth).join('/');
      const isDir = depth < parts.length;
      for (const rule of rules)
        if ((!rule.dirOnly || isDir) && rule.regex.test(prefix)) matched = !rule.negated;
      // An excluded folder excludes everything in it.
      if (matched && isDir) return true;
    }
    return matched;
  };
}

/** Patterns of a text (one per line), without blanks and comments, trimmed. */
export const patternLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
