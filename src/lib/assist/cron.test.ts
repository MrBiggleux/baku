import { describe, expect, it } from 'vitest';
import { describeCron, looksLikeCron, nextOccurrences, parseCron } from './cron';

describe('cron expressions', () => {
  it('parses the dialects and reports faults with positions', () => {
    expect(parseCron('*/5 * * * *').dialect).toBe('unix');
    expect(parseCron('0 */5 * * * *').dialect).toBe('seconds');
    expect(parseCron('0 0 12 ? * MON-FRI *').dialect).toBe('quartz');
    const bad = parseCron('61 * * * *');
    expect(bad.errors).toMatchObject([{ code: 'out-of-range', start: 0, end: 2, field: 'minute' }]);
    expect(parseCron('* * *').errors[0].code).toBe('field-count');
    expect(parseCron('0 0 12 * * MON', 'quartz').errors[0].code).toBe('quartz-question');
    expect(parseCron('0 9-5 * * *').errors[0].code).toBe('reversed');
  });

  it('describes as data', () => {
    expect(describeCron(parseCron('30 8,12 * * 1-5'))).toMatchObject({
      times: ['08:30', '12:30'],
      weekday: { kind: 'range', from: 1, to: 5 },
      day: { kind: 'every' },
    });
    expect(describeCron(parseCron('0 */5 * * * *'))).toMatchObject({
      times: null,
      minute: { kind: 'step', step: 5, whole: true },
      hour: { kind: 'every' },
    });
    expect(describeCron(parseCron('0 0 10 ? * 6L', 'quartz'))).toMatchObject({
      times: ['10:00'],
      weekday: { kind: 'lastWeekday', weekday: 5 },
    });
    expect(describeCron(parseCron('0 0 L * *'))?.day).toEqual({ kind: 'last', offset: 0 });
  });

  it('computes the next occurrences', () => {
    const from = new Date(Date.UTC(2026, 10, 8, 14, 7, 0)); // Sunday 8 November 2026, 14:07
    const iso = (d: Date[]) => d.map((x) => x.toISOString().slice(0, 16));
    expect(iso(nextOccurrences(parseCron('*/15 * * * *'), from, 3))).toEqual([
      '2026-11-08T14:15',
      '2026-11-08T14:30',
      '2026-11-08T14:45',
    ]);
    expect(iso(nextOccurrences(parseCron('0 9 * * MON-FRI'), from, 2))).toEqual([
      '2026-11-09T09:00',
      '2026-11-10T09:00',
    ]);
    // Day and weekday both restricted: either.
    expect(iso(nextOccurrences(parseCron('0 0 13 * 5'), from, 2))).toEqual([
      '2026-11-13T00:00',
      '2026-11-20T00:00',
    ]);
    expect(iso(nextOccurrences(parseCron('0 0 0 L * ?', 'quartz'), from, 1))).toEqual([
      '2026-11-30T00:00',
    ]);
    expect(iso(nextOccurrences(parseCron('0 0 0 ? * 2#1', 'quartz'), from, 1))).toEqual([
      '2026-12-07T00:00',
    ]);
    expect(nextOccurrences(parseCron('0 0 31 2 *'), from)).toEqual([]);
  });

  it('recognises cron text', () => {
    expect(looksLikeCron('0 */5 * * * *')).toBe(true);
    expect(looksLikeCron('hello world this is text')).toBe(false);
    expect(looksLikeCron('1 2 3')).toBe(false);
  });
});
