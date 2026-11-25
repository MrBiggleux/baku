// Cron expressions where they are written: Azure Functions `[TimerTrigger("0 */5 * * * *")]`,
// Hangfire `RecurringJob.AddOrUpdate(…, "30 2 * * 1-6")`, Quartz `WithCronSchedule(…)`,
// Cronos / NCrontab `Parse(…)`, NestJS `@Cron(…)`, node-cron, GitHub Actions and Kubernetes
// `cron:` / `schedule:` in YAML, and JSON keys named like a schedule. The hover says in words
// when it runs and lists the next runs (in UTC where the scheduler works in UTC); faults are
// underlined in the field they are in.
import { t } from '../i18n';
import {
  cronFieldAt,
  describeCron,
  describeField,
  looksLikeCron,
  nextOccurrences,
  parseCron,
  type CronDescription,
  type CronDialect,
  type CronFieldName,
  type FieldDescription,
  type ParsedCron,
} from '../lib/assist/cron';
import { enclosingCall } from '../lib/regex/locate';
import {
  calendarNames,
  code,
  codeStrings,
  dateTimeText,
  followMarkers,
  indexIn,
  md,
  offsetIn,
  perVersion,
  plainString,
  rangeOf,
  relativeText,
  stringAt,
  type CodeString,
} from './assistShared';
import { monaco } from './monaco';

const OWNER = 'baku-cron';
const LANGUAGES = [
  'csharp',
  'csharp-scratch',
  'typescript',
  'angular-ts',
  'javascript',
  'json',
  'jsonc',
  'yaml',
];

interface FoundCron extends CodeString {
  parsed: ParsedCron;
  /** Where it runs: `github`, `azure`, `hangfire`, `quartz`, `generic`. */
  scheduler: 'github' | 'azure' | 'hangfire' | 'quartz' | 'generic';
}

/** The scheduler a call names, and the dialect it reads. */
function schedulerOf(
  name: string,
): { scheduler: FoundCron['scheduler']; dialect?: CronDialect } | null {
  if (/(^|\.)TimerTrigger(Attribute)?$/.test(name))
    return { scheduler: 'azure', dialect: 'seconds' };
  if (
    /(^|\.)(WithCronSchedule|CronSchedule|CronExpression|CronScheduleNonvalidatedExpression)$/.test(
      name,
    )
  )
    return { scheduler: 'quartz', dialect: 'quartz' };
  if (/(^|\.)(AddOrUpdate|AddOrUpdateAsync)$/.test(name) || /RecurringJob/.test(name))
    return { scheduler: 'hangfire' };
  if (/(^|\.)(Cron|CronJob|schedule|scheduleJob|Parse|TryParse)$/.test(name) || /cron/i.test(name))
    return { scheduler: 'generic' };
  return null;
}

const cronsOf = perVersion((model): FoundCron[] => {
  const text = model.getValue();
  const language = model.getLanguageId();
  const out: FoundCron[] = [];
  const add = (s: CodeString, scheduler: FoundCron['scheduler'], dialect?: CronDialect) =>
    out.push({ ...s, scheduler, parsed: parseCron(s.decoded.text, dialect) });
  if (language === 'yaml') {
    for (const m of text.matchAll(
      /^[ \t]*-?[ \t]*(cron|schedule)[ \t]*:[ \t]*(['"])([^'"\n]+)\2/gm,
    )) {
      const content = m[3];
      if (!looksLikeCron(content)) continue;
      const start = m.index! + m[0].length - content.length - 1;
      add(plainString(start, content), m[1] === 'cron' ? 'github' : 'generic', 'unix');
    }
    return out;
  }
  for (const s of codeStrings(text, language)) {
    if (s.interpolated || !looksLikeCron(s.decoded.text)) continue;
    if (language === 'json' || language === 'jsonc') {
      const key = /"([^"]+)"\s*:\s*$/.exec(text.slice(Math.max(0, s.start - 80), s.start))?.[1];
      if (key && /cron|schedule/i.test(key)) add(s, 'generic');
      continue;
    }
    const call = enclosingCall(text, s.start);
    const found = call && schedulerOf(call.name);
    if (found) add(s, found.scheduler, found.dialect);
    // `// lang=cron` or a constant named like a schedule.
    else if (/(cron|schedule)\w*\s*=\s*$/i.test(text.slice(Math.max(0, s.start - 60), s.start)))
      add(s, 'generic');
  }
  return out;
});

followMarkers(OWNER, LANGUAGES, (model) =>
  cronsOf(model).flatMap((c) =>
    c.parsed.errors.map((e) => ({
      severity: monaco.MarkerSeverity.Warning,
      message: t(`assist.cron.errors.${e.code}`, {
        detail: e.detail ?? '',
        field: e.field ? t(`assist.cron.fields.${e.field}`) : '',
      }),
      source: t('assist.cron.source'),
      code: e.code,
      ...rangeOf(model, offsetIn(c, e.start), offsetIn(c, e.end)),
    })),
  ),
);

/* Words. */

type Tr = (key: string, params?: Record<string, string | number>) => string;
const tr = t as unknown as Tr;

const list = (values: string[]) =>
  values.length <= 1
    ? (values[0] ?? '')
    : `${values.slice(0, -1).join(', ')} ${tr('assist.cron.and')} ${values[values.length - 1]}`;

