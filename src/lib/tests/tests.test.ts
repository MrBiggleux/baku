import { describe, expect, it } from 'vitest';
import type { TestCase, TestProject, TestResult, TestRunReport } from '../types';
import { debuggeePid, karmaServerUrl } from './debug';
import { declares, locateTests } from './lenses';
import { applyReport, fullName } from './results';
import {
  expandableKeys,
  failedSelections,
  fileSelections,
  parseKey,
  projectKeyOf,
  selectionOf,
  testKeyOf,
  testRows,
  totals,
  type ProjectView,
  type TestStates,
} from './tree';

const test = (id: string, suite: string[], line = 1, extra: Partial<TestCase> = {}): TestCase => ({
  id,
  name: id.split(/\.|::| > /).pop() ?? id,
  suite,
  file: 'tests/A/OrderTests.cs',
  line,
  ...extra,
});

const project = (tests: TestCase[], extra: Partial<TestProject> = {}): TestProject => ({
  id: 'dotnet:tests/A/A.csproj',
  name: 'A.Tests',
  framework: 'xunit',
  platform: 'vstest',
  path: 'tests/A/A.csproj',
  dir: 'tests/A',
  tests,
  ...extra,
});

const view = (p: TestProject, prefix = ''): ProjectView => ({
  key: prefix + p.id,
  root: '/w',
  prefix,
  project: p,
});

const result = (id: string, outcome: TestResult['outcome'], extra: Partial<TestResult> = {}) => ({
  id,
  name: id.split('.').pop() ?? id,
  suite: [],
  outcome,
  durationMs: 2,
  ...extra,
});

const report = (results: TestResult[], extra: Partial<TestRunReport> = {}): TestRunReport => ({
  results,
  found: true,
  othersPassed: false,
  ...extra,
});

const TESTS = [
  test('A.Orders.OrderTests.Total', ['A.Orders', 'OrderTests'], 9),
  test('A.Orders.OrderTests.Even', ['A.Orders', 'OrderTests'], 21),
  test('A.Products.ProductTests.Skipped', ['A.Products', 'ProductTests'], 7, { skip: true }),
];
const VIEW = view(project(TESTS));

