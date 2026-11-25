// Regular expression tester: the matches highlighted in the text, their groups, the replacement,
// the C# code, the pattern explained element by element and its faults in the chosen engine's
// syntax (.NET or JavaScript), and the .NET constructs JavaScript's engine reads differently.
// Opened from the editor, it writes the pattern back in the code, escaped as the literal needs.
// The matching runs in a worker stopped after a time limit (a catastrophic pattern never
// freezes Baku).
import { AlertTriangle, FileCode2, Undo2 } from 'lucide-react';
import { Fragment, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { t, useT } from '../../i18n';
import { editorPort } from '../../lib/ai/editorPort';
import { csharpRegex, dotnetDifferences, type RegexRun } from '../../lib/devtools/regex';
import { runRegexInWorker } from '../../lib/devtools/regexClient';
import { describeError, describeLine } from '../../lib/regex/describe';
import { explainRegex } from '../../lib/regex/explain';
import { encodeLiteral } from '../../lib/regex/literal';
import { jsOptions, parseRegex, type Flavour } from '../../lib/regex/parse';
import type { RegexTarget } from '../../store/devTools';
import { notify } from '../../store/toasts';
import { Segmented } from '../ui';
import { CopyButton, Status, TextPane, ValueRow } from './parts';
import { useToolInput } from './toolInput';

/** Offset of a 0-based line and character in a text. */
function offsetOf(text: string, line: number, character: number): number {
  let offset = 0;
  for (let l = 0; l < line; l++) {
    const next = text.indexOf('\n', offset);
    if (next < 0) return -1;
    offset = next + 1;
  }
  return offset + character;
}

/** Writes the pattern back in the literal it came from; the new target, or `null`. */
async function writeBack(target: RegexTarget, pattern: string): Promise<RegexTarget | null> {
  const port = await editorPort();
  const current = port?.documentText(target.tabId, target.path);
  const name = target.path.split('/').pop() ?? target.path;
  if (!port || current === undefined) {
    notify.error(t('regex.tester.applyFailed', { name }));
    return null;
  }
  const start = offsetOf(current, target.start.line, target.start.character);
  const end = offsetOf(current, target.end.line, target.end.character);
  if (start < 0 || current.slice(start, end) !== target.original) {
    notify.error(t('regex.tester.changed'));
    return null;
  }
  const newText = encodeLiteral(pattern, target.encoding);
  const failed = await port.applyEdits(target.tabId, target.root, [
    { path: target.path, edits: [{ range: { start: target.start, end: target.end }, newText }] },
  ]);
  if (failed.length) {
    notify.error(t('regex.tester.applyFailed', { name }));
    return null;
  }
  notify.flash(t('regex.tester.applied', { name }));
  return {
    ...target,
    original: newText,
    end: { line: target.start.line, character: target.start.character + newText.length },
  };
}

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
  const [flavour, setFlavour] = useState<Flavour>('dotnet');
  const [text, setText] = useState(SAMPLE_TEXT);
  const [replacement, setReplacement] = useState('');
  const [run, setRun] = useState<RegexRun | null>(null);
  const [error, setError] = useState<{ code: string; detail?: string } | null>(null);
  const [view, setView] = useState<'matches' | 'explain'>('matches');
  // The literal of the code the pattern came from, and the pattern as it was there.
  const [target, setTarget] = useState<RegexTarget | null>(null);
  const [origin, setOrigin] = useState('');
  useToolInput('regex', (given) => {
    if (given.regex) {
      setPattern(given.regex.pattern);
      setFlags(given.regex.flags);
      setFlavour(given.regex.flavour);
      setTarget(given.regex.target ?? null);
      setOrigin(given.regex.pattern);
      setView('explain');
    } else setText(given.text ?? '');
  });

  // Baku's own reading of the pattern, in the chosen engine's syntax.
  const parsed = useMemo(
    () => parseRegex(pattern, flavour, jsOptions(flags)),
    [pattern, flavour, flags],
  );
  const explanation = useMemo(() => explainRegex(parsed, jsOptions(flags)), [parsed, flags]);
  const fault = parsed.errors.find((e) => e.severity === 'error');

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

  const differences = useMemo(
    () => (flavour === 'dotnet' ? dotnetDifferences(pattern) : []),
    [pattern, flavour],
  );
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

  const apply = async () => {
    if (!target) return;
    const next = await writeBack(target, pattern);
    if (next) {
      setTarget(next);
      setOrigin(pattern);
    }
  };

  return (
    <div className="dt-tool">
      {target && (
        <div className="dt-row dt-target">
          <FileCode2 size={14} aria-hidden />
          <span className="faint">
            {t('regex.tester.from', {
              name: target.path.split('/').pop() ?? target.path,
              line: target.start.line + 1,
            })}
          </span>
          <span className="grow" />
          {pattern !== origin && (
            <button type="button" className="btn ghost small" onClick={() => setPattern(origin)}>
              <Undo2 size={13} aria-hidden />
              {t('common.reset')}
            </button>
          )}
          <button
            type="button"
            className="btn primary small"
            disabled={pattern === origin || !!fault}
            onClick={() => void apply()}
          >
            {t('regex.tester.apply')}
          </button>
        </div>
      )}
      <div className="dt-row">
        <Segmented<Flavour>
          aria-label={t('regex.tester.flavour')}
          value={flavour}
          onChange={setFlavour}
          options={[
            {
              value: 'dotnet',
              label: t('regex.editor.flavours.dotnet'),
              title: t('regex.tester.jsEngine'),
            },
            { value: 'js', label: t('regex.editor.flavours.js') },
          ]}
        />
        <span className="dt-regex-slash mono" aria-hidden>
          /
        </span>
        <input
          className="input mono dt-grow-input"
          value={pattern}
          spellCheck={false}
          aria-label={t('devtools.regex.pattern')}
          aria-invalid={!!error || !!fault}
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
            <Segmented<'matches' | 'explain'>
              aria-label={t('regex.tester.view')}
              value={view}
              onChange={setView}
              options={[
                { value: 'matches', label: t('regex.tester.matchesView') },
                { value: 'explain', label: t('regex.tester.explainView') },
              ]}
            />
          </div>
          {view === 'matches' ? (
            <pre className="dt-highlight mono" aria-label={t('devtools.regex.matches')}>
              {highlighted}
            </pre>
          ) : (
            <ul className="rx-explain" aria-label={t('regex.tester.explainView')}>
              {explanation.map((line, k) => (
                <li key={k} style={{ paddingLeft: `${line.depth * 18 + 8}px` }}>
                  <code>{line.source || '∅'}</code>
                  <span>{describeLine(line, t)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {fault ? (
        <Status ok={false}>
          {t('devtools.at', { line: 1, column: fault.start + 1 })} {describeError(fault, t)}
        </Status>
      ) : error ? (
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
