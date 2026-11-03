// Tests panel (issue #45): the tree of a tab's tests, by project, then namespace or file, then
// class or suite, then test (and the cases of a parameterised test), flattened into the rows
// of one virtualised list. Pure, tested (tree.test.ts).
import type { TestCase, TestFramework, TestOutcome, TestProject, TestResult } from '../types';

/** A test project of a tab, with the root of its folder. */
export interface ProjectView {
  /** `<prefix><project id>`: unique in the tab. */
  key: string;
  /** Absolute root (the workspace root or an attached folder). */
  root: string;
  /** Location prefix of that root (`''`, `@ui/`, lib/locations.ts). */
  prefix: string;
  /** Its tests: from the sources, then those only the listing or a run showed. */
  project: TestProject;
}

export type TestStatus = TestOutcome | 'running' | 'queued';

/** State of a test: its last result (or the run in progress). */
export interface TestState {
  status: TestStatus;
  durationMs?: number;
  /** One per case (several for a parameterised test). */
  results: readonly TestResult[];
}

/** States of the tests of a tab, by project key then test id. */
export type TestStates = Readonly<Record<string, Readonly<Record<string, TestState>>>>;

export type TestNodeKind = 'project' | 'group' | 'test' | 'case';

export interface TestRow {
  key: string;
  kind: TestNodeKind;
  depth: number;
  label: string;
  /** Aggregated: running, then failed, then passed; `null` before any run. */
  status: TestStatus | null;
  durationMs?: number;
  /** Tests below (the test itself for a test row). */
  total: number;
  failed: number;
  passed: number;
  expandable: boolean;
  expanded: boolean;
  projectKey: string;
  /** Test and case rows. */
  testId?: string;
  /** Case rows: index in `TestState.results`. */
  caseIndex?: number;
  /** Project rows. */
  framework?: TestFramework;
  /** Project rows: run through `ng test` (Angular's test builders, issue #48). */
  ngTest?: boolean;
  /** Skipped in the source. */
  skip?: boolean;
}

const SEP = '\n';
export const projectKeyOf = (projectKey: string) => `p${SEP}${projectKey}`;
export const testKeyOf = (projectKey: string, testId: string) =>
  `t${SEP}${projectKey}${SEP}${testId}`;
const groupKey = (projectKey: string, path: readonly string[]) =>
  `g${SEP}${projectKey}${SEP}${path.join(SEP)}`;

/** Kind and parts of a row key. */
export function parseKey(key: string): { kind: TestNodeKind; projectKey: string; rest: string[] } {
  const [kind, projectKey = '', ...rest] = key.split(SEP);
  const kinds: Record<string, TestNodeKind> = { p: 'project', g: 'group', t: 'test', c: 'case' };
  return { kind: kinds[kind] ?? 'project', projectKey, rest };
}

interface Node {
  key: string;
  kind: TestNodeKind;
  label: string;
  children: Node[];
  test?: TestCase;
  caseIndex?: number;
  status: TestStatus | null;
  durationMs?: number;
  total: number;
  failed: number;
  passed: number;
}

/** Order of the statuses when a group sums up its tests. */
const RANK: Record<TestStatus, number> = {
  running: 5,
  queued: 4,
  failed: 3,
  passed: 1,
  skipped: 0,
};

function sum(node: Node) {
  if (!node.children.length || node.kind === 'test') return;
  let status: TestStatus | null = null;
  let duration = 0;
  let timed = false;
  for (const child of node.children) {
    sum(child);
    node.total += child.total;
    node.failed += child.failed;
    node.passed += child.passed;
    if (child.durationMs !== undefined) {
      duration += child.durationMs;
      timed = true;
    }
    if (child.status && (!status || RANK[child.status] > RANK[status])) status = child.status;
  }
  // A group is "passed" only when every test ran: tests never run leave it without status.
  if (status === 'passed' && node.children.some((c) => c.status === null)) status = null;
  node.status = status;
  if (timed) node.durationMs = duration;
}

/** Text of a test for the filter: its name, groups and id. */
const haystack = (test: TestCase) =>
  `${test.name} ${test.suite.join(' ')} ${test.id}`.toLowerCase();

export interface RowOptions {
  collapsed: ReadonlySet<string>;
  /** Text filter (case-insensitive): matching tests and their groups; expands everything. */
  filter?: string;
  /** Failed tests only. */
  failedOnly?: boolean;
}

