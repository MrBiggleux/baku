// Cron expressions where .NET and web projects write them: 5 fields (GitHub Actions,
// Kubernetes, Hangfire / Cronos, node-cron), 6 fields with seconds first (Azure Functions
// NCRONTAB, Cronos, NestJS) and Quartz (6 or 7 fields, `?`, `L`, `W`, `#`, days 1 = Sunday).
// Parsed field by field with the faults and their positions, described as data for the UI's
// phrases, and the next occurrences computed. Pure, tested.

export type CronDialect = 'unix' | 'seconds' | 'quartz';

export type CronFieldName = 'second' | 'minute' | 'hour' | 'day' | 'month' | 'weekday' | 'year';

export interface CronRange {
  from: number;
  to: number;
  step: number;
}

export interface CronField {
  name: CronFieldName;
  text: string;
  start: number;
  end: number;
  /** `*` or `?` (a step on `*` is a range over the whole field). */
  any: boolean;
  ranges: CronRange[];
  /** Day of month: `L` (last day), `L-3`, `15W` (nearest weekday). */
  last?: { offset: number };
  nearestWeekday?: number;
  /** Day of week: `5L` (last Friday), `1#2` (second Monday); weekdays as 0 = Sunday. */
  lastWeekday?: number;
  nth?: { weekday: number; n: number };
}

export interface CronError {
  code: 'field-count' | 'syntax' | 'out-of-range' | 'reversed' | 'quartz-question';
  start: number;
  end: number;
  field?: CronFieldName;
  detail?: string;
}

export interface ParsedCron {
  dialect: CronDialect;
  fields: CronField[];
  errors: CronError[];
}

const LIMITS: Record<CronFieldName, [number, number]> = {
  second: [0, 59],
  minute: [0, 59],
  hour: [0, 23],
  day: [1, 31],
  month: [1, 12],
  weekday: [0, 7],
  year: [1970, 2199],
};

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

/** Field names in order for a count of fields and a dialect. */
function layout(count: number, dialect: CronDialect): CronFieldName[] | null {
  const five: CronFieldName[] = ['minute', 'hour', 'day', 'month', 'weekday'];
  if (dialect === 'unix') return count === 5 ? five : null;
  if (dialect === 'seconds') return count === 6 ? ['second', ...five] : count === 5 ? five : null;
  if (count === 6) return ['second', ...five];
  if (count === 7) return ['second', ...five, 'year'];
  return null;
}

/** The dialect a number of fields means when the context does not say. */
export function dialectFor(fields: number, hint?: CronDialect): CronDialect {
  if (hint) return hint;
  return fields === 5 ? 'unix' : fields === 7 ? 'quartz' : 'seconds';
}

/** A value of a field: a number, or a month / day name. */
function valueOf(name: CronFieldName, raw: string, dialect: CronDialect): number | null {
  const upper = raw.toUpperCase();
  if (name === 'month' && MONTHS.includes(upper)) return MONTHS.indexOf(upper) + 1;
  if (name === 'weekday' && DAYS.includes(upper)) return DAYS.indexOf(upper);
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  // Quartz numbers the days 1 (Sunday) to 7 (Saturday).
  if (name === 'weekday' && dialect === 'quartz') return n === 0 ? -1 : n - 1;
  return n;
}

