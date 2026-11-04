// Waterfall of a trace (issue #60): span tree, rows shown, bounds, critical path, ticks. Pure
// functions, tested in `trace.test.ts`.
// From Loginu 6e6cf01 `src/lib/trace.ts`; differences: English comments, Baku's types
// (`LogTrace`, optional `ts` and `position`).
import type { LogTrace as Trace, TraceLog, TraceSpan } from '../types';

/** Id of an event in the view (two sources may have the same `spanId`). */
export const spanKey = (span: Pick<TraceSpan, 'source' | 'index'>) =>
  `${span.source}:${span.index}`;

export interface SpanNode {
  span: TraceSpan;
  children: SpanNode[];
}

const byStart = (a: SpanNode, b: SpanNode) =>
  a.span.start - b.span.start || b.span.duration - a.span.duration;

/**
 * Span tree from `parentSpanId`. A span whose parent is not in the trace (root span, or parent
 * not received yet) is a root. Siblings ordered by start.
 */
export function buildTree(spans: TraceSpan[]): SpanNode[] {
  const nodes = new Map<string, SpanNode>();
  for (const span of spans) nodes.set(span.spanId, { span, children: [] });
  const roots: SpanNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.span.parentSpanId && nodes.get(node.span.parentSpanId);
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (list: SpanNode[]) => {
    list.sort(byStart);
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

export interface TraceRow {
  span: TraceSpan;
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
}

/** Rows shown, depth first; the children of a folded span are hidden. */
export function visibleRows(roots: SpanNode[], collapsed: ReadonlySet<string>): TraceRow[] {
  const rows: TraceRow[] = [];
  const walk = (node: SpanNode, depth: number) => {
    const key = spanKey(node.span);
    const isCollapsed = collapsed.has(key);
    rows.push({
      span: node.span,
      depth,
      hasChildren: node.children.length > 0,
      collapsed: isCollapsed,
    });
    if (!isCollapsed) node.children.forEach((child) => walk(child, depth + 1));
  };
  roots.forEach((root) => walk(root, 0));
  return rows;
}

/** Start and total duration of the trace (spans and logs), at least 1 ms. */
export function traceBounds(trace: Trace) {
  let start = Infinity;
  let end = -Infinity;
  for (const s of trace.spans) {
    start = Math.min(start, s.start);
    end = Math.max(end, s.start + s.duration);
  }
  for (const l of trace.logs) {
    if (l.ts === undefined) continue;
    start = Math.min(start, l.ts);
    end = Math.max(end, l.ts);
  }
  if (!Number.isFinite(start)) return { start: 0, total: 1 };
  return { start, total: Math.max(end - start, 1) };
}

/**
 * Critical path: the spans that make the total duration. From the longest root, back in time:
 * the child that ends last (before the current bound) is critical, then the bound becomes its
 * start, and so on; the same inside each of them.
 */
export function criticalPath(roots: SpanNode[]): Set<string> {
  const path = new Set<string>();
  const end = (n: SpanNode) => n.span.start + n.span.duration;
  const visit = (node: SpanNode) => {
    path.add(spanKey(node.span));
    let bound = end(node);
    const children = [...node.children].sort((a, b) => end(b) - end(a));
    for (const child of children) {
      if (end(child) <= bound + 0.001 && child.span.start >= node.span.start - 0.001) {
        visit(child);
        bound = child.span.start;
      }
    }
  };
  // Longest root first: it makes the duration of the trace.
  const longest = [...roots].sort((a, b) => end(b) - end(a))[0];
  if (longest) visit(longest);
  return path;
}

/**
 * Logs on the row of their span; when that span is hidden (folded branch), on the row of its
 * nearest shown ancestor. The others go on the "Logs" row.
 */
export function logsByRow(trace: Trace, rows: TraceRow[]) {
  const visible = new Set(rows.map((r) => r.span.spanId));
  const parentOf = new Map(trace.spans.map((s) => [s.spanId, s.parentSpanId]));
  const byRow = new Map<string, TraceLog[]>();
  const loose: TraceLog[] = [];
  for (const log of trace.logs) {
    let id = log.spanId;
    const seen = new Set<string>();
    while (id && !visible.has(id) && !seen.has(id)) {
      seen.add(id);
      id = parentOf.get(id) ?? '';
    }
    if (id && visible.has(id)) {
      byRow.set(id, [...(byRow.get(id) ?? []), log]);
    } else {
      loose.push(log);
    }
  }
  return { byRow, loose };
}

/** "Round" ticks (1, 2 or 5 × 10ⁿ ms): about `count` over the total duration. */
export function ticks(total: number, count = 5): number[] {
  const raw = total / Math.max(count, 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let t = 0; t <= total + step * 0.001; t += step) out.push(Number(t.toPrecision(12)));
  return out;
}

/** Kind of operation shown (colour of the bar): HTTP, SQL, RPC, messaging, internal. */
export function operationOf(span: TraceSpan): 'http' | 'db' | 'rpc' | 'messaging' | 'internal' {
  const op = span.operation;
  return op === 'http' || op === 'db' || op === 'rpc' || op === 'messaging' ? op : 'internal';
}

/** Span in error: error status, or ERROR level (HTTP 5xx answer). */
export const isError = (span: TraceSpan) =>
  span.status === 'error' || span.level === 'ERROR' || span.level === 'FATAL';
