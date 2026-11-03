// Rows of the Coverage panel (issue #77): projects, then their files, sorted and filtered; or the
// files whose changed lines are covered or not (diff coverage). Pure, tested.
import {
  compareRows,
  type CoverageSortKey,
  type DiffCoverage,
  type FileCoverage,
  type Totals,
} from '@bestiaire/coverage';
import type { ProjectCoverage } from '../../store/coverage';
import { linesWith, splitPath } from './format';

export interface CoverageRowView {
  key: string;
  kind: 'project' | 'file' | 'diff';
  depth: number;
  name: string;
  /** Folder of a file (shown faint after its name). */
  folder: string;
  expanded: boolean;
  /** Workspace location of a file (`null`: outside the workspace, or a project). */
  location: string | null;
  totals: Totals;
  /** Lines never run (a file, or the changed ones of a diff row). */
  uncoveredLines: readonly number[];
  firstUncovered: number | null;
  /** Diff rows: changed lines that are instrumented, and those run. */
  coverable: number;
  covered: number;
}

/** Lines never run of each file, computed once per report. */
const uncoveredOf = new WeakMap<FileCoverage, number[]>();
function uncovered(file: FileCoverage): number[] {
  let lines = uncoveredOf.get(file);
  if (!lines) uncoveredOf.set(file, (lines = linesWith(file, 'uncovered')));
  return lines;
}

const matches = (text: string, filter: string) =>
  !filter || text.toLowerCase().includes(filter.toLowerCase());

/** Projects (in the order they ran), each with its files unless folded. */
export function coverageRows(
  projects: readonly ProjectCoverage[],
  options: {
    sort: CoverageSortKey;
    descending: boolean;
    collapsed: ReadonlySet<string>;
    filter: string;
  },
): CoverageRowView[] {
  const compare = compareRows(options.sort, options.descending);
  const filter = options.filter.trim();
  const rows: CoverageRowView[] = [];
  for (const project of projects) {
    const files = project.files
      .map((covered): CoverageRowView => {
        const path = covered.location ?? covered.file.path;
        const { name, folder } = splitPath(path);
        const lines = uncovered(covered.file);
        return {
          key: `${project.key}\u0000${covered.file.path}`,
          kind: 'file',
          depth: 1,
          name,
          folder,
          expanded: false,
          location: covered.location,
          totals: covered.totals,
          uncoveredLines: lines,
          firstUncovered: lines[0] ?? null,
          coverable: 0,
          covered: 0,
        };
      })
      .filter((row) => matches(row.folder ? `${row.folder}/${row.name}` : row.name, filter))
      .sort(compare);
    if (filter && !files.length) continue;
    const expanded = !options.collapsed.has(project.key);
    rows.push({
      key: project.key,
      kind: 'project',
      depth: 0,
      name: project.name,
      folder: '',
      expanded,
      location: null,
      totals: project.totals,
      uncoveredLines: [],
      firstUncovered: null,
      coverable: 0,
      covered: 0,
    });
    if (expanded) rows.push(...files);
  }
  return rows;
}

/** Files of a diff coverage, the most changed lines never run first. */
export function diffRows(diff: DiffCoverage, filter: string): CoverageRowView[] {
  return diff.files
    .filter((file) => matches(file.path, filter.trim()))
    .map((file): CoverageRowView => {
      const { name, folder } = splitPath(file.path);
      return {
        key: `diff\u0000${file.path}`,
        kind: 'diff',
        depth: 0,
        name,
        folder,
        expanded: false,
        location: file.path,
        totals: {
          lines: file.coverable,
          coveredLines: file.covered,
          branches: 0,
          coveredBranches: 0,
        },
        uncoveredLines: file.uncovered,
        firstUncovered: file.uncovered[0] ?? null,
        coverable: file.coverable,
        covered: file.covered,
      };
    })
    .sort(
      (a, b) =>
        b.uncoveredLines.length - a.uncoveredLines.length ||
        (a.location ?? '').localeCompare(b.location ?? ''),
    );
}
