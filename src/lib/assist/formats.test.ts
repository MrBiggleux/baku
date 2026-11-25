import { describe, expect, it } from 'vitest';
import {
  culture,
  dateFormatWarnings,
  dotnetDateTokens,
  dotnetFormatKind,
  dotnetNumberTokens,
  formatAngularDate,
  formatAngularNumber,
  formatDotnetDate,
  formatDotnetNumber,
  parseDigitsInfo,
} from './formats';

const fr = culture('fr-FR');
const en = culture('en-US');
// Saturday 7 March 2026, 09:05:03.042 local time.
const date = new Date(2026, 2, 7, 9, 5, 3, 42);
// The French group separator is a narrow no-break space.
const nbsp = (s: string) => s.replace(/\s/g, ' ');

describe('.NET formats', () => {
  it('formats dates, standard and custom', () => {
    expect(formatDotnetDate(date, 'd', fr)).toBe('07/03/2026');
    expect(formatDotnetDate(date, 'd', en)).toBe('3/7/2026');
    expect(formatDotnetDate(date, 'D', fr)).toBe('samedi 7 mars 2026');
    expect(formatDotnetDate(date, 't', en)).toBe('9:05 AM');
    expect(formatDotnetDate(date, 'yyyy-MM-dd HH:mm:ss.fff', fr)).toBe('2026-03-07 09:05:03.042');
    expect(formatDotnetDate(date, "dddd d MMMM 'à' H\\h", fr)).toBe('samedi 7 mars à 9h');
    expect(formatDotnetDate(date, 's', fr)).toBe('2026-03-07T09:05:03');
  });

  it('formats numbers, standard and custom', () => {
    expect(nbsp(formatDotnetNumber(1234.5678, 'N2', fr))).toBe('1 234,57');
    expect(formatDotnetNumber(1234.5678, 'N', en)).toBe('1,234.57');
    expect(formatDotnetNumber(1234.5678, 'F1', en)).toBe('1234.6');
    expect(formatDotnetNumber(1234.5678, 'E2', en)).toBe('1.23E+003');
    expect(formatDotnetNumber(42, 'D5', en)).toBe('00042');
    expect(formatDotnetNumber(255, 'X4', en)).toBe('00FF');
    expect(formatDotnetNumber(1234.5678, 'C', en)).toBe('$1,234.57');
    expect(nbsp(formatDotnetNumber(1234.5678, 'C', fr))).toBe('1 234,57 €');
    expect(formatDotnetNumber(1234.5678, '#,##0.00', en)).toBe('1,234.57');
    expect(formatDotnetNumber(0.5, '0.##', en)).toBe('0.5');
    expect(formatDotnetNumber(12, '0.##', en)).toBe('12');
    expect(formatDotnetNumber(0.256, '0.0%', en)).toBe('25.6%');
    expect(formatDotnetNumber(5551234567, '(###) ###-####', en)).toBe('(555) 123-4567');
    expect(formatDotnetNumber(-12.5, '0.00;(0.00);zero', en)).toBe('(12.50)');
    expect(formatDotnetNumber(0, '0.00;(0.00);zero', en)).toBe('zero');
    expect(formatDotnetNumber(-3, '0', en)).toBe('-3');
    expect(formatDotnetNumber(1234567, '#,##0,K', en)).toBe('1,235K');
    expect(() => formatDotnetNumber(1.5, 'D', en)).toThrow();
  });

  it('cuts formats into specifiers', () => {
    expect(dotnetDateTokens('dd/MM/yyyy').map((t) => t.key)).toEqual([
      'dd',
      'dateSeparator',
      'MM',
      'dateSeparator',
      'yyyy',
    ]);
    expect(dotnetNumberTokens('N2')).toEqual([
      { key: 'std:N', text: 'N2', start: 0, end: 2, n: 2 },
    ]);
    expect(dotnetNumberTokens('#,##0.00 €').map((t) => t.key)).toEqual([
      'digit',
      'group',
      'digit',
      'zero',
      'decimal',
      'zero',
      'literal',
    ]);
  });

  it('tells dates from numbers', () => {
    expect(dotnetFormatKind('N2')).toBe('number');
    expect(dotnetFormatKind('t')).toBe('date');
    expect(dotnetFormatKind('d')).toBe('both');
    expect(dotnetFormatKind('d', 'order.CreatedAt')).toBe('date');
    expect(dotnetFormatKind('D', 'invoice.Total')).toBe('number');
    expect(dotnetFormatKind('dd/MM/yyyy')).toBe('date');
    expect(dotnetFormatKind('0.00')).toBe('number');
  });

  it('finds the classic slips', () => {
    expect(dateFormatWarnings('dd/mm/yyyy', 'dotnet')).toEqual([
      { code: 'minutes-for-month', start: 3, end: 5, suggestion: 'MM' },
    ]);
    expect(dateFormatWarnings('YYYY-MM-DD', 'dotnet').map((w) => [w.code, w.suggestion])).toEqual([
      ['not-specifier', 'yyyy'],
      ['not-specifier', 'dd'],
    ]);
    expect(dateFormatWarnings('hh:mm', 'dotnet')[0].code).toBe('twelve-hour');
    expect(dateFormatWarnings('hh:mm tt', 'dotnet')).toEqual([]);
    expect(dateFormatWarnings('HH:MM', 'dotnet')[0]).toMatchObject({
      code: 'month-for-minutes',
      suggestion: 'mm',
    });
    expect(dateFormatWarnings('YYYY', 'angular')[0].code).toBe('week-year');
    expect(dateFormatWarnings("dd/MM/yyyy 'at' HH:mm", 'dotnet')).toEqual([]);
  });
});

describe('Angular formats', () => {
  it('formats dates and numbers', () => {
    expect(formatAngularDate(date, 'dd/MM/y HH:mm', 'fr-FR')).toBe('07/03/2026 09:05');
    expect(formatAngularDate(date, 'EEEE d MMMM', 'en-US')).toBe('Saturday 7 March');
    expect(formatAngularDate(date, 'shortDate', 'en-US')).toBe('3/7/26');
    expect(formatAngularNumber(3.14159, 'number', '1.2-2', 'en-US')).toBe('3.14');
    expect(formatAngularNumber(0.256, 'percent', '1.0-1', 'en-US')).toBe('25.6%');
    expect(formatAngularNumber(12, 'currency', '', 'en-US', 'EUR')).toBe('€12.00');
    expect(parseDigitsInfo('3.1-5')).toEqual({ minInt: 3, minFrac: 1, maxFrac: 5 });
    expect(parseDigitsInfo('1.5-2')).toBeNull();
  });
});
