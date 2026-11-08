// Timestamp tool: a moment typed in any form (Unix seconds or milliseconds, .NET ticks, ISO 8601,
// the `/Date(…)/` of old ASP.NET JSON) shown in every other, in UTC and local time.
import { Clock } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import { parseTimestamp, timestampForms } from '../../lib/devtools/encode';
import { relativeTime } from '../../lib/notifications';
import { Status, ValueRow } from './parts';
import { useToolInput } from './toolInput';

export function TimeTool() {
  const t = useT();
  const locale = useLocale();
  const [input, setInput] = useState(() => String(Math.floor(Date.now() / 1000)));
  useToolInput('time', (given) => setInput(given.text?.trim() ?? ''));
  const parsed = useMemo(() => (input.trim() ? parseTimestamp(input) : null), [input]);
  const forms = parsed && !Number.isNaN(parsed.date.getTime()) ? timestampForms(parsed.date) : null;
  // React tip: the time is read once (a render must not depend on the clock).
  const [now] = useState(Date.now);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <div className="dt-tool">
      <div className="dt-row">
        <label className="field-label" htmlFor="dt-time">
          {t('devtools.time.moment')}
        </label>
        <input
          id="dt-time"
          className="input mono dt-grow-input"
          value={input}
          spellCheck={false}
          aria-invalid={!!input.trim() && !forms}
          placeholder="1704164645 · 638397614450000000 · 2024-01-02T03:04:05Z · /Date(1704164645000)/"
          onChange={(e) => setInput(e.target.value)}
        />
        <button
          type="button"
          className="btn small"
          onClick={() => setInput(new Date().toISOString())}
        >
          <Clock size={13} aria-hidden />
          {t('devtools.time.now')}
        </button>
      </div>
      {!input.trim() ? (
        <Status ok={null}>{t('devtools.time.empty')}</Status>
      ) : !forms || !parsed ? (
        <Status ok={false}>{t('devtools.time.invalid')}</Status>
      ) : (
        <>
          <Status ok>
            {t('devtools.time.read', { kind: t(`devtools.time.kinds.${parsed.kind}`) })} ·{' '}
            {relativeTime(parsed.date.getTime(), now, locale)}
          </Status>
          <div className="dt-values">
            <ValueRow
              label={t('devtools.time.local', { zone })}
              value={parsed.date.toLocaleString(locale, { dateStyle: 'full', timeStyle: 'long' })}
            />
            <ValueRow label={t('devtools.time.kinds.iso')} value={forms.iso} />
            <ValueRow label="RFC 1123" value={forms.rfc1123} />
            <ValueRow label={t('devtools.time.kinds.unix-seconds')} value={forms['unix-seconds']} />
            <ValueRow label={t('devtools.time.kinds.unix-ms')} value={forms['unix-ms']} />
            <ValueRow
              label={t('devtools.time.kinds.ticks')}
              value={forms.ticks}
              hint="DateTime.Ticks"
            />
            <ValueRow
              label={t('devtools.time.kinds.filetime')}
              value={forms.filetime}
              hint="DateTime.ToFileTimeUtc()"
            />
            <ValueRow label={t('devtools.time.kinds.aspnet-json')} value={forms['aspnet-json']} />
          </div>
        </>
      )}
    </div>
  );
}