function parseField(
  name: CronFieldName,
  text: string,
  start: number,
  dialect: CronDialect,
  errors: CronError[],
): CronField {
  const field: CronField = { name, text, start, end: start + text.length, any: false, ranges: [] };
  const [min, max] = dialect === 'quartz' && name === 'weekday' ? [0, 6] : LIMITS[name];
  const fail = (code: CronError['code'], at: number, length: number, detail?: string) =>
    errors.push({
      code,
      start: at,
      end: at + Math.max(length, 1),
      field: name,
      ...(detail ? { detail } : {}),
    });
  let offset = start;
  for (const part of text.split(',')) {
    const at = offset;
    offset += part.length + 1;
    if (part === '?') {
      if (dialect !== 'quartz' && name !== 'day' && name !== 'weekday') fail('syntax', at, 1);
      field.any = true;
      continue;
    }
    if (name === 'day') {
      const last = /^L(?:-(\d+))?$/i.exec(part);
      if (last) {
        field.last = { offset: Number(last[1] ?? 0) };
        continue;
      }
      if (/^LW$/i.test(part)) {
        field.last = { offset: 0 };
        field.nearestWeekday = -1;
        continue;
      }
      const w = /^(\d+)W$/i.exec(part);
      if (w) {
        field.nearestWeekday = Number(w[1]);
        if (field.nearestWeekday < 1 || field.nearestWeekday > 31)
          fail('out-of-range', at, part.length);
        continue;
      }
    }
    if (name === 'weekday') {
      const lastDay = /^(\w+)L$/i.exec(part);
      if (lastDay) {
        const v = valueOf(name, lastDay[1], dialect);
        if (v === null || v < 0 || v > 7) fail('syntax', at, part.length);
        else field.lastWeekday = v % 7;
        continue;
      }
      const nth = /^(\w+)#([1-5])$/.exec(part);
      if (nth) {
        const v = valueOf(name, nth[1], dialect);
        if (v === null || v < 0 || v > 7) fail('syntax', at, part.length);
        else field.nth = { weekday: v % 7, n: Number(nth[2]) };
        continue;
      }
    }
    const m = /^(\*|\w+)(?:-(\w+))?(?:\/(\d+))?$/.exec(part);
    if (!m) {
      fail('syntax', at, part.length);
      continue;
    }
    const step = m[3] !== undefined ? Number(m[3]) : 1;
    if (step < 1) {
      fail('out-of-range', at, part.length);
      continue;
    }
    if (m[1] === '*') {
      if (m[2] !== undefined) {
        fail('syntax', at, part.length);
        continue;
      }
      if (step === 1) field.any = true;
      field.ranges.push({
        from: min,
        to: name === 'weekday' && dialect !== 'quartz' ? 6 : max,
        step,
      });
      continue;
    }
    const from = valueOf(name, m[1], dialect);
    // `5/15`: from 5 to the end, every 15.
    const to = m[2] !== undefined ? valueOf(name, m[2], dialect) : m[3] !== undefined ? max : from;
    if (from === null || to === null) {
      fail('syntax', at, part.length);
      continue;
    }
    if (from < min || from > max || to < min || to > max) {
      fail('out-of-range', at, part.length, `${min}-${max}`);
      continue;
    }
    if (to < from && name !== 'weekday') {
      fail('reversed', at, part.length);
      continue;
    }
    field.ranges.push({ from, to, step });
  }
  return field;
}

export function parseCron(expression: string, hint?: CronDialect): ParsedCron {
  const errors: CronError[] = [];
  const parts: { text: string; start: number }[] = [];
  for (const m of expression.matchAll(/\S+/g)) parts.push({ text: m[0], start: m.index! });
  const dialect = dialectFor(parts.length, hint);
  const names = layout(parts.length, dialect);
  if (!names) {
    errors.push({
      code: 'field-count',
      start: 0,
      end: Math.max(expression.length, 1),
      detail: String(parts.length),
    });
    return { dialect, fields: [], errors };
  }
  const fields = names.map((name, k) =>
    parseField(name, parts[k].text, parts[k].start, dialect, errors),
  );
  if (dialect === 'quartz') {
    const day = fields.find((f) => f.name === 'day')!;
    const weekday = fields.find((f) => f.name === 'weekday')!;
    // Quartz wants `?` in exactly one of the two.
    if ((day.text === '?') === (weekday.text === '?'))
      errors.push({ code: 'quartz-question', start: day.start, end: weekday.end });
  }
  return { dialect, fields, errors };
}