/** A field's value as written in a phrase (a month or day name, an hour `08 h`). */
function valueText(name: CronFieldName, v: number): string {
  const { months, weekdays } = calendarNames();
  if (name === 'month') return months[v - 1] ?? String(v);
  if (name === 'weekday') return weekdays[v % 7] ?? String(v);
  return String(v);
}

function fieldPhrase(name: CronFieldName, d: FieldDescription): string | null {
  const v = (n: number) => valueText(name, n);
  switch (d.kind) {
    case 'every':
      return name === 'second' || name === 'minute' || name === 'hour'
        ? tr(`assist.cron.every.${name}`)
        : null;
    case 'step':
      return d.whole
        ? tr(`assist.cron.step.${name}`, { n: d.step })
        : tr(`assist.cron.stepBetween.${name}`, { n: d.step, from: v(d.from), to: v(d.to) });
    case 'range':
      return tr(`assist.cron.range.${name}`, { from: v(d.from), to: v(d.to) });
    case 'values':
      return tr(`assist.cron.values.${name}`, { list: list(d.values.map(v)) });
    case 'last':
      return d.offset ? tr('assist.cron.lastDayMinus', { n: d.offset }) : tr('assist.cron.lastDay');
    case 'nearestWeekday':
      return d.day < 0
        ? tr('assist.cron.lastWorkingDay')
        : tr('assist.cron.nearestWeekday', { day: d.day });
    case 'lastWeekday':
      return tr('assist.cron.lastWeekdayOfMonth', { day: valueText('weekday', d.weekday) });
    case 'nth':
      return tr('assist.cron.nthWeekday', {
        nth: tr(`assist.cron.ordinal.${d.n}`),
        day: valueText('weekday', d.weekday),
      });
  }
}

/** The whole expression in one sentence. */
export function cronSentence(d: CronDescription): string {
  const parts: string[] = [];
  if (d.times) parts.push(tr('assist.cron.at', { times: list(d.times) }));
  else {
    if (d.second && !(d.second.kind === 'values' && d.second.values.join() === '0')) {
      const p = fieldPhrase('second', d.second);
      if (p) parts.push(p);
    }
    const minute = fieldPhrase('minute', d.minute);
    if (minute) parts.push(minute);
    // "every hour" says nothing after "every minute" or "every 5 minutes".
    if (!(d.hour.kind === 'every' && d.minute.kind !== 'values')) {
      const hour = fieldPhrase('hour', d.hour);
      if (hour) parts.push(hour);
    }
  }
  for (const name of ['day', 'weekday', 'month', 'year'] as const) {
    const field = d[name];
    if (!field) continue;
    const p = fieldPhrase(name, field);
    if (p) parts.push(p);
  }
  const sentence = parts.join(', ');
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/* Hover. */

function hoverFor(model: monaco.editor.ITextModel, offset: number): monaco.languages.Hover | null {
  const c = stringAt(cronsOf(model), offset);
  if (!c) return null;
  const range = rangeOf(model, c.contentStart, c.contentEnd);
  const parts = [
    `**${md(t('assist.cron.title'))}** · ${md(t(`assist.cron.schedulers.${c.scheduler}`))} · ${md(t(`assist.cron.dialects.${c.parsed.dialect}`))}`,
  ];
  const description = describeCron(c.parsed);
  if (!description) {
    parts.push(
      c.parsed.errors
        .map(
          (e) =>
            `- ⚠ ${md(
              t(`assist.cron.errors.${e.code}`, {
                detail: e.detail ?? '',
                field: e.field ? t(`assist.cron.fields.${e.field}`) : '',
              }),
            )}`,
        )
        .join('\n'),
    );
    return { range, contents: [{ value: parts.join('\n\n') }] };
  }
  parts.push(`**${md(cronSentence(description))}**`);
  const here = cronFieldAt(c.parsed, indexIn(c, offset));
  parts.push(
    c.parsed.fields
      .map((f) => {
        const phrase = fieldPhrase(f.name, describeField(f)) ?? t('assist.cron.any');
        const label = md(t(`assist.cron.fields.${f.name}`));
        const line = `${code(f.text)} ${label} — ${md(phrase)}`;
        return `- ${f === here ? `**${line}**` : line}`;
      })
      .join('\n'),
  );
  // GitHub Actions, Azure Functions (unless WEBSITE_TIME_ZONE) and Hangfire work in UTC.
  const utc = c.parsed.dialect !== 'quartz';
  const next = nextOccurrences(c.parsed, new Date(), 5, utc);
  if (next.length) {
    const lines = next.map(
      (d, k) => `- ${md(dateTimeText(d, utc))}${k === 0 ? ` · *${md(relativeText(d))}*` : ''}`,
    );
    parts.push(
      `${md(t(utc ? 'assist.cron.nextUtc' : 'assist.cron.nextLocal'))}\n${lines.join('\n')}`,
    );
  } else parts.push(`⚠ ${md(t('assist.cron.never'))}`);
  return { range, contents: [{ value: parts.join('\n\n') }] };
}

for (const language of LANGUAGES)
  monaco.languages.registerHoverProvider(language, {
    provideHover: (model, position) => hoverFor(model, model.getOffsetAt(position)),
  });
