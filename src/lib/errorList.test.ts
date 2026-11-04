import { describe, expect, it } from 'vitest';
import type { Diagnostic, Severity } from './diagnostics';
import {
  collapseAll,
  errorListRows,
  fitWidth,
  nextSort,
  sortDiagnostics,
  toggleGroup,
  validColumns,
  DEFAULT_COLUMNS,
  DEFAULT_SORT,
  type ErrorListOptions,
  type ErrorListRow,
} from './errorList';

let n = 0;
function diag(
  severity: Severity,
  code: string,
  project: string | null,
  file: string | null,
  line: number,
  message = `message ${code}`,
): Diagnostic {
  return {
    key: `${severity}-${code}-${file}-${line}-${n++}`,
    severity,
    code,
    message,
    project,
    projectName: project
      ? project
          .split('/')
          .pop()!
          .replace(/\.csproj$/, '')
      : '',
    file,
    printedFile: file,
    line,
    column: 1,
  };
}

const api = 'src/Api/Api.csproj';
const domain = 'src/Domain/Domain.csproj';
const w1 = diag('warning', 'CA2007', domain, 'src/Domain/Order.cs', 42);
const e1 = diag('error', 'CS0246', api, 'src/Api/Program.cs', 13);
const w2 = diag('warning', 'CA1848', api, 'src/Api/Orders.cs', 48);
const m1 = diag('message', 'NETSDK1057', null, null, 0, 'Preview SDK');
const w3 = diag('warning', 'CS8618', domain, 'src/Domain/Order.cs', 7);
const all = [w1, e1, w2, m1, w3];

const options = (patch: Partial<ErrorListOptions> = {}): ErrorListOptions => ({
  shown: { error: true, warning: true, message: true },
  query: '',
  sort: DEFAULT_SORT,
  groupBy: 'none',
  collapsed: new Set(),
  ...patch,
});

/** Rows as short labels: `[group value count]` or the code of a diagnostic. */
const show = (rows: ErrorListRow[]) =>
  rows.map((r) =>
    r.kind === 'group'
      ? `[${r.value || '-'} ${r.count}${r.expanded ? '' : ' closed'}]`
      : r.diagnostic.code,
  );