/** Values a field allows, in order (weekdays 0-6). */
function valuesOf(field: CronField): number[] {
  const set = new Set<number>();
  for (const r of field.ranges) {
    if (field.name === 'weekday' && r.to < r.from) {
      for (let v = r.from; v <= 6; v += r.step) set.add(v);
      for (let v = 0; v <= r.to; v += r.step) set.add(v);
      continue;
    }
    for (let v = r.from; v <= r.to; v += r.step) set.add(field.name === 'weekday' ? v % 7 : v);
  }
  return [...set].sort((a, b) => a - b);
}

/* Description: data the UI turns into phrases. */

export type FieldDescription =
  | { kind: 'every' }
  | { kind: 'step'; step: number; from: number; to: number; whole: boolean }
  | { kind: 'values'; values: number[] }
  | { kind: 'range'; from: number; to: number }
  | { kind: 'last'; offset: number }
  | { kind: 'nearestWeekday'; day: number }
  | { kind: 'lastWeekday'; weekday: number }
  | { kind: 'nth'; weekday: number; n: number };

export function describeField(field: CronField): FieldDescription {
  if (field.last && field.nearestWeekday === -1) return { kind: 'nearestWeekday', day: -1 };
  if (field.last) return { kind: 'last', offset: field.last.offset };
  if (field.nearestWeekday !== undefined)
    return { kind: 'nearestWeekday', day: field.nearestWeekday };
  if (field.lastWeekday !== undefined) return { kind: 'lastWeekday', weekday: field.lastWeekday };
  if (field.nth) return { kind: 'nth', ...field.nth };
  if (field.any || !field.ranges.length) return { kind: 'every' };
  if (field.ranges.length === 1) {
    const [r] = field.ranges;
    const [min, max] = LIMITS[field.name];
    const top = field.name === 'weekday' ? 6 : max;
    if (r.step > 1)
      return {
        kind: 'step',
        step: r.step,
        from: r.from,
        to: r.to,
        whole: r.from === min && r.to >= top,
      };
    if (r.from !== r.to) return { kind: 'range', from: r.from, to: r.to };
  }
  return { kind: 'values', values: valuesOf(field) };
}

