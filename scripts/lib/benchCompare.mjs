// Comparison of benchmark results with a baseline (scripts/bench-compare.mjs, ADR 0008).

/** Regression threshold: 20 % slower than the baseline. */
export const THRESHOLD = 0.2;

/**
 * Absolute targets of specification §11, reported (never failing: they are checked on the
 * author's Windows machine). Headless Chromium waits for a display refresh after each key, so
 * its keystroke-to-paint includes up to 16.7 ms of vsync: the frame work is the comparable part.
 */
export const TARGETS = [
  { metric: 'ui.startup_start_page_ms', max: 1000, label: 'cold start to interactive shell' },
  { metric: 'ui.keystroke_frame_work_p95_ms', max: 16, label: 'keystroke frame work (p95)' },
  { metric: 'ui.explorer_100_projects_ms', max: 2000, label: '100-project solution explorer' },
];

/** Numeric metrics of the `ui` and `engine` sections, as `section.name`. */
export function metricsOf(results) {
  const out = {};
  for (const section of ['ui', 'engine'])
    for (const [name, value] of Object.entries(results?.[section] ?? {}))
      if (typeof value === 'number' && Number.isFinite(value)) out[`${section}.${name}`] = value;
  return out;
}

/** Difference allowed besides the threshold: values too small for 20 % to mean anything. */
export function noiseOf(metric, baseline) {
  const own = baseline?.noise?.[metric];
  if (typeof own === 'number') return own;
  if (metric.endsWith('_pct')) return 5;
  if (!metric.endsWith('_ms')) return 2;
  return metric.startsWith('engine.') ? 1 : 5;
}

/**
 * Compares every metric of the baseline: a regression when the current value is more than
 * 20 % above the baseline and the difference is above the noise. Metrics missing on one side
 * are listed, never failing (a new or removed benchmark).
 */
export function compare(baseline, results, threshold = THRESHOLD) {
  const before = metricsOf(baseline);
  const after = metricsOf(results);
  const rows = [];
  const regressions = [];
  for (const metric of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const base = before[metric];
    const current = after[metric];
    if (base === undefined || current === undefined) {
      rows.push({ metric, base, current, status: base === undefined ? 'new' : 'missing' });
      continue;
    }
    const change = base > 0 ? (current - base) / base : current > 0 ? Infinity : 0;
    const noise = noiseOf(metric, baseline);
    let status = 'ok';
    if (change > threshold && current - base > noise) {
      status = 'regression';
      regressions.push(metric);
    } else if (change < -threshold && base - current > noise) status = 'faster';
    rows.push({ metric, base, current, change, status });
  }
  return { rows, regressions, threshold };
}

const cell = (value) => (value === undefined ? '–' : String(value));

/** Table of the comparison, for the console and the job summary (Markdown). */
export function formatReport(report, baseline, results) {
  const lines = [
    `Baseline: ${baseline.date ?? '?'} (${baseline.machine?.cpu ?? '?'}); results: ${results.date ?? '?'} (${results.machine?.cpu ?? '?'})`,
    '',
    '| Metric | Baseline | Current | Change | Status |',
    '| ------ | -------: | ------: | -----: | ------ |',
  ];
  for (const row of report.rows) {
    const change =
      row.change === undefined || !Number.isFinite(row.change)
        ? '–'
        : `${row.change >= 0 ? '+' : ''}${(row.change * 100).toFixed(0)} %`;
    lines.push(
      `| ${row.metric} | ${cell(row.base)} | ${cell(row.current)} | ${change} | ${row.status} |`,
    );
  }
  return lines.join('\n');
}