describe('tests tree', () => {
  it('groups by project, namespace and class, and sums up the states', () => {
    const states: TestStates = {
      [VIEW.key]: {
        'A.Orders.OrderTests.Total': { status: 'failed', durationMs: 14, results: [] },
        'A.Orders.OrderTests.Even': {
          status: 'passed',
          durationMs: 3,
          results: [
            result('A.Orders.OrderTests.Even', 'passed', { name: 'Even(x: 2)', durationMs: 1 }),
            result('A.Orders.OrderTests.Even', 'passed', { name: 'Even(x: 4)', durationMs: 2 }),
          ],
        },
      },
    };
    const rows = testRows([VIEW], states, { collapsed: new Set() });
    expect(rows.map((r) => [r.kind, r.depth, r.label, r.status])).toEqual([
      ['project', 0, 'A.Tests', 'failed'],
      ['group', 1, 'A.Orders', 'failed'],
      ['group', 2, 'OrderTests', 'failed'],
      ['test', 3, 'Total', 'failed'],
      ['test', 3, 'Even', 'passed'],
      ['case', 4, 'Even(x: 2)', 'passed'],
      ['case', 4, 'Even(x: 4)', 'passed'],
      ['group', 1, 'A.Products', 'skipped'],
      ['group', 2, 'ProductTests', 'skipped'],
      ['test', 3, 'Skipped', 'skipped'],
    ]);
    expect(rows[0]).toMatchObject({ total: 3, failed: 1, passed: 1, durationMs: 17 });
    expect(rows[0].framework).toBe('xunit');
  });

  it('a group of tests never run has no status', () => {
    const states: TestStates = {
      [VIEW.key]: { 'A.Orders.OrderTests.Total': { status: 'passed', results: [] } },
    };
    const rows = testRows([VIEW], states, { collapsed: new Set() });
    expect(rows.find((r) => r.label === 'OrderTests')?.status).toBeNull();
    // Running wins over everything.
    const running: TestStates = {
      [VIEW.key]: { 'A.Orders.OrderTests.Even': { status: 'running', results: [] } },
    };
    expect(testRows([VIEW], running, { collapsed: new Set() })[0].status).toBe('running');
  });

  it('collapses, filters and keeps the groups of what matches', () => {
    const collapsed = new Set([projectKeyOf(VIEW.key)]);
    expect(testRows([VIEW], {}, { collapsed }).map((r) => r.label)).toEqual(['A.Tests']);
    const filtered = testRows([VIEW], {}, { collapsed, filter: 'even' });
    expect(filtered.map((r) => r.label)).toEqual(['A.Tests', 'A.Orders', 'OrderTests', 'Even']);
    const states: TestStates = {
      [VIEW.key]: { 'A.Orders.OrderTests.Total': { status: 'failed', results: [] } },
    };
    expect(
      testRows([VIEW], states, { collapsed: new Set(), failedOnly: true }).map((r) => r.label),
    ).toEqual(['A.Tests', 'A.Orders', 'OrderTests', 'Total']);
    expect(testRows([VIEW], {}, { collapsed: new Set(), filter: 'nothing' })).toEqual([]);
    expect(expandableKeys([VIEW], {})).toHaveLength(5);
  });

  it('turns a row into the tests to run', () => {
    expect(selectionOf([VIEW], projectKeyOf(VIEW.key))?.tests).toBeNull();
    const group = testRows([VIEW], {}, { collapsed: new Set() }).find(
      (r) => r.label === 'OrderTests',
    )!;
    expect(selectionOf([VIEW], group.key)?.tests?.map((t) => t.name)).toEqual(['Total', 'Even']);
    const key = testKeyOf(VIEW.key, 'A.Orders.OrderTests.Even');
    expect(parseKey(key)).toEqual({
      kind: 'test',
      projectKey: VIEW.key,
      rest: ['A.Orders.OrderTests.Even'],
    });
    expect(selectionOf([VIEW], key)?.tests?.map((t) => t.name)).toEqual(['Even']);
    expect(selectionOf([VIEW], testKeyOf('other', 'x'))).toBeNull();
  });

  it('failed tests, tests of a file, totals', () => {
    const states: TestStates = {
      [VIEW.key]: {
        'A.Orders.OrderTests.Total': { status: 'failed', results: [] },
        'A.Orders.OrderTests.Even': { status: 'passed', results: [] },
      },
    };
    expect(failedSelections([VIEW], states)[0].tests?.map((t) => t.name)).toEqual(['Total']);
    expect(fileSelections([VIEW], 'tests/A/OrderTests.cs')[0].tests).toHaveLength(3);
    // An attached folder's tests are found by their `@<id>/` location.
    const attached = view(project(TESTS), '@ui/');
    expect(fileSelections([attached], 'tests/A/OrderTests.cs')).toEqual([]);
    expect(fileSelections([attached], '@ui/tests/A/OrderTests.cs')).toHaveLength(1);
    expect(totals([VIEW], states)).toEqual({ total: 3, passed: 1, failed: 1, skipped: 1 });
  });
});

