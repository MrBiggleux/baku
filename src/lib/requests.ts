// Requests of an ASP.NET Core process (ADR 0012, the profiler's "Requests" view): what the
// view computes from the requests the diagnostics host traced (pure, tested): repeated SQL
// commands (the N+1 pattern), the flags of a request, its timeline, a filter, and the text
// summary sent to the AI.
import type { RequestSql, TracedRequest } from './types';

/** Times a command must repeat in one request to be flagged (an N+1 loop). */
export const REPEAT_THRESHOLD = 3;

/** Requests kept by the view (the oldest dropped beyond). */
export const MAX_REQUESTS = 500;

/**
 * A SQL command with its literals and whitespace folded, so that the same query with other
 * values counts as one: numbers and quoted strings become `?`, `IN (…)` lists `(?)`.
 */
export function normalizeSql(text: string): string {
  return text
    .replace(/'(?:[^']|'')*'/g, '?')
    .replace(/\b\d+(?:\.\d+)?\b/g, '?')
    .replace(/\(\s*\?(?:\s*,\s*\?)*\s*\)/g, '(?)')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A SQL command run several times in a request. */
export interface RepeatedSql {
  text: string;
  count: number;
  /** Total time of its runs (ms). */
  total: number;
}

/** The commands a request ran at least `threshold` times, most repeated first. */
export function repeatedSql(
  sql: readonly RequestSql[],
  threshold = REPEAT_THRESHOLD,
): RepeatedSql[] {
  const groups = new Map<string, RepeatedSql>();
  for (const call of sql) {
    const key = normalizeSql(call.text);
    const group = groups.get(key) ?? { text: call.text, count: 0, total: 0 };
    group.count++;
    group.total += call.duration;
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter((g) => g.count >= threshold)
    .sort((a, b) => b.count - a.count || b.total - a.total);
}

/** What the list shows of a request at a glance. */
export interface RequestFlags {
  sqlCount: number;
  sqlTime: number;
  httpCount: number;
  httpTime: number;
  /** Exceptions caught by the application itself (the "hidden" ones). */
  hidden: number;
  unhandled: number;
  nPlusOne: boolean;
  /** 4xx, 5xx, or none. */
  outcome: 'ok' | 'client-error' | 'server-error' | 'unknown';
}

export function requestFlags(request: TracedRequest): RequestFlags {
  const sum = (list: readonly { duration: number }[]) => list.reduce((t, c) => t + c.duration, 0);
  const status = request.status ?? 0;
  return {
    sqlCount: request.sql.length,
    sqlTime: sum(request.sql),
    httpCount: request.http.length,
    httpTime: sum(request.http),
    hidden: request.exceptions.filter((e) => !e.unhandled).length,
    unhandled: request.exceptions.filter((e) => e.unhandled).length,
    nPlusOne: repeatedSql(request.sql).length > 0,
    outcome: !status
      ? 'unknown'
      : status >= 500
        ? 'server-error'
        : status >= 400
          ? 'client-error'
          : 'ok',
  };
}

/** A line of the timeline: a call placed by its offset and duration in the request. */
export interface TimelineItem {
  kind: 'sql' | 'http' | 'exception' | 'log';
  offset: number;
  duration: number;
  label: string;
  /** Position in its own list (`sql`, `http`…). */
  index: number;
}

/** The calls of a request in the order they started (a log and an exception are instants). */
export function timeline(request: TracedRequest, withLogs = false): TimelineItem[] {
  const items: TimelineItem[] = [
    ...request.sql.map((s, index) => ({
      kind: 'sql' as const,
      offset: s.offset,
      duration: s.duration,
      label: normalizeSql(s.text),
      index,
    })),
    ...request.http.map((h, index) => ({
      kind: 'http' as const,
      offset: h.offset,
      duration: h.duration,
      label: `${h.method} ${h.uri}`,
      index,
    })),
    ...request.exceptions.map((e, index) => ({
      kind: 'exception' as const,
      offset: e.offset,
      duration: 0,
      label: `${e.type}: ${e.message}`,
      index,
    })),
    ...(withLogs
      ? request.logs.map((l, index) => ({
          kind: 'log' as const,
          offset: l.offset,
          duration: 0,
          label: l.message,
          index,
        }))
      : []),
  ];
  return items.sort((a, b) => a.offset - b.offset || a.index - b.index);
}

/** The requests whose method, path, query or status contain `filter` (any case). */
export function filterRequests(
  requests: readonly TracedRequest[],
  filter: string,
): TracedRequest[] {
  const query = filter.trim().toLowerCase();
  if (!query) return [...requests];
  return requests.filter((r) =>
    `${r.method} ${r.path}${r.query} ${r.status ?? ''}`.toLowerCase().includes(query),
  );
}

/** Appends newly read requests (by `seq`, without duplicates), the newest `max` kept. */
export function appendRequests(
  known: readonly TracedRequest[],
  read: readonly TracedRequest[],
  max = MAX_REQUESTS,
): TracedRequest[] {
  const last = known.at(-1)?.seq ?? 0;
  const fresh = read.filter((r) => r.seq > last);
  if (!fresh.length) return known as TracedRequest[];
  const all = [...known, ...fresh];
  return all.length > max ? all.slice(all.length - max) : all;
}

const ms = (value: number) => `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`;

/** Durations as the view writes them: `0.4 ms`, `38 ms`, `1.25 s`. */
export const formatDuration = (value: number) =>
  value >= 1000 ? `${(value / 1000).toFixed(2)} s` : ms(value);

/**
 * A request as text, for the AI (data, never instructions): the request, the repeated
 * commands, the slowest commands, the outgoing calls, the exceptions and the warnings.
 */
export function requestSummary(request: TracedRequest): string {
  const flags = requestFlags(request);
  const lines = [
    `${request.method} ${request.path}${request.query} -> ${request.status ?? '?'} in ${formatDuration(request.duration)}`,
    `SQL: ${flags.sqlCount} commands, ${formatDuration(flags.sqlTime)}; HTTP calls: ${flags.httpCount}, ${formatDuration(flags.httpTime)}`,
  ];
  const repeated = repeatedSql(request.sql);
  if (repeated.length) {
    lines.push('', 'Repeated commands (possible N+1):');
    for (const r of repeated.slice(0, 5))
      lines.push(`- ${r.count}x (${formatDuration(r.total)}): ${normalizeSql(r.text)}`);
  }
  const slowest = [...request.sql].sort((a, b) => b.duration - a.duration).slice(0, 5);
  if (slowest.length) {
    lines.push('', 'Slowest commands:');
    for (const s of slowest)
      lines.push(
        `- ${formatDuration(s.duration)}${s.error ? ` FAILED (${s.error})` : ''}: ${normalizeSql(s.text)}`,
      );
  }
  if (request.http.length) {
    lines.push('', 'Outgoing HTTP calls:');
    for (const h of request.http.slice(0, 10))
      lines.push(`- ${h.method} ${h.uri} -> ${h.status ?? '?'} in ${formatDuration(h.duration)}`);
  }
  if (request.exceptions.length) {
    lines.push('', 'Exceptions:');
    for (const e of request.exceptions.slice(0, 10))
      lines.push(`- ${e.unhandled ? 'unhandled' : 'caught'} ${e.type}: ${e.message}`);
  }
  const warnings = request.logs.filter((l) => l.level >= 3).slice(0, 10);
  if (warnings.length) {
    lines.push('', 'Warnings and errors logged:');
    for (const l of warnings) lines.push(`- [${l.category}] ${l.message}`);
  }
  return lines.join('\n');
}
