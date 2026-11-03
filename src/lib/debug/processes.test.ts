import { describe, expect, it } from 'vitest';
import type { ProcessInfo } from '../types';
import {
  fitProcessWidth,
  nextProcessSort,
  processCell,
  processRows,
  titleOf,
  validProcessView,
  DEFAULT_PROCESS_VIEW,
  MAX_PROCESS_COLUMN,
} from './processes';

const process = (patch: Partial<ProcessInfo> & Pick<ProcessInfo, 'pid' | 'name'>): ProcessInfo => ({
  commandLine: `/usr/bin/${patch.name}`,
  title: '',
  user: 'dev',
  mine: true,
  session: '3120',
  kind: 'other',
  ...patch,
});

const PROCESSES = [
  process({ pid: 4211, name: 'Contoso.Shop.Api', kind: 'dotnet' }),
  process({ pid: 2210, name: 'node', commandLine: 'node ng serve', kind: 'node' }),
  process({ pid: 812, name: 'bash' }),
  process({
    pid: 5130,
    name: 'Fabrikam.Billing.Api',
    kind: 'dotnet',
    user: 'mbrown',
    mine: false,
    session: '10',
    title: 'Billing',
  }),
  process({ pid: 1, name: 'systemd', user: 'root', mine: false, session: '1' }),
];

const names = (rows: ProcessInfo[]) => rows.map((p) => p.name);

describe('attach to a process (issue #67)', () => {
  it('shows my debuggable processes by default', () => {
    expect(names(processRows(PROCESSES, DEFAULT_PROCESS_VIEW, ''))).toEqual([
      'Contoso.Shop.Api',
      'node',
    ]);
    const all = { ...DEFAULT_PROCESS_VIEW, scope: 'all' as const };
    expect(names(processRows(PROCESSES, all, ''))).toEqual([
      'Contoso.Shop.Api',
      'Fabrikam.Billing.Api',
      'node',
    ]);
    expect(processRows(PROCESSES, { ...all, debuggable: false }, '')).toHaveLength(5);
    expect(
      names(processRows(PROCESSES, { ...DEFAULT_PROCESS_VIEW, debuggable: false }, '')),
    ).toEqual(['bash', 'Contoso.Shop.Api', 'node']);
  });

  it('shows every process when the system marked none as mine', () => {
    const unknown = PROCESSES.map((p) => ({ ...p, mine: false, user: '' }));
    expect(processRows(unknown, { ...DEFAULT_PROCESS_VIEW, debuggable: false }, '')).toHaveLength(
      5,
    );
  });

  it('filters on the name, pid, title, command line and user', () => {
    const view = { ...DEFAULT_PROCESS_VIEW, scope: 'all' as const, debuggable: false };
    expect(names(processRows(PROCESSES, view, 'ng SERVE'))).toEqual(['node']);
    expect(names(processRows(PROCESSES, view, '421'))).toEqual(['Contoso.Shop.Api']);
    expect(names(processRows(PROCESSES, view, 'billing'))).toEqual(['Fabrikam.Billing.Api']);
    expect(names(processRows(PROCESSES, view, 'root'))).toEqual(['systemd']);
    expect(processRows(PROCESSES, view, '  ')).toHaveLength(5);
  });

  it('sorts by a column, then by name and pid', () => {
    const view = { ...DEFAULT_PROCESS_VIEW, scope: 'all' as const, debuggable: false };
    const by = (column: (typeof view)['sort']['column'], direction: 'asc' | 'desc' = 'asc') =>
      processRows(PROCESSES, { ...view, sort: { column, direction } }, '');
    expect(by('pid').map((p) => p.pid)).toEqual([1, 812, 2210, 4211, 5130]);
    expect(by('pid', 'desc')[0].pid).toBe(5130);
    expect(names(by('kind'))).toEqual([
      'Contoso.Shop.Api',
      'Fabrikam.Billing.Api',
      'node',
      'bash',
      'systemd',
    ]);
    // Sessions as numbers: 10 after 3120 only when compared as text.
    expect(by('session').map((p) => p.session)).toEqual(['1', '10', '3120', '3120', '3120']);
    expect(names(by('user', 'desc')).slice(0, 2)).toEqual(['systemd', 'Fabrikam.Billing.Api']);
    // The title, else the command line.
    expect(titleOf(PROCESSES[3])).toBe('Billing');
    expect(titleOf(PROCESSES[0])).toBe('/usr/bin/Contoso.Shop.Api');
    expect(nextProcessSort({ column: 'pid', direction: 'asc' }, 'pid').direction).toBe('desc');
    expect(nextProcessSort({ column: 'pid', direction: 'desc' }, 'user')).toEqual({
      column: 'user',
      direction: 'asc',
    });
  });

  it('keeps a saved view valid, and fits a column to its content', () => {
    expect(validProcessView(null)).toEqual(DEFAULT_PROCESS_VIEW);
    const saved = validProcessView({
      scope: 'all',
      debuggable: false,
      sort: { column: 'nope' as never, direction: 'asc' },
      columns: { name: 9999, pid: Number.NaN } as never,
    });
    expect(saved.scope).toBe('all');
    expect(saved.debuggable).toBe(false);
    expect(saved.sort).toEqual(DEFAULT_PROCESS_VIEW.sort);
    expect(saved.columns.name).toBe(MAX_PROCESS_COLUMN);
    expect(saved.columns.pid).toBe(DEFAULT_PROCESS_VIEW.columns.pid);
    const label = (kind: ProcessInfo['kind']) => kind.toUpperCase();
    expect(processCell('kind', PROCESSES[1], label)).toBe('NODE');
    expect(processCell('pid', PROCESSES[1], label)).toBe('2210');
    const measure = (text: string) => text.length * 10;
    expect(fitProcessWidth('user', 'User', ['dev', 'mbrown', 'dev'], measure)).toBe(76);
    expect(fitProcessWidth('pid', 'PID', [], measure)).toBe(48);
  });
});
