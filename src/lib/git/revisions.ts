// A file at a Git revision, as a side of a comparison (lib/compare/documents.ts): `git:` documents,
// read-only, read by the engine (`backend.git.fileAt`) and never written. `location` is the
// workspace document the revision belongs to (its root says which repository to read), `path`
// the file in the repository at that revision (a renamed file had another path). Pure, tested.

export const GIT_PREFIX = 'git:';

export interface GitRevision {
  /** `HEAD`, a commit id, or `<id>^` (its first parent). */
  revision: string;
  /** Document of the workspace (relative to the root, or `@<id>/…`). */
  location: string;
  /** Path of the file in the repository at that revision. */
  path: string;
}

export const isGitSide = (side: string) => side.startsWith(GIT_PREFIX);

/** `git:<revision>:<location>:<path>`, the location and the path URI-encoded. */
export const gitSide = ({ revision, location, path }: GitRevision) =>
  `${GIT_PREFIX}${revision}:${encodeURIComponent(location)}:${encodeURIComponent(path)}`;

export function parseGitSide(side: string): GitRevision | null {
  if (!isGitSide(side)) return null;
  const parts = side.slice(GIT_PREFIX.length).split(':');
  if (parts.length !== 3 || !/^(HEAD|[0-9a-f]{7,40})\^?$/.test(parts[0])) return null;
  try {
    const [location, path] = [decodeURIComponent(parts[1]), decodeURIComponent(parts[2])];
    return location && path ? { revision: parts[0], location, path } : null;
  } catch {
    return null;
  }
}

/** Short name of a revision: `HEAD`, `a1b2c3d`, `a1b2c3d^`. */
export const shortRevision = (revision: string) =>
  revision.startsWith('HEAD')
    ? revision
    : revision.slice(0, 7) + (revision.endsWith('^') ? '^' : '');

/** Path in the repository of a document of the main root (`prefix`: the root in the repository). */
export const repoPathOf = (prefix: string, path: string) => (prefix ? `${prefix}/${path}` : path);
