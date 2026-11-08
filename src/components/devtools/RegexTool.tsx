// Regular expression tester: the matches highlighted in the text, their groups, the replacement,
// the C# code, and the .NET constructs JavaScript's engine reads differently. The matching runs
// in a worker stopped after a time limit (a catastrophic pattern never freezes Baku).
import { AlertTriangle } from 'lucide-react';
import { Fragment, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { csharpRegex, dotnetDifferences, type RegexRun } from '../../lib/devtools/regex';
import { runRegexInWorker } from '../../lib/devtools/regexClient';
import { CopyButton, Status, TextPane, ValueRow } from './parts';
import { useToolInput } from './toolInput';

const FLAGS = [
  ['i', 'ignoreCase'],
  ['m', 'multiline'],
  ['s', 'dotAll'],
  ['u', 'unicode'],
] as const;

const SAMPLE_TEXT = `2024-01-02 03:04:05 INFO  Order 1001 paid by ada@example.com
2024-01-02 03:04:09 WARN  Order 1002 retry 2/3 for bob@example.org
2024-01-02 03:05:11 ERROR Order 1003 failed: timeout`;

export function RegexTool() {
  const t = useT();
  const [pattern, setPattern] = useState('(?<level>INFO|WARN|ERROR)\\s+Order (?<id>\\d+)');
  const [flags, setFlags] = useState('');
  const [text, setText] = useState(SAMPLE_TEXT);
  const [replacement, setReplacement] = useState('');
  const [run, setRun] = useState<RegexRun | null>(null);
  const [error, setError] = useState<{ code: string; detail?: string } | null>(null);
  useToolInput('regex', (given) => setText(given.text ?? ''));

  // React tip: the object is memoised, else a new one at each render would restart the effect
  // (and its state update would render again: a loop).
  const request = useMemo(
    () => ({ pattern, flags, text, replacement }),
    [pattern, flags, text, replacement],
  );
  const input = useDeferredValue(request);
  useEffect(() => {
    if (!input.pattern) return;
    let live = true;
    runRegexInWorker(input.pattern, input.flags, input.text, input.replacement || undefined).then(
      (result) => {
        if (!live) return;
        setRun(result);
        setError(null);
      },
      (e: { code: string; detail?: string }) => {
        if (!live || e?.code === 'aborted') return;
        setRun(null);
        setError(e);
      },
    );
    return () => {
      live = false;
    };
  }, [input]);

  const differences = useMemo(() => dotnetDifferences(pattern), [pattern]);
  const shown = pattern ? run : null;

  // The text with the matches marked (the first 1000).
  const highlighted = useMemo(() => {
    if (!shown) return [text];
    const out: React.ReactNode[] = [];
    let at = 0;
    shown.matches.forEach((m, index) => {
      if (m.index < at) return;
      out.push(text.slice(at, m.index));
      out.push(
        <mark key={index} className={index % 2 ? 'odd' : ''}>
          {m.value || '​'}
        </mark>,
      );
      at = m.index + m.value.length;
    });
    out.push(text.slice(at));
    return out;
  }, [shown, text]);

  const code = csharpRegex(pattern, flags);

  return (
    <div className="dt-tool">
      <div className="dt-row">
        <span className="dt-regex-slash mono" aria-hidden>
          /
        </span>
        <input
          className="input mono dt-grow-input"
          value={pattern}
          spellCheck={false}
          aria-label={t('devtools.regex.pattern')}
          aria-invalid={!!error}
          onChange={(e) => setPattern(e.target.value)}
        />
        <span className="dt-regex-slash mono" aria-hidden>
          /{flags}
        </span>
        {FLAGS.map(([flag, name]) => (
          <button
            key={flag}
            type="button"
            className={`btn small dt-flag${flags.includes(flag) ? ' on' : ''}`}
            aria-pressed={flags.includes(flag)}
            data-tip={t(`devtools.regex.flags.${name}`)}
            onClick={() => setFlags(flags.includes(flag) ? flags.replace(flag, '') : flags + flag)}
          >
            {flag}
          </button>
        ))}
      </div>
      {differences.length > 0 && (
        <div className="dt-warning" role="note">
          <AlertTriangle size={14} aria-hidden />
          <span>
            {t('devtools.regex.dotnet')}{' '}
            {differences.map((d, i) => (
              <Fragment key={d}>
                {i > 0 && ' · '}
                {t(`devtools.regex.differences.${d}`)}
              </Fragment>
            ))}
          </span>
        </div>
      )}
      <div className="dt-split">
        <TextPane label={t('devtools.regex.text')} value={text} onChange={setText} />
        <div className="dt-pane">
          <div className="dt-pane-head">
            <span className="field-label">{t('devtools.regex.matches')}</span>
          </div>
          <pre className="dt-highlight mono" aria-label={t('devtools.regex.matches')}>
            {highlighted}
          </pre>
        </div>
      </div>
      {error ? (
        <Status ok={false}>
          {error.code === 'regex-timeout'
            ? t('devtools.regex.timeout')
            : t('devtools.regex.invalid', { detail: error.detail ?? '' })}
        </Status>
      ) : (
        <Status ok={shown ? shown.matches.length > 0 : null}>
          {shown
            ? t('devtools.regex.count', { count: shown.matches.length }) +
              (shown.truncated ? ` ${t('devtools.regex.truncated')}` : '')
            : t('devtools.regex.empty')}
        </Status>
      )}
      {shown && shown.matches.length > 0 && (
        <div className="dt-groups">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{t('devtools.regex.position')}</th>
                <th>{t('devtools.regex.match')}</th>
                {shown.matches[0].groups.map((g) => (
                  <th key={g.name}>{/^\d+$/.test(g.name) ? `$${g.name}` : `\${${g.name}}`}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.matches.slice(0, 200).map((m, index) => (
                <tr key={index}>
                  <td>{index + 1}</td>
                  <td>{m.index}</td>
                  <td className="mono">{m.value}</td>
                  {m.groups.map((g) => (
                    <td key={g.name} className={`mono${g.value === null ? ' faint' : ''}`}>
                      {g.value ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="dt-row">
        <label className="field-label" htmlFor="dt-replace">
          {t('devtools.regex.replacement')}
        </label>
        <input
          id="dt-replace"
          className="input mono dt-grow-input"
          value={replacement}
          spellCheck={false}
          placeholder="${id}: ${level}"
          onChange={(e) => setReplacement(e.target.value)}
        />
      </div>
      {replacement && shown?.replaced !== undefined && (
        <div className="dt-short">
          <TextPane
            label={t('devtools.regex.replaced')}
            value={shown.replaced}
            readOnly
            actions={<CopyButton text={shown.replaced} />}
          />
        </div>
      )}
      <div className="dt-values">
        <ValueRow label="C#" value={code} />
      </div>
    </div>
  );
}
