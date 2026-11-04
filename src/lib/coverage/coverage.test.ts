// Code coverage in the UI (issue #77): texts, rows of the Coverage panel, the HTML summary, the
// collectors, and the coverage of a demo run (its engine is demoCoverage.ts).
import { COVERAGE_ERROR_CODES, reportTotals, type FileCoverage } from '@bestiaire/coverage';
import { describe, expect, it } from 'vitest';
import { t, translate, type MessageKey } from '../../i18n';
import type { ProjectCoverage } from '../../store/coverage';
import { demoBranchChanges, demoCoverage } from '../backend/demoCoverage';
import { demoTests } from '../backend/demoTests';
import type { TestProject } from '../types';
import { coverageBlocker } from './collectors';
import { formatPercent, lineRanges, linesWith, splitPath } from './format';
import { coverageHtml, type HtmlPalette } from './html';
import { coverageRows, diffRows } from './rows';

const SHOP = '/demo/contoso-shop';

const file = (path: string, hits: number[]): FileCoverage => ({
  path,
  lines: hits.map((h, i) => ({ line: i + 1, hits: h })),
});

function project(
  key: string,
  name: string,
  files: [string | null, FileCoverage][],
): ProjectCoverage {
  const report = { files: files.map(([, f]) => f) };
  return {
    key,
    name,
    framework: 'xunit',
    files: files.map(([location, f]) => ({
      location,
      file: f,
      totals: reportTotals({ files: [f] }),
    })),
    totals: reportTotals(report),
    report,
  };
}

describe('coverage texts', () => {
  it('Baku translates every error code of the kit’s coverage readers', () => {
    for (const language of ['fr', 'en', 'sr'] as const)
      for (const code of COVERAGE_ERROR_CODES) {
        const key = `errors.${code}` as MessageKey;
        expect(translate(language, key), `${language}: ${code}`).not.toBe(key);
      }
  });

  it('percentages, ranges and paths', () => {
    expect(formatPercent(10 / 17, 'en')).toBe('58.8%');
    expect(formatPercent(1, 'en')).toBe('100%');
    expect(formatPercent(0, 'fr')).toBe('0 %');
    // Never rounded up to 100 % while a line is missing.
    expect(formatPercent(0.9999, 'en')).toBe('99.9%');
    expect(formatPercent(null, 'en')).toBe('—');
    expect(lineRanges([10, 11, 22, 26, 27, 28])).toBe('10–11, 22, 26–28');
    expect(lineRanges([])).toBe('');
    expect(linesWith(file('a.cs', [1, 0, 0, 3]), 'uncovered')).toEqual([2, 3]);
    expect(splitPath('src/App/A.cs')).toEqual({ name: 'A.cs', folder: 'src/App' });
    expect(splitPath('A.cs')).toEqual({ name: 'A.cs', folder: '' });
  });
});

describe('rows of the Coverage panel', () => {
  const projects = [
    project('p1', 'Shop.Tests', [
      ['src/Shop/B.cs', file('/w/src/Shop/B.cs', [1, 1, 1, 0])],
      ['src/Shop/A.cs', file('/w/src/Shop/A.cs', [0, 0, 1, 1])],
      [null, file('/elsewhere/C.cs', [1])],
    ]),
    project('p2', 'web', [['web/src/x.ts', file('/w/web/src/x.ts', [1])]]),
  ];

  it('projects in the order they ran, files sorted, folded, filtered', () => {
    const rows = coverageRows(projects, {
      sort: 'lines',
      descending: false,
      collapsed: new Set(),
      filter: '',
    });
    expect(rows.map((r) => [r.kind, r.name])).toEqual([
      ['project', 'Shop.Tests'],
      ['file', 'A.cs'],
      ['file', 'B.cs'],
      ['file', 'C.cs'],
      ['project', 'web'],
      ['file', 'x.ts'],
    ]);
    expect(rows[1]).toMatchObject({ location: 'src/Shop/A.cs', firstUncovered: 1 });
    expect(rows[1].uncoveredLines).toEqual([1, 2]);
    expect(rows[3]).toMatchObject({ location: null, folder: '/elsewhere' });
    const folded = coverageRows(projects, {
      sort: 'name',
      descending: false,
      collapsed: new Set(['p1']),
      filter: '',
    });
    expect(folded.map((r) => r.name)).toEqual(['Shop.Tests', 'web', 'x.ts']);
    const filtered = coverageRows(projects, {
      sort: 'name',
      descending: false,
      collapsed: new Set(),
      filter: 'x.TS',
    });
    expect(filtered.map((r) => r.name)).toEqual(['web', 'x.ts']);
  });

  it('diff rows: the most changed lines never run first', () => {
    const rows = diffRows(
      {
        files: [
          { path: 'src/a.cs', coverable: 3, covered: 3, uncovered: [], partial: [] },
          { path: 'src/b.cs', coverable: 4, covered: 1, uncovered: [3, 4, 9], partial: [] },
        ],
        coverable: 7,
        covered: 4,
      },
      '',
    );
    expect(rows.map((r) => [r.name, r.firstUncovered, r.covered, r.coverable])).toEqual([
      ['b.cs', 3, 1, 4],
      ['a.cs', null, 3, 3],
    ]);
  });
});

