/*
 * Simulated Git repository of the demo engine (issue #75): Contoso.Shop is a repository on the
 * branch `feature/SHOP-142-order-paging` (2 ahead, 1 behind); the other demo workspaces are not
 * repositories (nothing is shown for them, as with the real engine). HEAD is the original text
 * of each demo file, a few files having a different HEAD version (work of the branch), so the
 * gutter, the explorer and the blame show changes, and every edit of the session too.
 */
import type { GitBackend } from '../git/backend';
import type {
  BlameCommit,
  BlameHunk,
  BranchInfo,
  FileBlame,
  FileCommit,
  FileState,
  GitInfo,
  GitStatusEntry,
  LineChange,
} from '../git/types';
import { demoContent, isFile } from './demoFs';

const SHOP = '/demo/contoso-shop';
const ORDERS = 'src/Contoso.Shop.Api/Controllers/OrdersController.cs';

/** HEAD version of the files the branch changed: from their current (original) text. */
const HEAD_EDITS: Record<string, (text: string) => string> = {
  [ORDERS]: (text) =>
    text
      .replace('private const int MaxPageSize = 100;', 'private const int MaxPageSize = 50;')
      .replace(
        '        if (page < 1 || pageSize is < 1 or > MaxPageSize)\n            return BadRequest($"pageSize must be between 1 and {MaxPageSize}.");\n\n',
        '',
      )
      .replace(
        '    [HttpGet("{id:guid}")]',
        '    // TODO: return 404 with a problem details body.\n    [HttpGet("{id:guid}")]',
      ),
  'README.md': (text) => text.replace('**.NET 9 SDK**', '**.NET 8 SDK**'),
  'src/Contoso.Shop.Domain/Orders/OrderService.cs': (text) =>
    text.split('\n').slice(0, -4).join('\n') + '\n',
};

/** Paths absent from HEAD. */
const ADDED = new Set(['src/shop-web/src/app/orders/orders.service.spec.ts']);
const UNTRACKED = new Set(['docs/adr/0001-modular-monolith.md']);
/** States that the text alone cannot give. */
const FIXED: Record<string, FileState> = {
  'tests/Contoso.Shop.Tests/Products/ProductTests.cs': 'renamed',
  'src/Contoso.Shop.Infrastructure/Migrations/20261012_Initial.cs': 'conflicted',
};
/** Paths of the whole status: the branch's, and those changed or asked about in the session. */
const known = new Set([...Object.keys(HEAD_EDITS), ...ADDED, ...UNTRACKED, ...Object.keys(FIXED)]);

const HEAD = 'e3b1c9a47d2f8c1b6a0e5d4c3b2a19f8e7d6c5b4';

async function originalText(path: string): Promise<string | undefined> {
  const files = await import('./demoFiles');
  return files.DEMO_CONTENTS[SHOP]?.[path];
}

/** Text of a file in HEAD; `undefined`: not in HEAD (or unknown to the demo). */
async function headText(path: string): Promise<string | undefined> {
  if (ADDED.has(path) || UNTRACKED.has(path)) return undefined;
  const original = await originalText(path);
  if (original === undefined) return undefined;
  return HEAD_EDITS[path]?.(original) ?? original;
}

async function stateOf(path: string): Promise<FileState | null> {
  if (FIXED[path]) return FIXED[path];
  if (!isFile(SHOP, path)) return (await originalText(path)) !== undefined ? 'deleted' : null;
  if (ADDED.has(path)) return 'added';
  if (UNTRACKED.has(path)) return 'untracked';
  const head = await headText(path);
  if (head === undefined) return null;
  return (await demoContent(SHOP, path)) === head ? null : 'modified';
}

/** Line hunks between two texts (an LCS of the lines; the demo files are small). */
export function diffLines(oldText: string, newText: string): LineChange[] {
  const a = oldText.split('\n');
  const b = newText.split('\n');
  if (a.at(-1) === '') a.pop();
  if (b.at(-1) === '') b.pop();
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const n = endA - start;
  const m = endB - start;
  if (!n && !m) return [];
  if (n * m > 4_000_000)
    return [{ kind: 'modified', start: start + 1, count: m, oldLines: a.slice(start, endA) }];
  // lcs[i][j]: longest common subsequence of a[start+i..endA] and b[start+j..endB].
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] =
        a[start + i] === b[start + j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: LineChange[] = [];
  let hunk: { start: number; count: number; oldLines: string[] } | null = null;
  const flush = () => {
    if (!hunk) return;
    const kind = !hunk.oldLines.length ? 'added' : !hunk.count ? 'deleted' : 'modified';
    out.push({ kind, ...hunk });
    hunk = null;
  };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[start + i] === b[start + j]) {
      flush();
      i++;
      j++;
    } else if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) {
      hunk ??= { start: start + j + 1, count: 0, oldLines: [] };
      hunk.count++;
      j++;
    } else {
      hunk ??= { start: start + j + 1, count: 0, oldLines: [] };
      hunk.oldLines.push(a[start + i]);
      i++;
    }
  }
  flush();
  return out;
}