describe('test reports', () => {
  it('groups the cases of a test and adds the tests the sources did not show', () => {
    const applied = applyReport(
      TESTS,
      null,
      report([
        result('A.Orders.OrderTests.Total', 'failed', { message: 'Expected 2' }),
        result('A.Orders.OrderTests.Even', 'passed', { name: 'Even(x: 2)' }),
        result('A.Orders.OrderTests.Even', 'failed', { name: 'Even(x: 3)' }),
        result('A.Orders.Inherited.FromBase', 'passed', {
          suite: ['A.Orders', 'Inherited'],
          file: '/w/tests/A/Base.cs',
          line: 4,
        }),
      ]),
      {},
      (printed) => printed.replace('/w/', ''),
    );
    expect(applied.states['A.Orders.OrderTests.Total']?.status).toBe('failed');
    expect(applied.states['A.Orders.OrderTests.Even']).toMatchObject({
      status: 'failed',
      durationMs: 4,
    });
    expect(applied.states['A.Orders.OrderTests.Even']?.results).toHaveLength(2);
    expect(applied.extra).toEqual([
      {
        id: 'A.Orders.Inherited.FromBase',
        name: 'FromBase',
        suite: ['A.Orders', 'Inherited'],
        file: 'tests/A/Base.cs',
        line: 4,
      },
    ]);
    // The skipped test of the sources, not reported: skipped.
    expect(applied.states['A.Products.ProductTests.Skipped']?.status).toBe('skipped');
    expect([applied.passed, applied.failed, applied.skipped]).toEqual([1, 2, 1]);
  });

  it('a selection keeps the state of what did not run', () => {
    const previous = { 'A.Orders.OrderTests.Total': { status: 'passed' as const, results: [] } };
    const applied = applyReport(
      TESTS,
      [TESTS[0], TESTS[1]],
      // A filtered Vitest run reports the other tests as skipped.
      report([result('A.Orders.OrderTests.Even', 'passed')]),
      previous,
    );
    expect(applied.states['A.Orders.OrderTests.Total']).toBe(previous['A.Orders.OrderTests.Total']);
    expect(Object.keys(applied.states)).toEqual([
      'A.Orders.OrderTests.Even',
      'A.Orders.OrderTests.Total',
    ]);
    const nothing = applyReport(TESTS, [TESTS[0]], report([], { found: false }), {});
    expect(nothing.states['A.Orders.OrderTests.Total']).toBeNull();
  });

  it('Karma: failures by full name, the others passed', () => {
    const specs = [
      test('web/a.spec.ts::OrdersService > lists', ['a.spec.ts', 'OrdersService'], 3),
      test('web/a.spec.ts::OrdersService > totals', ['a.spec.ts', 'OrdersService'], 9),
      test('web/a.spec.ts::OrdersService > later', ['a.spec.ts', 'OrdersService'], 12, {
        skip: true,
      }),
    ];
    expect(fullName(specs[1])).toBe('OrdersService totals');
    const applied = applyReport(
      specs,
      null,
      report(
        [{ ...result('', 'failed'), name: 'OrdersService totals', message: 'Expected 1 to be 2.' }],
        { othersPassed: true },
      ),
      {},
    );
    expect(applied.states['web/a.spec.ts::OrdersService > totals']?.status).toBe('failed');
    expect(applied.states['web/a.spec.ts::OrdersService > lists']?.status).toBe('passed');
    expect(applied.states['web/a.spec.ts::OrdersService > later']?.status).toBe('skipped');
    expect(applied.extra).toEqual([]);
  });
});

describe('editor lenses', () => {
  const lines = [
    'public class OrderTests',
    '{',
    '    [Fact]',
    '    public void Total_sums_the_lines()',
    '    {',
    '        Total_sums_the_lines_helper();',
    '    }',
    '    [Fact]',
    '    public async Task Generic<T>() { }',
    '}',
  ];
  const at = (n: number) => lines[n - 1];

  it('finds a method declaration, not a call', () => {
    const total = test('A.OrderTests.Total_sums_the_lines', [], 4);
    expect(declares(lines[3], total, true)).toBe(true);
    expect(declares(lines[5], total, true)).toBe(false);
    expect(declares('let ``writes a batch`` () =', test('M.writes a batch', []), true)).toBe(true);
    expect(
      declares("  it('lists the orders', () => {", test('f::lists the orders', []), false),
    ).toBe(true);
  });

  it('follows the tests moved by edits', () => {
    const tests = [
      test('A.OrderTests.Generic', [], 2),
      test('A.OrderTests.Total_sums_the_lines', [], 1),
      test('A.OrderTests.Gone', [], 5),
    ];
    // Above their attributes.
    expect(locateTests(tests, lines.length, at, true).map((l) => [l.test.name, l.line])).toEqual([
      ['Total_sums_the_lines', 3],
      ['Generic', 8],
    ]);
  });
});

describe('debugging a test', () => {
  it('reads the process id the test host waits with', () => {
    expect(debuggeePid('Process Id: 7655, Name: dotnet')).toBe(7655);
    expect(debuggeePid('Waiting for debugger to attach... Process Id: 11953, Name: X3Tests')).toBe(
      11953,
    );
    expect(debuggeePid('Starting test execution, please wait...')).toBeNull();
  });

  it("reads the address of Karma's page (issue #48)", () => {
    expect(
      karmaServerUrl(
        '03 11 2026 16:24:37.935:INFO [karma-server]: Karma v6.4.4 server started at http://localhost:9877/',
      ),
    ).toBe('http://localhost:9877/');
    expect(karmaServerUrl('Application bundle generation complete.')).toBeNull();
  });

  it('marks the projects run through `ng test` (Angular’s builders)', () => {
    const ng = view(
      project([], {
        id: 'vitest:package.json',
        framework: 'vitest',
        platform: 'node',
        angular: { project: 'shop', builder: 'unit-test', sourceRoot: 'src' },
      }),
    );
    const rows = testRows([VIEW, ng], {}, { collapsed: new Set() });
    expect(rows.filter((r) => r.kind === 'project').map((r) => [r.framework, r.ngTest])).toEqual([
      ['xunit', undefined],
      ['vitest', true],
    ]);
  });
});
