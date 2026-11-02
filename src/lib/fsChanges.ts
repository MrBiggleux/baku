// Live sync with the file system (issues #14, #16): what a batch of changes on disk
// (`FsEvent`) means for what the UI shows. Pure functions, tested (fsChanges.test.ts); the
// dispatch is in store/fsWatch.ts.
import type { DirListings } from './explorerTree';
import type { FileEntry } from './types';

/**
 * Explorer listings to read again after a batch: the loaded ones among the changed directories
 * (`null`: all of them). Listings never loaded stay so (read when expanded); listings being
 * loaded are left alone (their answer comes anyway).
 */
export function listingsToReload(dirs: DirListings, changed: readonly string[] | null): string[] {
  const loaded = Object.keys(dirs).filter((dir) => dirs[dir] !== 'loading');
  if (changed === null) return loaded;
  const wanted = new Set(changed);
  return loaded.filter((dir) => wanted.has(dir));
}

/** Same entries, in the same order: the store is not rewritten (no re-render for nothing). */
export function sameListing(a: readonly FileEntry[], b: readonly FileEntry[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (e, i) =>
        e.path === b[i].path &&
        e.name === b[i].name &&
        e.isDir === b[i].isDir &&
        e.ignored === b[i].ignored,
    )
  );
}

/** Does a batch (`files`, `null`: everything) touch this path? */
export function touches(files: readonly string[] | null, path: string): boolean {
  return files === null || files.includes(path);
}

/**
 * Fingerprint of a text (cyrb53, 53 bits): what an open document last read from or wrote to
 * the disk, without keeping a second copy of its text.
 */
export function hashText(text: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/**
 * What to do with an open document whose file changed on disk: nothing when the disk holds
 * what the editor last read or saved (its own save, a touch), a silent reload when the
 * document has no unsaved changes, otherwise ask the user (`conflict`).
 */
export function diskChangeAction(
  dirty: boolean,
  knownHash: number,
  diskHash: number,
): 'none' | 'reload' | 'conflict' {
  if (knownHash === diskHash) return 'none';
  return dirty ? 'conflict' : 'reload';
}

/**
 * The smallest single replacement turning `before` into `after` (common start and end kept):
 * applied to the editor model, the cursor and the scroll stay where they are outside the
 * changed part. `null` when the texts are equal. Offsets are in UTF-16 code units.
 */
export function minimalEdit(
  before: string,
  after: string,
): { start: number; end: number; text: string } | null {
  if (before === after) return null;
  const max = Math.min(before.length, after.length);
  let start = 0;
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  let tail = 0;
  while (
    tail < max - start &&
    before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)
  )
    tail++;
  // Never split a surrogate pair or a CRLF.
  const split = (text: string, at: number) => {
    const code = text.charCodeAt(at);
    return (code >= 0xdc00 && code <= 0xdfff) || (text[at] === '\n' && text[at - 1] === '\r');
  };
  while (start > 0 && (split(before, start) || split(after, start))) start--;
  while (tail > 0 && (split(before, before.length - tail) || split(after, after.length - tail)))
    tail--;
  return { start, end: before.length - tail, text: after.slice(start, after.length - tail) };
}
