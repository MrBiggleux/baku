import { describe, expect, it } from 'vitest';
import {
  buildTree,
  criticalPath,
  logsByRow,
  spanKey,
  ticks,
  traceBounds,
  visibleRows,
} from './trace';
import type { LogTrace as Trace, TraceLog, TraceSpan } from '../types';

let next = 0;
const span = (spanId: string, parent: string, start: number, duration: number): TraceSpan => ({
  source: 0,
  index: next++,
  spanId,
  parentSpanId: parent,
  name: spanId,
  service: 'api',
  kind: '',
  operation: '',
  status: '',
  level: 'INFO',
  start,
  duration,
  attributes: [],
});
const log = (spanId: string, ts: number): TraceLog => ({
  source: 0,
  index: next++,
  spanId,
  ts,
  level: 'INFO',
  message: `log ${spanId}`,
});

// From Loginu 6e6cf01 `src/lib/trace.test.ts`, in English.
// GET (0 → 100): SQL (5 → 25), then an HTTP call (30 → 90) holding a cache read (40 → 45).
const get = span('get', '', 0, 100);
const sql = span('sql', 'get', 5, 20);
const http = span('http', 'get', 30, 60);
const cache = span('cache', 'http', 40, 5);
const orphan = span('orphan', 'unknown', 50, 10);
const trace: Trace = {
  traceId: 't',
  spans: [cache, http, sql, get, orphan],
  logs: [log('cache', 42), log('', 120), log('sql', 10)],
  truncated: false,
};

describe('waterfall of a trace', () => {
  const roots = buildTree(trace.spans);

  it('builds the tree, siblings by start', () => {
    expect(roots.map((r) => r.span.spanId)).toEqual(['get', 'orphan']);
    expect(roots[0].children.map((c) => c.span.spanId)).toEqual(['sql', 'http']);
    const rows = visibleRows(roots, new Set());
    expect(rows.map((r) => `${r.depth}:${r.span.spanId}`)).toEqual([
      '0:get',
      '1:sql',
      '1:http',
      '2:cache',
      '0:orphan',
    ]);
  });

  it('hides the children of a folded branch and puts their logs on it', () => {
    const rows = visibleRows(roots, new Set([spanKey(http)]));
    expect(rows.map((r) => r.span.spanId)).toEqual(['get', 'sql', 'http', 'orphan']);
    expect(rows[2].collapsed).toBe(true);
    const { byRow, loose } = logsByRow(trace, rows);
    expect(byRow.get('http')?.map((l) => l.ts)).toEqual([42]);
    expect(byRow.get('sql')?.map((l) => l.ts)).toEqual([10]);
    expect(loose.map((l) => l.ts)).toEqual([120]);
  });

  it('measures the trace, logs included', () => {
    expect(traceBounds(trace)).toEqual({ start: 0, total: 120 });
    expect(traceBounds({ ...trace, spans: [], logs: [] })).toEqual({ start: 0, total: 1 });
  });

  it('finds the critical path', () => {
    const path = criticalPath(roots);
    // The HTTP call ends last, then the SQL query, which ends before its start.
    expect([...path].sort()).toEqual([get, sql, http, cache].map(spanKey).sort());
  });

  it('ticks the timeline with round steps', () => {
    expect(ticks(100)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(ticks(182.4)).toEqual([0, 50, 100, 150]);
    expect(ticks(3.5)).toEqual([0, 1, 2, 3]);
  });
});
