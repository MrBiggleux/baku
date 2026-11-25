// GUID tool: new GUIDs (random v4 or time-ordered v7) in .NET's and Visual Studio's formats,
// several at once, and what a pasted GUID is (version, creation time of a v7).
import { RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import {
  describeGuid,
  formatGuid,
  GUID_FORMATS,
  newGuid,
  type GuidFormat,
  type GuidVersion,
} from '../../lib/devtools/guid';
import { Select } from '../Select';
import { Segmented, Switch } from '../ui';
import { CopyButton, TextPane, ValueRow } from './parts';
import { useToolInput } from './toolInput';

const make = (count: number, version: GuidVersion) =>
  Array.from({ length: count }, () => newGuid(version));

export function GuidTool() {
  const t = useT();
  const locale = useLocale();
  const [version, setVersion] = useState<GuidVersion>(4);
  const [count, setCount] = useState(1);
  const [format, setFormat] = useState<GuidFormat>('D');
  const [upper, setUpper] = useState(false);
  const [guids, setGuids] = useState(() => make(1, 4));
  const [inspected, setInspected] = useState('');
  useToolInput('guid', (given) => setInspected(given.text ?? ''));

  const regenerate = (n = count, v = version) => setGuids(make(n, v));
  const text = useMemo(
    () =>
      guids
        .map((g) => formatGuid(g, format, upper))
        .join(format === 'define' || format === 'struct' ? '\n\n' : '\n'),
    [guids, format, upper],
  );
  const described = inspected.trim() ? describeGuid(inspected) : null;

  return (
    <div className="dt-tool">
      <div className="dt-controls">
        <Segmented<'4' | '7'>
          aria-label={t('devtools.guid.version')}
          value={String(version) as '4' | '7'}
          onChange={(v) => {
            setVersion(Number(v) as GuidVersion);
            regenerate(count, Number(v) as GuidVersion);
          }}
          options={[
            { value: '4', label: t('devtools.guid.v4'), title: t('devtools.guid.v4Tip') },
            { value: '7', label: t('devtools.guid.v7'), title: t('devtools.guid.v7Tip') },
          ]}
        />
        <Select<GuidFormat>
          aria-label={t('devtools.guid.format')}
          value={format}
          onChange={setFormat}
          options={GUID_FORMATS.map((f) => ({
            value: f,
            label: t(`devtools.guid.formats.${f}`),
            hint: formatGuid('0f8fad5b-d9cb-469f-a165-70867728950e', f).split('\n').pop(),
          }))}
        />
        <label className="dt-check">
          {t('devtools.guid.count')}
          <input
            className="input dt-number"
            type="number"
            min={1}
            max={500}
            value={count}
            onChange={(e) => {
              const n = Math.max(1, Math.min(500, Number(e.target.value) || 1));
              setCount(n);
              regenerate(n);
            }}
          />
        </label>
        <label className="dt-check">
          <Switch on={upper} onChange={setUpper} />
          {t('devtools.uppercase')}
        </label>
        <button type="button" className="btn primary small" onClick={() => regenerate()}>
          <RefreshCw size={13} aria-hidden />
          {t('devtools.guid.generate')}
        </button>
      </div>
      <div className="dt-short">
        <TextPane
          label={t('devtools.guid.generated')}
          value={text}
          readOnly
          actions={<CopyButton text={text} />}
        />
      </div>
      <div className="dt-row">
        <label className="field-label" htmlFor="dt-guid-inspect">
          {t('devtools.guid.inspect')}
        </label>
        <input
          id="dt-guid-inspect"
          className="input mono dt-grow-input"
          value={inspected}
          spellCheck={false}
          placeholder="{0F8FAD5B-D9CB-469F-A165-70867728950E}"
          onChange={(e) => setInspected(e.target.value)}
        />
      </div>
      {inspected.trim() &&
        (described ? (
          <div className="dt-values">
            <ValueRow label="D" value={described.guid} />
            <ValueRow
              label={t('devtools.guid.versionLabel')}
              value={`${described.version} (${t(`devtools.guid.variants.${described.variant}`)})`}
            />
            {described.time && (
              <ValueRow
                label={t('devtools.guid.created')}
                value={`${described.time.toISOString()} · ${described.time.toLocaleString(locale)}`}
              />
            )}
          </div>
        ) : (
          <p className="new-file-error" role="alert">
            {t('devtools.guid.invalid')}
          </p>
        ))}
    </div>
  );
}