describe('errorList', () => {
  it('sorts by severity by default, then by file and line', () => {
    expect(sortDiagnostics(all, DEFAULT_SORT).map((d) => d.code)).toEqual([
      'CS0246',
      'CA1848',
      'CS8618',
      'CA2007',
      'NETSDK1057',
    ]);
  });

  it('sorts by a column in both directions, ties broken by severity, file and line', () => {
    const codes = (column: 'code' | 'project' | 'line', direction: 'asc' | 'desc') =>
      sortDiagnostics(all, { column, direction }).map((d) => d.code);
    expect(codes('code', 'asc')).toEqual(['CA1848', 'CA2007', 'CS0246', 'CS8618', 'NETSDK1057']);
    expect(codes('code', 'desc')).toEqual(['NETSDK1057', 'CS8618', 'CS0246', 'CA2007', 'CA1848']);
    // Same project: the error first, then by file and line (whatever the direction).
    expect(codes('project', 'asc')).toEqual(['NETSDK1057', 'CS0246', 'CA1848', 'CS8618', 'CA2007']);
    expect(codes('project', 'desc')).toEqual([
      'CS8618',
      'CA2007',
      'CS0246',
      'CA1848',
      'NETSDK1057',
    ]);
    expect(codes('line', 'desc')).toEqual(['CA1848', 'CA2007', 'CS0246', 'CS8618', 'NETSDK1057']);
    // Natural order of the numbers in the codes.
    const ten = diag('warning', 'CS10', null, null, 0);
    const two = diag('warning', 'CS2', null, null, 0);
    expect(sortDiagnostics([ten, two], { column: 'code', direction: 'asc' })).toEqual([two, ten]);
  });

  it('flips the direction on the same column, starts ascending on another', () => {
    expect(nextSort(DEFAULT_SORT, 'severity')).toEqual({ column: 'severity', direction: 'desc' });
    expect(nextSort({ column: 'file', direction: 'desc' }, 'line')).toEqual({
      column: 'line',
      direction: 'asc',
    });
  });

  it('groups by project, with counts, severities and the unknown project last', () => {
    const rows = errorListRows(all, options({ groupBy: 'project' }));
    expect(show(rows)).toEqual([
      `[${api} 2]`,
      'CS0246',
      'CA1848',
      `[${domain} 2]`,
      'CS8618',
      'CA2007',
      '[- 1]',
      'NETSDK1057',
    ]);
    const first = rows[0];
    expect(first.kind === 'group' && [first.errors, first.warnings, first.messages]).toEqual([
      1, 1, 0,
    ]);
    expect(rows.filter((r) => r.kind === 'diagnostic').every((r) => r.grouped)).toBe(true);
    // Sorting by project, descending, reverses the groups.
    const desc = errorListRows(
      all,
      options({ groupBy: 'project', sort: { column: 'project', direction: 'desc' } }),
    );
    expect(show(desc).filter((s) => s.startsWith('['))).toEqual([
      `[${domain} 2]`,
      `[${api} 2]`,
      '[- 1]',
    ]);
  });

  it('groups by severity, file and code', () => {
    expect(
      show(errorListRows(all, options({ groupBy: 'severity' }))).filter((s) => s.startsWith('[')),
    ).toEqual(['[error 1]', '[warning 3]', '[message 1]']);
    expect(show(errorListRows(all, options({ groupBy: 'file' }))).slice(0, 3)).toEqual([
      '[src/Api/Orders.cs 1]',
      'CA1848',
      '[src/Api/Program.cs 1]',
    ]);
    expect(show(errorListRows(all, options({ groupBy: 'code' }))).slice(0, 2)).toEqual([
      '[CA1848 1]',
      'CA1848',
    ]);
  });

  it('hides the diagnostics of collapsed groups, and expands or collapses all', () => {
    const key = `g:project:${api}`;
    let collapsed = toggleGroup(new Set(), key);
    expect(collapsed.has(key)).toBe(true);
    expect(toggleGroup(collapsed, key, false)).toBe(collapsed);
    const rows = errorListRows(all, options({ groupBy: 'project', collapsed }));
    expect(show(rows)).toEqual([
      `[${api} 2 closed]`,
      `[${domain} 2]`,
      'CS8618',
      'CA2007',
      '[- 1]',
      'NETSDK1057',
    ]);
    collapsed = collapseAll(rows);
    expect(show(errorListRows(all, options({ groupBy: 'project', collapsed })))).toEqual([
      `[${api} 2 closed]`,
      `[${domain} 2 closed]`,
      '[- 1 closed]',
    ]);
    collapsed = toggleGroup(collapsed, key, true);
    expect(collapsed.has(key)).toBe(false);
  });

  it('combines the severity and text filters with sorting and groups', () => {
    const rows = errorListRows(
      all,
      options({
        shown: { error: true, warning: true, message: false },
        query: 'order',
        groupBy: 'project',
        sort: { column: 'line', direction: 'asc' },
      }),
    );
    expect(show(rows)).toEqual([`[${api} 1]`, 'CA1848', `[${domain} 2]`, 'CS8618', 'CA2007']);
    expect(show(errorListRows(all, options({ query: 'PREVIEW' })))).toEqual(['NETSDK1057']);
    expect(
      errorListRows(all, options({ shown: { error: false, warning: false, message: false } })),
    ).toEqual([]);
  });

  it('fits a column to its widest text, within its bounds', () => {
    const measure = (text: string, header: boolean) => text.length * 7 + (header ? 20 : 0);
    // "Project" header: 7 × 7 + 20 = 69; "Domain": 42 → 69 + 16 padding.
    expect(fitWidth('project', 'Project', all, measure)).toBe(85);
    expect(fitWidth('line', 'L', all, () => 1)).toBe(40);
    expect(fitWidth('file', 'File', all, () => 5000)).toBe(640);
  });

  it('repairs saved widths', () => {
    expect(validColumns(undefined)).toEqual(DEFAULT_COLUMNS);
    expect(validColumns({ code: 10, project: Number.NaN, file: 300.4 })).toEqual({
      ...DEFAULT_COLUMNS,
      code: 48,
      file: 300,
    });
  });
});
