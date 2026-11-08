// JWT tool: header and payload of a token, its dates (issued, not before, expires) with what
// they mean now. The signature is shown, never verified (no key), and nothing leaves Baku.
import { ShieldAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import { decodeJwt } from '../../lib/devtools/encode';
import { relativeTime } from '../../lib/notifications';
import { Status, TextPane, ValueRow } from './parts';
import { useToolInput } from './toolInput';

export function JwtTool() {
  const t = useT();
  const locale = useLocale();
  const [token, setToken] = useState('');
  // React tip: the time is read once (a render must not depend on the clock).
  const [now] = useState(Date.now);
  useToolInput('jwt', (given) => setToken(given.text ?? ''));
  const decoded = useMemo(() => {
    if (!token.trim()) return null;
    try {
      return decodeJwt(token, now);
    } catch {
      return 'invalid' as const;
    }
  }, [token, now]);
  const pretty = (value: unknown) => (value === null ? '' : JSON.stringify(value, null, 2));

  return (
    <div className="dt-tool">
      <p className="dt-note faint">
        <ShieldAlert size={14} aria-hidden /> {t('devtools.jwt.local')}
      </p>
      <div className="dt-short">
        <TextPane
          label={t('devtools.jwt.token')}
          value={token}
          onChange={setToken}
          wrap
          invalid={decoded === 'invalid'}
          placeholder="eyJhbGciOi…"
        />
      </div>
      {decoded === 'invalid' ? (
        <Status ok={false}>{t('devtools.jwt.invalid')}</Status>
      ) : decoded ? (
        <>
          <Status ok={!decoded.expired && !decoded.notYetValid}>
            {decoded.expired
              ? t('devtools.jwt.expired')
              : decoded.notYetValid
                ? t('devtools.jwt.notYet')
                : t('devtools.jwt.valid')}{' '}
            · {t('devtools.jwt.unverified')}
          </Status>
          {decoded.times.length > 0 && (
            <div className="dt-values">
              {decoded.times.map((time) => (
                <ValueRow
                  key={time.claim}
                  label={t(`devtools.jwt.claims.${time.claim}`)}
                  value={`${time.date.toLocaleString(locale)} · ${relativeTime(time.date.getTime(), now, locale)}`}
                  hint={time.date.toISOString()}
                />
              ))}
            </div>
          )}
          <div className="dt-split">
            <TextPane label={t('devtools.jwt.header')} value={pretty(decoded.header)} readOnly />
            <TextPane
              label={t('devtools.jwt.payload')}
              value={
                decoded.payload === null ? t('devtools.jwt.encrypted') : pretty(decoded.payload)
              }
              readOnly
            />
          </div>
        </>
      ) : (
        <Status ok={null}>{t('devtools.jwt.empty')}</Status>
      )}
    </div>
  );
}