export interface CronDescription {
  /** Precise times of day (`08:00`, `12:30:15`) when there are few; else per field. */
  times: string[] | null;
  second?: FieldDescription;
  minute: FieldDescription;
  hour: FieldDescription;
  day: FieldDescription;
  month: FieldDescription;
  weekday: FieldDescription;
  year?: FieldDescription;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function describeCron(parsed: ParsedCron): CronDescription | null {
  if (parsed.errors.length || !parsed.fields.length) return null;
  const get = (name: CronFieldName) => parsed.fields.find((f) => f.name === name);
  const second = get('second');
  const minute = get('minute')!;
  const hour = get('hour')!;
  const fixed = (f: CronField | undefined) =>
    !f || (!f.any && f.ranges.every((r) => r.step === 1 || r.from === r.to));
  let times: string[] | null = null;
  if (fixed(second) && fixed(minute) && fixed(hour)) {
    const s = second ? valuesOf(second) : [0];
    const m = valuesOf(minute);
    const h = valuesOf(hour);
    if (s.length * m.length * h.length <= 8)
      times = h.flatMap((hh) =>
        m.flatMap((mm) =>
          s.map(
            (ss) => `${pad(hh)}:${pad(mm)}${second && (ss || s.length > 1) ? `:${pad(ss)}` : ''}`,
          ),
        ),
      );
  }
  return {
    times,
    ...(second ? { second: describeField(second) } : {}),
    minute: describeField(minute),
    hour: describeField(hour),
    day: describeField(get('day')!),
    month: describeField(get('month')!),
    weekday: describeField(get('weekday')!),
    ...(get('year') ? { year: describeField(get('year')!) } : {}),
  };
}

/* Next occurrences. */

const daysInMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

function dayMatches(parsed: ParsedCron, y: number, m: number, d: number, weekday: number): boolean {
  const day = parsed.fields.find((f) => f.name === 'day')!;
  const wd = parsed.fields.find((f) => f.name === 'weekday')!;
  const last = daysInMonth(y, m);
  const dayOk = (): boolean => {
    if (day.last && day.nearestWeekday === -1) {
      // The last weekday of the month.
      let t = last;
      while ([0, 6].includes(new Date(Date.UTC(y, m - 1, t)).getUTCDay())) t--;
      return d === t;
    }
    if (day.last) return d === last - day.last.offset;
    if (day.nearestWeekday !== undefined) {
      let t = Math.min(day.nearestWeekday, last);
      const w = new Date(Date.UTC(y, m - 1, t)).getUTCDay();
      if (w === 6) t = t === 1 ? 3 : t - 1;
      else if (w === 0) t = t === last ? t - 2 : t + 1;
      return d === t;
    }
    return day.any || valuesOf(day).includes(d);
  };
  const weekdayOk = (): boolean => {
    if (wd.lastWeekday !== undefined) return weekday === wd.lastWeekday && d + 7 > last;
    if (wd.nth) return weekday === wd.nth.weekday && Math.ceil(d / 7) === wd.nth.n;
    return wd.any || valuesOf(wd).includes(weekday);
  };
  const dayRestricted = !day.any;
  const weekdayRestricted = !wd.any;
  // Both restricted: either matches (cron's rule); one restricted: that one.
  if (dayRestricted && weekdayRestricted && parsed.dialect !== 'quartz')
    return dayOk() || weekdayOk();
  return dayOk() && weekdayOk();
}

/**
 * The next `count` times after `from`, in UTC or in the local time (`utc` false); `[]` when
 * none comes within five years (`30 2 31 2 *`).
 */
export function nextOccurrences(parsed: ParsedCron, from: Date, count = 5, utc = true): Date[] {
  if (parsed.errors.length || !parsed.fields.length) return [];
  const get = (name: CronFieldName) => parsed.fields.find((f) => f.name === name);
  const seconds = get('second') ? valuesOf(get('second')!) : [0];
  const minutes = valuesOf(get('minute')!);
  const hours = valuesOf(get('hour')!);
  const months = valuesOf(get('month')!);
  const yearField = get('year');
  const years = yearField && !yearField.any ? new Set(valuesOf(yearField)) : null;
  const out: Date[] = [];
  const make = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) =>
    utc ? new Date(Date.UTC(y, mo - 1, d, h, mi, s)) : new Date(y, mo - 1, d, h, mi, s);
  const start = utc
    ? { y: from.getUTCFullYear(), m: from.getUTCMonth() + 1, d: from.getUTCDate() }
    : { y: from.getFullYear(), m: from.getMonth() + 1, d: from.getDate() };
  const day = make(start.y, start.m, start.d);
  for (let k = 0; k < 366 * 5 && out.length < count; k++) {
    const date = new Date(day.getTime());
    if (utc) date.setUTCDate(date.getUTCDate() + k);
    else date.setDate(date.getDate() + k);
    const y = utc ? date.getUTCFullYear() : date.getFullYear();
    const m = (utc ? date.getUTCMonth() : date.getMonth()) + 1;
    const d = utc ? date.getUTCDate() : date.getDate();
    const w = utc ? date.getUTCDay() : date.getDay();
    if (years && !years.has(y)) continue;
    if (!months.includes(m) || !dayMatches(parsed, y, m, d, w)) continue;
    for (const h of hours)
      for (const mi of minutes)
        for (const s of seconds) {
          const at = make(y, m, d, h, mi, s);
          if (at.getTime() > from.getTime() && out.length < count) out.push(at);
        }
  }
  return out;
}

/** The field at an offset of the expression (for the hover's highlight). */
export const cronFieldAt = (parsed: ParsedCron, offset: number) =>
  parsed.fields.find((f) => offset >= f.start && offset <= f.end) ?? null;

/** A text that reads as a cron expression (5 to 7 fields of cron characters). */
export function looksLikeCron(text: string): boolean {
  const fields = text.trim().split(/\s+/);
  return (
    fields.length >= 5 &&
    fields.length <= 7 &&
    fields.every((f) => /^[\d*?/,\-LW#A-Za-z]+$/.test(f)) &&
    fields.filter((f) => /[\d*]/.test(f)).length >= 4
  );
}