describe('HTML summary', () => {
  const palette: HtmlPalette = {
    bg: 'var-bg',
    text: 'var-text',
    muted: 'var-muted',
    border: 'var-border',
    covered: 'var-covered',
    partial: 'var-partial',
    uncovered: 'var-uncovered',
    font: 'sans-serif',
  };

  it('a standalone page in the palette given, texts escaped', () => {
    const html = coverageHtml(
      'Shop <&>',
      [project('p1', 'Shop.Tests', [['src/A.cs', file('/w/src/A.cs', [1, 0, 0, 2])]])],
      Date.UTC(2026, 10, 3, 12),
      t,
      palette,
    );
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('Shop &lt;&amp;&gt;');
    expect(html).toContain('<td class="path">src/A.cs</td>');
    expect(html).toContain('<td class="lines">2–3</td>');
    expect(html).toContain('--covered: var-covered');
    // Only the palette's colours: none written in the page itself.
    expect(html).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(/i);
  });
});

describe('collectors', () => {
  const base: TestProject = {
    id: 'p',
    name: 'P',
    framework: 'vitest',
    platform: 'node',
    path: 'package.json',
    dir: '',
    tests: [],
  };
  it('why a project has no coverage', () => {
    expect(coverageBlocker({ ...base, coverage: 'vitest-v8' })).toBeNull();
    expect(coverageBlocker({ ...base, coverage: 'vitest-missing' })).toBe('vitestProvider');
    expect(coverageBlocker({ ...base, framework: 'karma' })).toBe('runner');
  });
});

describe('demo coverage', () => {
  it('a run with coverage of Contoso.Shop.Tests reports Order.cs as coverlet would', async () => {
    const [xunit] = await demoTests.discover(SHOP, {
      dotnet: [{ path: 'tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj', packages: [] }],
      js: false,
    });
    expect(xunit.coverage).toBe('coverlet-collector');
    const command = await demoTests.command(SHOP, {
      project: { ...xunit, tests: [] },
      tests: [],
      noBuild: true,
      debug: false,
      coverage: true,
    });
    expect(command.spec.args).toContain('XPlat Code Coverage');
    const report = await demoTests.results(command.resultsDir);
    const order = report.coverage?.files.find((f) => f.path.endsWith('/Orders/Order.cs'));
    expect(order?.package).toBe('Contoso.Shop.Domain');
    expect(order?.lines.find((l) => l.line === 36)).toEqual({
      line: 36,
      hits: 5,
      branches: 2,
      coveredBranches: 1,
    });
    // Coverage and debugging do not go together.
    await expect(
      demoTests.command(SHOP, {
        project: { ...xunit, tests: [] },
        tests: [],
        noBuild: true,
        debug: true,
        coverage: true,
      }),
    ).rejects.toMatchObject({ code: 'coverage-unavailable', detail: 'debug' });
  });

  it('the demo branch changed lines of Order.cs', async () => {
    expect(demoBranchChanges('/demo/elsewhere')).toBeNull();
    expect(demoBranchChanges(SHOP)?.base).toBe('origin/main');
    expect(await demoCoverage('karma:package.json')).toBeNull();
  });
});