const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);
/** Fictitious commits of the blame, newest first. */
const COMMITS: Omit<BlameCommit, 'time'>[] = [
  {
    id: HEAD,
    author: 'Mira Okafor',
    email: 'mira@contoso.example',
    summary: 'SHOP-142 Validate the page size of the orders list',
  },
  {
    id: 'b7d0e2f19a8c3b4d5e6f7a8b9c0d1e2f3a4b5c6d',
    author: 'Lars Lindqvist',
    email: 'lars@contoso.example',
    summary: 'SHOP-131 Log the created orders',
  },
  {
    id: '91c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0',
    author: 'Ana Ribeiro',
    email: 'ana@contoso.example',
    summary: 'Cancel an order unless it is shipped',
  },
  {
    id: '4f5e6d7c8b9a0f1e2d3c4b5a6f7e8d9c0b1a2f3e',
    author: 'Mira Okafor',
    email: 'mira@contoso.example',
    summary: 'Initial import of the orders API',
  },
];
const AGES = [2, 9, 23, 61];

async function demoBlame(path: string, content: string): Promise<FileBlame> {
  const lines = content.split('\n').length - (content.endsWith('\n') ? 1 : 0);
  const head = await headText(path);
  if (head === undefined && !ADDED.has(path) && !UNTRACKED.has(path))
    return { hunks: [], commits: [], unavailable: true };
  const uncommitted = new Set<number>();
  for (const change of head === undefined ? [{ start: 1, count: lines }] : diffLines(head, content))
    for (let l = change.start; l < change.start + change.count; l++) uncommitted.add(l);
  // Committed lines: runs of 3 to 9 lines, from older to newer commits, fixed by the path.
  let seed = [...path].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const hunks: BlameHunk[] = [];
  let line = 1;
  while (line <= lines) {
    if (uncommitted.has(line)) {
      let count = 0;
      while (uncommitted.has(line + count)) count++;
      hunks.push({ commit: null, start: line, lines: count, origPath: path, origStart: line });
      line += count;
      continue;
    }
    seed = (seed * 1103515245 + 12345) >>> 0;
    let count = 3 + (seed % 7);
    for (let k = 0; k < count; k++)
      if (uncommitted.has(line + k) || line + k > lines) {
        count = k;
        break;
      }
    const commit = COMMITS[line < 12 ? 3 : seed % COMMITS.length];
    hunks.push({ commit: commit.id, start: line, lines: count, origPath: path, origStart: line });
    line += count;
  }
  const used = new Set(hunks.map((h) => h.commit));
  return {
    hunks,
    commits: datedCommits().filter((c) => used.has(c.id)),
    unavailable: false,
  };
}

/** Commits of the demo with their time. */
const datedCommits = () => COMMITS.map((c, i) => ({ ...c, time: now() - AGES[i] * DAY }));

/**
 * Text of a file at a commit of the demo: HEAD's, older ones losing a few lines per commit (a
 * plausible history for the comparisons), `null` before the commit that added it.
 */
async function textAt(revision: string, path: string): Promise<string | null> {
  const head = await headText(path);
  if (head === undefined) return null;
  const id = revision.replace(/\^$/, '');
  const found = id === 'HEAD' ? 0 : COMMITS.findIndex((c) => c.id === id);
  if (found < 0) throw { code: 'not-found', subject: revision };
  const age = found + (revision.endsWith('^') ? 1 : 0);
  if (age >= COMMITS.length) return null;
  if (age === 0) return head;
  const lines = head.split('\n');
  return lines.filter((_, i) => i < 12 || (i * 7 + age * 13) % 17 > age * 2).join('\n');
}

