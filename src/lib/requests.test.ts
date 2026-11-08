import { describe, expect, it } from 'vitest';
import {
  appendRequests,
  filterRequests,
  formatDuration,
  normalizeSql,
  repeatedSql,
  requestFlags,
  requestSummary,
  timeline,
} from './requests';
import type { TracedRequest } from './types';

const LINES = 'SELECT "l"."Id" FROM "Lines" AS "l" WHERE "l"."OrderId" = @__o_Id_0';

const request = (seq: number, patch: Partial<TracedRequest> = {}): TracedRequest => ({
  seq,
  method: 'GET',
  path: '/orders',
  query: '',
  status: 200,
  start: 1_700_000_000_000 + seq,
  duration: 42,
  traceId: 'abc',
  sql: [],
  http: [],
  exceptions: [],
  logs: [],
  dropped: 0,
  ...patch,
});

describe('requests', () => {
  it('folds the literals of SQL commands', () => {
    expect(normalizeSql("SELECT * FROM T WHERE Id = 42 AND Name = 'O''Brien'")).toBe(
      'SELECT * FROM T WHERE Id = ? AND Name = ?',
    );
    expect(normalizeSql('SELECT *\n  FROM T WHERE Id IN (1, 2, 3)')).toBe(
      'SELECT * FROM T WHERE Id IN (?)',
    );
  });

  it('finds the N+1 pattern', () => {
    const sql = [
      { text: 'SELECT * FROM "Orders"', duration: 2, offset: 1, source: 'ef' as const },
      ...[1, 2, 3].map((i) => ({
        text: LINES,
        duration: 0.5,
        offset: 2 + i,
        source: 'ef' as const,
      })),
      { text: 'SELECT * FROM T WHERE Id = 7', duration: 1, offset: 9, source: 'ado' as const },
      { text: 'SELECT * FROM T WHERE Id = 8', duration: 1, offset: 10, source: 'ado' as const },
    ];
    expect(repeatedSql(sql)).toEqual([{ text: LINES, count: 3, total: 1.5 }]);
    expect(repeatedSql(sql, 2).map((r) => r.count)).toEqual([3, 2]);
    const flags = requestFlags(
      request(1, {
        sql,
        exceptions: [
          { type: 'System.FormatException', message: 'bad', offset: 5, unhandled: false },
        ],
      }),
    );
    expect(flags).toMatchObject({ sqlCount: 6, sqlTime: 5.5, nPlusOne: true, hidden: 1 });
    expect(flags.outcome).toBe('ok');
    expect(requestFlags(request(2, { status: 503 })).outcome).toBe('server-error');
    expect(requestFlags(request(3, { status: 404 })).outcome).toBe('client-error');
  });

  it('orders the timeline and filters, appends and summarises requests', () => {
    const r = request(1, {
      sql: [{ text: 'SELECT 1', duration: 1, offset: 5, source: 'ef' }],
      http: [{ method: 'GET', uri: 'http://x/a', status: 'OK', duration: 20, offset: 2 }],
      exceptions: [{ type: 'E', message: 'm', offset: 8, unhandled: true }],
      logs: [{ level: 3, category: 'App', message: 'careful', offset: 1 }],
    });
    expect(timeline(r).map((i) => i.kind)).toEqual(['http', 'sql', 'exception']);
    expect(timeline(r, true).map((i) => i.kind)).toEqual(['log', 'http', 'sql', 'exception']);

    const list = [r, request(2, { path: '/health', status: 500 })];
    expect(filterRequests(list, 'HEALTH').map((x) => x.seq)).toEqual([2]);
    expect(filterRequests(list, '500').map((x) => x.seq)).toEqual([2]);
    expect(filterRequests(list, ' ')).toHaveLength(2);

    expect(appendRequests([r], [r, request(2)]).map((x) => x.seq)).toEqual([1, 2]);
    expect(
      appendRequests(
        [],
        [1, 2, 3].map((s) => request(s)),
        2,
      ).map((x) => x.seq),
    ).toEqual([2, 3]);

    const summary = requestSummary(r);
    expect(summary).toContain('GET /orders -> 200 in 42 ms');
    expect(summary).toContain('unhandled E: m');
    expect(summary).toContain('[App] careful');
    expect(formatDuration(0.42)).toBe('0.4 ms');
    expect(formatDuration(1250)).toBe('1.25 s');
  });
});
