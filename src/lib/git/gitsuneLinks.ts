// `gitsune://` links (Gitsune's deep links, MrBiggleux/gitsune#54): Baku hands a place of the
// repository to Gitsune, which validates every parameter again and asks before anything that
// changes the repository (a branch); a commit message is only prefilled there, never committed.
// Pure functions (tested); opening them and the copy fallback are in `handoff.ts`.

/** What Baku asks Gitsune to show or prepare. */
export type GitsuneTarget =
  | { action: 'open' }
  | { action: 'history'; path: string }
  | { action: 'commit'; sha: string }
  | { action: 'blame'; path: string; line?: number }
  | { action: 'branch'; name: string; create?: boolean }
  | { action: 'commit-message'; message: string };

/** Longest commit message Gitsune accepts in a link. */
export const MAX_MESSAGE = 8000;

/** Path of the repository of a path relative to the workspace root (`prefix`: the root's place). */
export function repoPath(prefix: string, path: string): string {
  const clean = path.replace(/\\/g, '/').replace(/^\/+/, '');
  return prefix ? `${prefix.replace(/\/+$/, '')}/${clean}` : clean;
}

/**
 * Link to a place of the repository at `repoRoot` (absolute); paths are relative to the
 * workspace root, whose place in the repository is `prefix`. `null` when the target cannot be
 * sent (an empty or too long message).
 */
export function gitsuneLink(
  repoRoot: string,
  prefix: string,
  target: GitsuneTarget,
): string | null {
  const params: [string, string][] = [['repo', repoRoot]];
  switch (target.action) {
    case 'open':
      break;
    case 'history':
      params.push(['path', repoPath(prefix, target.path)]);
      break;
    case 'commit':
      params.push(['sha', target.sha]);
      break;
    case 'blame':
      params.push(['path', repoPath(prefix, target.path)]);
      if (target.line) params.push(['line', String(target.line)]);
      break;
    case 'branch':
      params.push(['name', target.name]);
      if (target.create) params.push(['create', '1']);
      break;
    case 'commit-message': {
      const message = target.message.trim();
      if (!message || message.length > MAX_MESSAGE) return null;
      params.push(['message', message]);
      break;
    }
  }
  // encodeURIComponent, not URLSearchParams: a space is `%20`, never `+`.
  const query = params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `gitsune://${target.action}?${query}`;
}

/** Text copied instead when Gitsune is not installed. */
export function fallbackText(repoRoot: string, target: GitsuneTarget): string {
  switch (target.action) {
    case 'open':
      return repoRoot;
    case 'history':
      return target.path;
    case 'blame':
      return target.line ? `${target.path}:${target.line}` : target.path;
    case 'commit':
      return target.sha;
    case 'branch':
      return target.name;
    case 'commit-message':
      return target.message.trim();
  }
}

/**
 * A commit message with the Jira key of the branch (`branchJiraKey` of the kit), when it does
 * not name it yet: the key ends the message, on its own line (Gitsune and Jira find it
 * anywhere in the message).
 */
export function withJiraKey(message: string, key: string | null): string {
  const text = message.trim();
  if (!key || new RegExp(`\\b${key}\\b`).test(text)) return text;
  return `${text}\n\n${key}`;
}
