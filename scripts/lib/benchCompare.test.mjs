import { describe, expect, it } from 'vitest';
import { compare, formatReport, metricsOf, noiseOf } from './benchCompare.mjs';

const baseline = {
  date: '2026-11-02',
  machine: { cpu: 'Xeon' },
  ui: { startup_start_page_ms: 300, keystroke_p50_ms: 18, typing_long_tasks: 0 },
  engine: { solution_100_projects_ms: 0.5, search_rare_literal_ms: 50 },
  noise: { 'ui.keystroke_p50_ms': 1 },
};

describe('benchmark comparison', () => {
  it('reads the numeric metrics of both sections', () => {
    expect(metricsOf({ ui: { a_ms: 1, b: 'x' }, engine: { c_ms: 2 }, other: { d: 3 } })).toEqual({
      'ui.a_ms': 1,
      'engine.c_ms': 2,
    });
  });

  it('fails on more than 20 % slower, beyond the noise', () => {
    const report = compare(baseline, {
      ui: { startup_start_page_ms: 380, keystroke_p50_ms: 22, typing_long_tasks: 1 },
      engine: { solution_100_projects_ms: 0.9, search_rare_literal_ms: 59 },
    });
    // 300 → 380 ms (+27 %), 18 → 22 ms (+22 %, noise 1 ms): regressions.
    expect(report.regressions).toEqual(['ui.startup_start_page_ms', 'ui.keystroke_p50_ms']);
    const status = Object.fromEntries(report.rows.map((r) => [r.metric, r.status]));
    // 0 → 1 long task and 0.5 → 0.9 ms: within the noise; 50 → 59 ms: +18 %.
    expect(status['ui.typing_long_tasks']).toBe('ok');
    expect(status['engine.solution_100_projects_ms']).toBe('ok');
    expect(status['engine.search_rare_literal_ms']).toBe('ok');
  });

  it('notes faster, new and missing metrics without failing', () => {
    const report = compare(baseline, {
      ui: { startup_start_page_ms: 200, keystroke_p50_ms: 18, scroll_frame_p95_ms: 17 },
      engine: { solution_100_projects_ms: 0.5, search_rare_literal_ms: 50 },
    });
    expect(report.regressions).toEqual([]);
    const status = Object.fromEntries(report.rows.map((r) => [r.metric, r.status]));
    expect(status['ui.startup_start_page_ms']).toBe('faster');
    expect(status['ui.scroll_frame_p95_ms']).toBe('new');
    expect(status['ui.typing_long_tasks']).toBe('missing');
    expect(formatReport(report, baseline, { date: 'now' })).toContain(
      '| ui.startup_start_page_ms | 300 | 200 | -33 % | faster |',
    );
  });

  it('gives small values a noise margin', () => {
    expect(noiseOf('engine.x_ms', {})).toBe(1);
    expect(noiseOf('ui.x_ms', {})).toBe(5);
    expect(noiseOf('ui.x_pct', {})).toBe(5);
    expect(noiseOf('ui.long_tasks', {})).toBe(2);
    expect(noiseOf('ui.keystroke_p50_ms', baseline)).toBe(1);
  });
});
