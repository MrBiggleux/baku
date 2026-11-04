// Rows of the "Attach to a process" table (issue #67): my processes or all of them, those a
// debugger can attach to (.NET, Node.js) or every one, a filter on the text, sorting by a column,
// and the widths of the columns (as the Error List's, lib/errorList.ts). Pure functions, tested
// in processes.test.ts; the dialog is components/debug/AttachDialog.tsx.
import type { ProcessInfo, ProcessKind } from '../types';

/** Columns of the table; the title or command line takes the rest of the width. */
export type ProcessColumn = 'name' | 'pid' | 'title' | 'user' | 'kind' | 'session';
export const PROCESS_COLUMNS: readonly ProcessColumn[] = [
  'name',
  'pid',
  'title',
  'user',
  'kind',
  'session',
];

export type SizedProcessColumn = Exclude<ProcessColumn, 'title'>;
export type ProcessColumns = Record<SizedProcessColumn, number>;

export const DEFAULT_PROCESS_COLUMNS: ProcessColumns = {
  name: 190,
  pid: 64,
  user: 110,
  kind: 70,
  session: 70,
};
export const MIN_PROCESS_COLUMNS: ProcessColumns = {
  name: 80,
  pid: 48,
  user: 60,
  kind: 50,
  session: 50,
};
export const MAX_PROCESS_COLUMN = 520;

export interface ProcessSort {
  column: ProcessColumn;
  direction: 'asc' | 'desc';
}

/** What the table shows, kept between openings. */
export interface ProcessView {
  /** `mine`: the processes of the user running Baku (default). */
  scope: 'mine' | 'all';
  /** Only the processes a debugger attaches to (.NET, Node.js). */
  debuggable: boolean;
  sort: ProcessSort;
  columns: ProcessColumns;
}

export const DEFAULT_PROCESS_VIEW: ProcessView = {
  scope: 'mine',
  debuggable: true,
  sort: { column: 'name', direction: 'asc' },
  columns: DEFAULT_PROCESS_COLUMNS,
};

/** Width of a column within its bounds (whole pixels). */
export const clampProcessWidth = (column: SizedProcessColumn, width: number) =>
  Math.round(Math.min(MAX_PROCESS_COLUMN, Math.max(MIN_PROCESS_COLUMNS[column], width)));

/** A saved view made valid (a missing or broken value takes the default). */
export function validProcessView(saved: Partial<ProcessView> | null | undefined): ProcessView {
  const columns = { ...DEFAULT_PROCESS_COLUMNS };
  for (const column of Object.keys(columns) as SizedProcessColumn[]) {
    const width = saved?.columns?.[column];
    if (typeof width === 'number' && Number.isFinite(width))
      columns[column] = clampProcessWidth(column, width);
  }
  const sort = saved?.sort;
  return {
    scope: saved?.scope === 'all' ? 'all' : 'mine',
    debuggable: saved?.debuggable !== false,
    sort:
      sort && PROCESS_COLUMNS.includes(sort.column) && ['asc', 'desc'].includes(sort.direction)
        ? { column: sort.column, direction: sort.direction }
        : DEFAULT_PROCESS_VIEW.sort,
    columns,
  };
}

/**
 * A debugger attaches to it: netcoredbg (.NET) or js-debug (Node.js). A .NET Framework process
 * is listed with them but cannot be attached: netcoredbg only debugs the CoreCLR (issue #73).
 */
export const debuggable = (process: ProcessInfo) =>
  process.kind === 'dotnet' || process.kind === 'node';

/** Text of the third column: the window's title, else the command line. */
export const titleOf = (process: ProcessInfo) => process.title || process.commandLine;

const KIND_RANK: Record<ProcessKind, number> = { dotnet: 0, node: 1, netfx: 2, other: 3 };

/** Natural order without case (`App2` before `App10`); one collator, comparing is hot. */
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function compare(column: ProcessColumn, a: ProcessInfo, b: ProcessInfo): number {
  switch (column) {
    case 'pid':
      return a.pid - b.pid;
    case 'kind':
      return KIND_RANK[a.kind] - KIND_RANK[b.kind];
    case 'session': {
      // Sessions are numbers on Windows and Linux: compared as such.
      const na = Number(a.session);
      const nb = Number(b.session);
      return a.session && b.session && Number.isFinite(na) && Number.isFinite(nb)
        ? na - nb
        : collator.compare(a.session, b.session);
    }
    case 'title':
      return collator.compare(titleOf(a), titleOf(b));
    default:
      return collator.compare(a[column], b[column]);
  }
}

/**
 * Rows of the table: the processes of the scope (all of them when the system marked none as
 * mine: it could not tell), the debuggable ones only if asked, matching the filter (name, pid,
 * title, command line, user), sorted by a column then by name and pid.
 */
export function processRows(
  processes: readonly ProcessInfo[],
  view: Pick<ProcessView, 'scope' | 'debuggable' | 'sort'>,
  query: string,
): ProcessInfo[] {
  const q = query.trim().toLowerCase();
  const mineOnly = view.scope === 'mine' && processes.some((p) => p.mine);
  const rows = processes.filter(
    (p) =>
      (!mineOnly || p.mine) &&
      (!view.debuggable || p.kind !== 'other') &&
      (!q ||
        String(p.pid).includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.commandLine.toLowerCase().includes(q) ||
        p.user.toLowerCase().includes(q)),
  );
  const sign = view.sort.direction === 'asc' ? 1 : -1;
  return rows.sort(
    (a, b) =>
      sign * compare(view.sort.column, a, b) || collator.compare(a.name, b.name) || a.pid - b.pid,
  );
}

/** Sort after a click on a column header: the same column flips, another starts ascending. */
export const nextProcessSort = (sort: ProcessSort, column: ProcessColumn): ProcessSort =>
  sort.column === column
    ? { column, direction: sort.direction === 'asc' ? 'desc' : 'asc' }
    : { column, direction: 'asc' };

/** Text of a sized column for a process (to fit its width to the content). */
export function processCell(
  column: SizedProcessColumn,
  process: ProcessInfo,
  kindLabel: (kind: ProcessKind) => string,
): string {
  switch (column) {
    case 'pid':
      return String(process.pid);
    case 'kind':
      return kindLabel(process.kind);
    default:
      return process[column];
  }
}

/** Width fitting a column to its header and cells (`measure` in px), within its bounds. */
export function fitProcessWidth(
  column: SizedProcessColumn,
  header: string,
  cells: Iterable<string>,
  measure: (text: string, header: boolean) => number,
  padding = 16,
): number {
  let widest = measure(header, true);
  const seen = new Set<string>();
  for (const text of cells) {
    if (!text || seen.has(text)) continue;
    seen.add(text);
    widest = Math.max(widest, measure(text, false));
  }
  return clampProcessWidth(column, Math.ceil(widest + padding));
}