/** Branches of the demo repository; the checked-out one changes with `checkout`. */
let currentBranch = 'feature/SHOP-142-order-paging';
const BRANCHES: Omit<BranchInfo, 'current'>[] = [
  {
    name: 'feature/SHOP-142-order-paging',
    remote: false,
    upstream: 'origin/feature/SHOP-142-order-paging',
    time: 0,
    summary: COMMITS[0].summary,
  },
  { name: 'main', remote: false, upstream: 'origin/main', time: 3, summary: 'Merge SHOP-131' },
  {
    name: 'release/2.4',
    remote: false,
    upstream: 'origin/release/2.4',
    time: 12,
    summary: 'Release 2.4.1',
  },
  {
    name: 'feature/SHOP-150-gift-wrap',
    remote: false,
    upstream: null,
    time: 20,
    summary: 'SHOP-150 Gift wrap option on the cart',
  },
  { name: 'origin/main', remote: true, upstream: null, time: 1, summary: 'SHOP-149 Faster search' },
  {
    name: 'origin/feature/SHOP-142-order-paging',
    remote: true,
    upstream: null,
    time: 2,
    summary: COMMITS[1].summary,
  },
  {
    name: 'origin/feature/SHOP-151-express-delivery',
    remote: true,
    upstream: null,
    time: 5,
    summary: 'SHOP-151 Express delivery fee',
  },
  { name: 'origin/release/2.4', remote: true, upstream: null, time: 12, summary: 'Release 2.4.1' },
];

/** Links "opened" in the demo (tests, screenshots). */
export const openedGitsuneLinks: string[] = [];

export const demoGit: GitBackend = {
  async info(root) {
    if (root !== SHOP) return null;
    const info: GitInfo = {
      repoRoot: SHOP,
      prefix: '',
      branch: currentBranch,
      head: HEAD,
      upstream: BRANCHES.find((b) => b.name === currentBranch)?.upstream ?? null,
      ahead: 2,
      behind: 1,
      operation: null,
    };
    return info;
  },
  async status(root, paths) {
    if (root !== SHOP) return { entries: [], truncated: false };
    for (const path of paths ?? []) known.add(path);
    const asked = paths ?? [...known];
    const entries: GitStatusEntry[] = [];
    for (const path of asked) {
      const state = await stateOf(path);
      if (state) entries.push({ path, state, directory: false });
    }
    entries.sort((x, y) => x.path.localeCompare(y.path));
    return { entries, truncated: false };
  },
  async lineChanges(root, path, content) {
    if (root !== SHOP) return [];
    const head = await headText(path);
    if (head !== undefined) return diffLines(head, content);
    if (!ADDED.has(path) && !UNTRACKED.has(path)) return [];
    const lines = content.split('\n').length - (content.endsWith('\n') ? 1 : 0);
    return lines ? [{ kind: 'added', start: 1, count: lines, oldLines: [] }] : [];
  },
  async blame(root, path, content) {
    if (root !== SHOP) return { hunks: [], commits: [], unavailable: true };
    return demoBlame(path, content);
  },
  async branches(root) {
    if (root !== SHOP) return [];
    return BRANCHES.map((b) => ({
      ...b,
      current: b.name === currentBranch,
      time: now() - b.time * DAY - 3600,
    }));
  },
  async checkout(root, name) {
    if (root !== SHOP) throw { code: 'not-found', subject: root };
    const local = name.replace(/^origin\//, '');
    // `main` changes OrdersController.cs, modified here: refused, as by libgit2.
    if (local === 'main' && (await stateOf(ORDERS)) === 'modified')
      throw { code: 'git-local-changes', subject: local, detail: ORDERS };
    if (!BRANCHES.some((b) => b.name === local))
      BRANCHES.push({ name: local, remote: false, upstream: name, time: 0, summary: '' });
    currentBranch = local;
  },
  async fileHistory(root, path, limit) {
    if (root !== SHOP || (await headText(path)) === undefined)
      return { commits: [], truncated: false };
    const dated = datedCommits();
    // Every demo commit changed the branch's files; the others, the first and an older one.
    const picked = HEAD_EDITS[path] ? dated : [dated[1], dated[3]];
    const commits: FileCommit[] = picked.map((commit, i) => ({
      commit,
      path,
      oldPath: null,
      change: i === picked.length - 1 ? 'added' : 'modified',
      parent: picked[i + 1]?.id ?? null,
    }));
    return { commits: commits.slice(0, limit), truncated: commits.length > limit };
  },
  async fileAt(root, revision, path) {
    if (root !== SHOP) return null;
    return textAt(revision, path);
  },
  watch: async () => {},
  unwatch: async () => {},
  onEvent: () => () => {},
  gitsuneInstalled: async () => true,
  async openGitsune(url) {
    openedGitsuneLinks.push(url);
  },
};
