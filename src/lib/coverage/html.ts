// HTML summary of a coverage run (issue #77): a standalone page Baku writes itself (ADR 0014:
// no ReportGenerator, and none of its PRO features). Totals, then each project's files with
// their line and branch percentages and the lines never run. The colours are the active
// theme's, read by the caller (`HtmlPalette`): no colour is written here.
import { branchRate, escapeXml, lineRate, reportTotals, type Totals } from '@bestiaire/coverage';
import { currentLocale, type Translate } from '../../i18n';
import type { ProjectCoverage } from '../../store/coverage';
import { formatPercent, lineRanges, linesWith } from './format';

/** Colours and fonts of the page, from the theme (`getComputedStyle`). */
export interface HtmlPalette {
  bg: string;
  text: string;
  muted: string;
  border: string;
  covered: string;
  partial: string;
  uncovered: string;
  font: string;
}

const esc = escapeXml;

/** The palette of the active theme. */
export function themePalette(): HtmlPalette {
  const style = getComputedStyle(document.documentElement);
  const v = (name: string) => style.getPropertyValue(name).trim();
  return {
    bg: v('--editor-bg') || v('--bg'),
    text: v('--text'),
    muted: v('--text-muted'),
    border: v('--border'),
    covered: v('--cov-covered'),
    partial: v('--cov-partial'),
    uncovered: v('--cov-uncovered'),
    font: v('--font-ui') || 'sans-serif',
  };
}

function bar(totals: Totals, locale: string) {
  const rate = lineRate(totals);
  const width = Math.round((rate ?? 0) * 100);
  return `<span class="bar" aria-hidden="true"><span style="width:${width}%"></span></span> ${esc(
    formatPercent(rate, locale),
  )}`;
}

function counts(covered: number, total: number) {
  return `<span class="muted">${covered} / ${total}</span>`;
}

/** The page. */
export function coverageHtml(
  workspace: string,
  projects: readonly ProjectCoverage[],
  at: number,
  t: Translate,
  palette: HtmlPalette,
): string {
  const locale = currentLocale();
  const all = projects.reduce(
    (sum, p) => {
      const totals = reportTotals(p.report);
      return {
        lines: sum.lines + totals.lines,
        coveredLines: sum.coveredLines + totals.coveredLines,
        branches: sum.branches + totals.branches,
        coveredBranches: sum.coveredBranches + totals.coveredBranches,
      };
    },
    { lines: 0, coveredLines: 0, branches: 0, coveredBranches: 0 },
  );
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(
    at,
  );
  const head = `<tr><th scope="col">${esc(t('coverage.columns.file'))}</th><th scope="col">${esc(
    t('coverage.columns.lines'),
  )}</th><th scope="col">${esc(t('coverage.columns.branches'))}</th><th scope="col">${esc(
    t('coverage.columns.uncoveredLines'),
  )}</th></tr>`;
  const sections = projects.map((project) => {
    const rows = [...project.files]
      .sort((a, b) => (a.file.path < b.file.path ? -1 : 1))
      .map(({ file, location, totals }) => {
        const uncovered = lineRanges(linesWith(file, 'uncovered'));
        return `<tr><td class="path">${esc(location ?? file.path)}</td><td>${bar(
          totals,
          locale,
        )} ${counts(totals.coveredLines, totals.lines)}</td><td>${esc(
          formatPercent(branchRate(totals), locale),
        )} ${counts(totals.coveredBranches, totals.branches)}</td><td class="lines">${esc(
          uncovered,
        )}</td></tr>`;
      });
    return `<section><h2>${esc(project.name)}</h2><p>${esc(
      t('coverage.html.projectTotals', {
        lines: formatPercent(lineRate(project.totals), locale),
        branches: formatPercent(branchRate(project.totals), locale),
      }),
    )}</p><table><thead>${head}</thead><tbody>${rows.join('')}</tbody></table></section>`;
  });
  const title = t('coverage.html.title', { name: workspace });
  return `<!doctype html>
<html lang="${esc(locale)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Baku">
<title>${esc(title)}</title>
<style>
:root { --bg: ${palette.bg}; --text: ${palette.text}; --muted: ${palette.muted}; --border: ${palette.border}; --covered: ${palette.covered}; --partial: ${palette.partial}; --uncovered: ${palette.uncovered}; }
body { margin: 2rem auto; max-width: 72rem; padding: 0 1rem; background: var(--bg); color: var(--text); font: 14px/1.5 ${palette.font}; }
h1 { font-size: 1.5rem; margin: 0 0 .25rem; } h2 { font-size: 1.1rem; margin: 2rem 0 .25rem; }
.muted, p { color: var(--muted); }
table { width: 100%; border-collapse: collapse; margin-top: .5rem; }
th, td { text-align: left; padding: .3rem .5rem; border-bottom: 1px solid var(--border); vertical-align: top; }
th { font-weight: 600; }
.path, .lines { font-family: ui-monospace, monospace; word-break: break-all; }
.lines { color: var(--uncovered); }
.bar { display: inline-block; width: 6rem; height: .5rem; vertical-align: middle; background: color-mix(in srgb, var(--uncovered) 35%, transparent); border-radius: 2px; overflow: hidden; }
.bar > span { display: block; height: 100%; background: var(--covered); }
.totals { display: flex; gap: 2rem; margin: 1rem 0; font-size: 1.1rem; }
</style>
</head>
<body>
<h1>${esc(title)}</h1>
<p>${esc(date)}</p>
<div class="totals"><span><strong>${esc(t('coverage.columns.lines'))}</strong> ${bar(all, locale)} ${counts(
    all.coveredLines,
    all.lines,
  )}</span><span><strong>${esc(t('coverage.columns.branches'))}</strong> ${esc(
    formatPercent(branchRate(all), locale),
  )} ${counts(all.coveredBranches, all.branches)}</span></div>
${sections.join('\n')}
</body>
</html>
`;
}
