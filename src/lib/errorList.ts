// Rows of the Error List (issue #40): filters, sorting by a column, groups (project, file, code,
// severity) flattened with their diagnostics into the one virtualised list, and the widths of the
// columns. Pure functions, tested in errorList.test.ts; the panel is
// components/build/ErrorListPanel.tsx.
import type { Diagnostic, Severity } from './diagnostics';

/** Sortable columns (the severity icon column too: it sorts by severity, the default). */
export type SortColumn = 'severity' | 'code' | 'description' | 'project' | 'file' | 'line';
export type SortDirection = 'asc' | 'desc';

export interface ErrorListSort {
  column: SortColumn;
  direction: SortDirection;
}

/** Default order: errors, then warnings, then messages (each by file and line). */
export const DEFAULT_SORT: ErrorListSort = { column: 'severity', direction: 'asc' };

export type GroupBy = 'none' | 'project' | 'file' | 'code' | 'severity';

export const GROUP_BY: readonly GroupBy[] = ['none', 'project', 'file', 'code', 'severity'];

/** Columns with a width; the description takes the rest. */
export type SizedColumn = 'code' | 'project' | 'file' | 'line';

export type ErrorListColumns = Record<SizedColumn, number>;

export const DEFAULT_COLUMNS: ErrorListColumns = { code: 78, project: 170, file: 200, line: 52 };

export const MIN_COLUMN_WIDTHS: ErrorListColumns = { code: 48, project: 70, file: 70, line: 40 };

export const MAX_COLUMN_WIDTH = 640;

/** Width of a column kept within its bounds (whole pixels). */
export const clampWidth = (column: SizedColumn, width: number) =>
  Math.round(Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTHS[column], width)));

/** Saved widths made valid (a missing or broken value takes the default). */
export function validColumns(
  saved: Partial<ErrorListColumns> | null | undefined,
): ErrorListColumns {
  const out = { ...DEFAULT_COLUMNS };
  for (const column of Object.keys(DEFAULT_COLUMNS) as SizedColumn[]) {
    const width = saved?.[column];
    if (typeof width === 'number' && Number.isFinite(width))
      out[column] = clampWidth(column, width);
  }
  return out;
}

/** The file of a diagnostic: in the workspace, or as printed when outside. */
export const fileOf = (d: Diagnostic) => d.file ?? d.printedFile ?? '';

/** `src/App/Program.cs` → `Program.cs`. */
export const baseName = (path: string) => path.split(/[\\/]/).pop() ?? '';

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, message: 2 };

/** Natural order without case (`CS2` before `CS10`). One collator: comparing is hot. */
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Tie-breakers, always in the same direction: severity, file, line, column. */
function tieBreak(a: Diagnostic, b: Diagnostic): number {
  return (
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
    collator.compare(fileOf(a), fileOf(b)) ||
    a.line - b.line ||
    a.column - b.column
  );
}

function primary(column: SortColumn, a: Diagnostic, b: Diagnostic): number {
  switch (column) {
    case 'severity':
      return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    case 'code':
      return collator.compare(a.code, b.code);
    case 'description':
      return collator.compare(a.message, b.message);
    case 'project':
      return collator.compare(a.projectName, b.projectName);
    case 'file':
      return collator.compare(fileOf(a), fileOf(b));
    case 'line':
      return a.line - b.line;
  }
}

/**
 * Diagnostics sorted by a column (a new array). Equal values keep the tie-breakers; the sort is
 * stable, so identical diagnostics stay in order of appearance.
 */
export function sortDiagnostics(list: readonly Diagnostic[], sort: ErrorListSort): Diagnostic[] {
  const sign = sort.direction === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => sign * primary(sort.column, a, b) || tieBreak(a, b));
}

/** Diagnostics of the shown severities whose code, text, project or file contains `query`. */
export function filterDiagnostics(
  list: readonly Diagnostic[],
  shown: Readonly<Record<Severity, boolean>>,
  query: string,
): Diagnostic[] {
  const text = query.trim().toLowerCase();
  return list.filter(
    (d) =>
      shown[d.severity] &&
      (!text ||
        `${d.code} ${d.message} ${d.projectName} ${fileOf(d)}`.toLowerCase().includes(text)),
  );
}

export interface GroupRow {
  kind: 'group';
  /** `g:<grouping>:<value>`: also the key of its collapse state. */
  key: string;
  /** What the diagnostics share: project path, file, code or severity ('' when unknown). */
  value: string;
  /** First diagnostic of the group (its project name, its severity…). */
  first: Diagnostic;
  count: number;
  errors: number;
  warnings: number;
  messages: number;
  expanded: boolean;
}

export interface DiagnosticRow {
  kind: 'diagnostic';
  key: string;
  diagnostic: Diagnostic;
  /** In a group (indented, level 2). */
  grouped: boolean;
}

export type ErrorListRow = GroupRow | DiagnosticRow;

function groupValue(groupBy: Exclude<GroupBy, 'none'>, d: Diagnostic): string {
  switch (groupBy) {
    case 'project':
      return d.project ?? '';
    case 'file':
      return fileOf(d);
    case 'code':
      return d.code;
    case 'severity':
      return d.severity;
  }
}