/** The tree of the tests of a tab. */
function buildTree(views: readonly ProjectView[], states: TestStates, options: RowOptions): Node[] {
  const query = options.filter?.trim().toLowerCase() ?? '';
  const roots: Node[] = [];
  for (const view of views) {
    const project: Node = {
      key: projectKeyOf(view.key),
      kind: 'project',
      label: view.project.name,
      children: [],
      status: null,
      total: 0,
      failed: 0,
      passed: 0,
    };
    const groups = new Map<string, Node>();
    const projectStates = states[view.key] ?? {};
    for (const test of view.project.tests) {
      const state = projectStates[test.id];
      if (options.failedOnly && state?.status !== 'failed') continue;
      if (query && !haystack(test).includes(query)) continue;
      let parent = project;
      const path: string[] = [];
      for (const segment of test.suite) {
        if (!segment) continue;
        path.push(segment);
        const key = groupKey(view.key, path);
        let group = groups.get(key);
        if (!group) {
          group = {
            key,
            kind: 'group',
            label: segment,
            children: [],
            status: null,
            total: 0,
            failed: 0,
            passed: 0,
          };
          groups.set(key, group);
          parent.children.push(group);
        }
        parent = group;
      }
      const status = state?.status ?? (test.skip ? 'skipped' : null);
      const node: Node = {
        key: testKeyOf(view.key, test.id),
        kind: 'test',
        label: test.name,
        children: [],
        test,
        status,
        durationMs: state?.durationMs,
        total: 1,
        failed: status === 'failed' ? 1 : 0,
        passed: status === 'passed' ? 1 : 0,
      };
      // Cases: a parameterised test, or a case named differently (`Even(x: 1)`).
      const results = state?.results ?? [];
      if (results.length > 1 || (results.length === 1 && results[0].name !== test.name))
        results.forEach((result, index) =>
          node.children.push({
            key: `c${SEP}${view.key}${SEP}${test.id}${SEP}${index}`,
            kind: 'case',
            label: result.name,
            children: [],
            test,
            caseIndex: index,
            status: result.outcome,
            durationMs: result.durationMs,
            total: 0,
            failed: 0,
            passed: 0,
          }),
        );
      parent.children.push(node);
    }
    if ((query || options.failedOnly) && !project.children.length) continue;
    sum(project);
    roots.push(project);
  }
  return roots;
}

/** Rows of the tree: expanded nodes only (everything while filtering). */
export function testRows(
  views: readonly ProjectView[],
  states: TestStates,
  options: RowOptions,
): TestRow[] {
  const filtering = !!options.filter?.trim() || !!options.failedOnly;
  const rows: TestRow[] = [];
  const visit = (node: Node, depth: number, projectKey: string, project?: TestProject) => {
    const expandable = node.children.length > 0;
    const expanded = expandable && (filtering || !options.collapsed.has(node.key));
    rows.push({
      key: node.key,
      kind: node.kind,
      depth,
      label: node.label,
      status: node.status,
      durationMs: node.durationMs,
      total: node.total,
      failed: node.failed,
      passed: node.passed,
      expandable,
      expanded,
      projectKey,
      testId: node.test?.id,
      caseIndex: node.caseIndex,
      framework: node.kind === 'project' ? project?.framework : undefined,
      ngTest: node.kind === 'project' && project?.angular ? true : undefined,
      skip: node.test?.skip,
    });
    if (expanded) for (const child of node.children) visit(child, depth + 1, projectKey);
  };
  const tree = buildTree(views, states, options);
  views.forEach((view) => {
    const node = tree.find((n) => n.key === projectKeyOf(view.key));
    if (node) visit(node, 0, view.key, view.project);
  });
  return rows;
}

/** Keys of every expandable node (collapse all). */
export function expandableKeys(views: readonly ProjectView[], states: TestStates): string[] {
  const keys: string[] = [];
  const visit = (node: Node) => {
    if (node.children.length) keys.push(node.key);
    node.children.forEach(visit);
  };
  buildTree(views, states, { collapsed: new Set() }).forEach(visit);
  return keys;
}

/** A selection to run: tests of one project (`null`: all of them). */
export interface ProjectSelection {
  view: ProjectView;
  tests: TestCase[] | null;
}

/** Tests under a row key (project, group, test or case). */
export function selectionOf(views: readonly ProjectView[], key: string): ProjectSelection | null {
  const { kind, projectKey, rest } = parseKey(key);
  const view = views.find((v) => v.key === projectKey);
  if (!view) return null;
  if (kind === 'project') return { view, tests: null };
  if (kind === 'test' || kind === 'case') {
    const test = view.project.tests.find((t) => t.id === rest[0]);
    return test ? { view, tests: [test] } : null;
  }
  const tests = view.project.tests.filter((test) => {
    const path = test.suite.filter(Boolean);
    return rest.every((segment, i) => path[i] === segment);
  });
  return tests.length ? { view, tests } : null;
}

/** Failed tests, by project. */
export function failedSelections(
  views: readonly ProjectView[],
  states: TestStates,
): ProjectSelection[] {
  return views.flatMap((view) => {
    const tests = view.project.tests.filter((t) => states[view.key]?.[t.id]?.status === 'failed');
    return tests.length ? [{ view, tests }] : [];
  });
}

/** Tests of a file (a location of the workspace), by project. */
export function fileSelections(
  views: readonly ProjectView[],
  location: string,
): ProjectSelection[] {
  return views.flatMap((view) => {
    const tests = view.project.tests.filter((t) => t.file && view.prefix + t.file === location);
    return tests.length ? [{ view, tests }] : [];
  });
}

/** Totals of the states of a tab (status bar of the panel). */
export function totals(views: readonly ProjectView[], states: TestStates) {
  let total = 0;
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  for (const view of views)
    for (const test of view.project.tests) {
      total++;
      const status = states[view.key]?.[test.id]?.status ?? (test.skip ? 'skipped' : null);
      if (status === 'passed') passed++;
      else if (status === 'failed') failed++;
      else if (status === 'skipped') skipped++;
    }
  return { total, passed, failed, skipped };
}
