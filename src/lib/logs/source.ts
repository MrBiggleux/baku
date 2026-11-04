// "Jump to source" from a log (issue #57): a location printed by the program (absolute, relative
// to its folder, or written by another machine: `/src/App/Orders.cs` of a container build) brought
// back to a file of the workspace. Pure, tested; the search of candidates is the caller's.
import { toWorkspacePath } from '../diagnostics';
import type { AttachedFolder } from '../types';

const segments = (path: string) => path.replace(/\\/g, '/').split('/').filter(Boolean);

/** File name of a printed path. */
export const fileNameOf = (path: string) => segments(path).at(-1) ?? path;

/**
 * Candidate of the workspace (relative paths) that shares the longest end with the printed path
 * (`/src/Contoso.Shop.Api/Controllers/OrdersController.cs` → `src/Contoso.Shop.Api/Controllers/
 * OrdersController.cs`); at least the file name; the shortest path on a tie. `null` if none.
 */
export function bestSuffixMatch(printed: string, candidates: readonly string[]): string | null {
  const wanted = segments(printed).map((s) => s.toLowerCase());
  let best: { path: string; score: number } | null = null;
  for (const candidate of candidates) {
    const parts = segments(candidate).map((s) => s.toLowerCase());
    let score = 0;
    while (
      score < parts.length &&
      score < wanted.length &&
      parts[parts.length - 1 - score] === wanted[wanted.length - 1 - score]
    )
      score++;
    if (
      score > 0 &&
      (!best || score > best.score || (score === best.score && candidate.length < best.path.length))
    )
      best = { path: candidate, score };
  }
  return best?.path ?? null;
}

/** A printed location inside the workspace or one of its attached folders, or `null`. */
export const workspaceLocation = (
  root: string,
  cwd: string,
  printed: string,
  attached: readonly AttachedFolder[],
) => toWorkspacePath(root, cwd || root, printed, attached);
