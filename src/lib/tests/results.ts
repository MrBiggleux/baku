// Unit tests (issue #45): what a run report (`tests_results`) changes in the tests of a project:
// the state of each test (its cases grouped), the tests the sources did not show, and the
// tests of the selection that the report does not mention. Pure, tested (results.test.ts).
import type { TestCase, TestResult, TestRunReport } from '../types';
import type { TestState, TestStatus } from './tree';

/** Full name of a test as Karma (and the `-t` patterns) print it: suites and title. */
export const fullName = (test: TestCase) => [...test.suite.slice(1), test.name].join(' ');

/** Status of a test from the results of its cases. */
function statusOf(results: readonly TestResult[]): TestStatus {
  if (results.some((r) => r.outcome === 'failed')) return 'failed';
  if (results.some((r) => r.outcome === 'passed')) return 'passed';
  return 'skipped';
}

export interface AppliedReport {
  /** New states, by test id (only the tests the run concerned; `null`: never ran). */
  states: Record<string, TestState | null>;
  /** Tests the sources did not show, to add to the project. */
  extra: TestCase[];
  passed: number;
  failed: number;
  skipped: number;
}

/**
 * Applies a report to the tests of a project. `selection`: the tests that ran (`null`: all
 * of the project); a test of the selection without a result keeps its previous state, or
 * passes when the runner lists its failures only (`othersPassed`, Karma). `toFile`: location
 * of a path printed by the runner (absolute for .NET), for the tests it adds.
 */
export function applyReport(
  tests: readonly TestCase[],
  selection: readonly TestCase[] | null,
  report: TestRunReport,
  previous: Readonly<Record<string, TestState>>,
  toFile: (printed: string) => string | null = () => null,
): AppliedReport {
  const byId = new Map(tests.map((t) => [t.id, t]));
  const byFullName = new Map(tests.map((t) => [fullName(t), t]));
  const grouped = new Map<string, TestResult[]>();
  const extra: TestCase[] = [];
  const wanted = selection ? new Set(selection.map((t) => t.id)) : null;
  for (const result of report.results) {
    let id = result.id;
    if (!id) {
      // Karma: the full name only.
      id = byFullName.get(result.name)?.id ?? `::${result.name}`;
    }
    // A filtered runner (Vitest) reports the tests left out as skipped: they keep their state.
    if (wanted && !wanted.has(id) && byId.has(id) && result.outcome === 'skipped') continue;
    if (!byId.has(id) && !extra.some((t) => t.id === id)) {
      const file = result.file ? toFile(result.file) : null;
      extra.push({
        id,
        // .NET: the method of `Ns.Class.Method`; JavaScript and Karma: the title.
        name: id.includes('::') ? result.name : (id.split('.').pop() ?? id),
        suite: result.suite,
        file: file ?? '',
        line: file ? (result.line ?? 0) : 0,
      });
    }
    const list = grouped.get(id) ?? [];
    list.push(result);
    grouped.set(id, list);
  }
  const states: Record<string, TestState | null> = {};
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  for (const [id, results] of grouped) {
    const status = statusOf(results);
    states[id] = {
      status,
      durationMs: results.reduce((total, r) => total + r.durationMs, 0),
      results,
    };
  }
  for (const test of selection ?? tests) {
    if (test.id in states) continue;
    if (report.othersPassed && report.found)
      states[test.id] = test.skip
        ? { status: 'skipped', results: [] }
        : { status: 'passed', results: [] };
    else if (previous[test.id] && !isBusy(previous[test.id].status))
      states[test.id] = previous[test.id];
    else states[test.id] = test.skip ? { status: 'skipped', results: [] } : null;
  }
  for (const state of Object.values(states)) {
    if (state?.status === 'passed') passed++;
    else if (state?.status === 'failed') failed++;
    else if (state?.status === 'skipped') skipped++;
  }
  return { states, extra, passed, failed, skipped };
}

export const isBusy = (status: TestStatus | undefined) =>
  status === 'running' || status === 'queued';