/** Order of the groups: by name (project name, file, code) or by severity; unknown last. */
function compareGroups(
  groupBy: Exclude<GroupBy, 'none'>,
  a: GroupRow,
  b: GroupRow,
  sort: ErrorListSort,
): number {
  if (!a.value !== !b.value) return a.value ? -1 : 1;
  if (groupBy === 'severity')
    return SEVERITY_RANK[a.first.severity] - SEVERITY_RANK[b.first.severity];
  const name = (g: GroupRow) => (groupBy === 'project' ? g.first.projectName : g.value);
  // Sorting by the grouped column orders the groups in its direction.
  const sign = sort.column === groupBy && sort.direction === 'desc' ? -1 : 1;
  return sign * collator.compare(name(a), name(b)) || collator.compare(a.value, b.value);
}

export interface ErrorListOptions {
  shown: Readonly<Record<Severity, boolean>>;
  query: string;
  sort: ErrorListSort;
  groupBy: GroupBy;
  /** Keys of the collapsed groups. */
  collapsed: ReadonlySet<string>;
}

/**
 * Rows of the list: the filtered diagnostics, sorted; when grouped, each group row followed by
 * its diagnostics unless it is collapsed. Row objects are new, diagnostics keep their identity.
 */
export function errorListRows(
  diagnostics: readonly Diagnostic[],
  options: ErrorListOptions,
): ErrorListRow[] {
  const sorted = sortDiagnostics(
    filterDiagnostics(diagnostics, options.shown, options.query),
    options.sort,
  );
  const { groupBy } = options;
  if (groupBy === 'none')
    return sorted.map((d) => ({ kind: 'diagnostic', key: d.key, diagnostic: d, grouped: false }));

  const groups = new Map<string, { row: GroupRow; items: Diagnostic[] }>();
  for (const d of sorted) {
    const value = groupValue(groupBy, d);
    let group = groups.get(value);
    if (!group) {
      const key = `g:${groupBy}:${value}`;
      group = {
        row: {
          kind: 'group',
          key,
          value,
          first: d,
          count: 0,
          errors: 0,
          warnings: 0,
          messages: 0,
          expanded: !options.collapsed.has(key),
        },
        items: [],
      };
      groups.set(value, group);
    }
    group.items.push(d);
    group.row.count++;
    if (d.severity === 'error') group.row.errors++;
    else if (d.severity === 'warning') group.row.warnings++;
    else group.row.messages++;
  }

  const rows: ErrorListRow[] = [];
  const ordered = [...groups.values()].sort((a, b) =>
    compareGroups(groupBy, a.row, b.row, options.sort),
  );
  for (const { row, items } of ordered) {
    rows.push(row);
    if (row.expanded)
      for (const d of items)
        rows.push({ kind: 'diagnostic', key: d.key, diagnostic: d, grouped: true });
  }
  return rows;
}

/** Collapse state after opening (`open`), closing or toggling a group. */
export function toggleGroup(
  collapsed: ReadonlySet<string>,
  key: string,
  open?: boolean,
): ReadonlySet<string> {
  const isOpen = !collapsed.has(key);
  if (open === isOpen) return collapsed;
  const next = new Set(collapsed);
  if (isOpen) next.add(key);
  else next.delete(key);
  return next;
}

/** All the groups of the rows collapsed (the "Collapse all" button). */
export const collapseAll = (rows: readonly ErrorListRow[]): ReadonlySet<string> =>
  new Set(rows.filter((r) => r.kind === 'group').map((r) => r.key));

/** Sort after a click on a column header: the same column flips, another starts ascending. */
export const nextSort = (sort: ErrorListSort, column: SortColumn): ErrorListSort =>
  sort.column === column
    ? { column, direction: sort.direction === 'asc' ? 'desc' : 'asc' }
    : { column, direction: 'asc' };

/** Text shown in a column for a diagnostic (to fit its width to the content). */
export function cellText(column: SizedColumn, d: Diagnostic): string {
  switch (column) {
    case 'code':
      return d.code;
    case 'project':
      return d.projectName;
    case 'file':
      return baseName(fileOf(d));
    case 'line':
      return d.line ? String(d.line) : '';
  }
}

/**
 * Width fitting a column to its content: the widest of the header and the cells (measured by
 * `measure`, in px) plus `padding`, within the bounds of the column.
 */
export function fitWidth(
  column: SizedColumn,
  header: string,
  diagnostics: readonly Diagnostic[],
  measure: (text: string, header: boolean) => number,
  padding = 16,
): number {
  let widest = measure(header, true);
  const seen = new Set<string>();
  for (const d of diagnostics) {
    const text = cellText(column, d);
    // Many diagnostics share a project or a code: each text is measured once.
    if (!text || seen.has(text)) continue;
    seen.add(text);
    widest = Math.max(widest, measure(text, false));
  }
  return clampWidth(column, Math.ceil(widest + padding));
}
