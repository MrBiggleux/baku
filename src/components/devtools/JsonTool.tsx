// JSON tool: validation as you type (line and column of the fault, duplicate keys), formatted,
// minified or sorted output, and C# classes written from the sample.
import { useDeferredValue, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { jsonStats, jsonToCSharp, parseJson, printJson, sortKeys } from '../../lib/devtools/json';
import { Select } from '../Select';
import { Segmented, Switch } from '../ui';
import { CopyButton, Status, TextPane } from './parts';
import { revealOffset, useArea, useToolInput } from './toolInput';

type Output = 'format' | 'minify' | 'csharp';
type Indent = '2' | '4' | 'tab';

export const SAMPLE_JSON = `{
  "id": 1001,
  "customer": { "name": "Ada Lovelace", "email": "ada@example.com" },
  "lines": [
    { "sku": "BK-042", "quantity": 2, "price": 12.5 },
    { "sku": "PN-007", "quantity": 1, "price": 3.9 }
  ],
  "paid": true
}`;

export function JsonTool() {
  const t = useT();
  const [input, setInput] = useState('');
  const [output, setOutput] = useState<Output>('format');
  const [indent, setIndent] = useState<Indent>('2');
  const [sorted, setSorted] = useState(false);
  const [jsonc, setJsonc] = useState(false);
  const [rootName, setRootName] = useState('Root');
  const [records, setRecords] = useState(true);
  const [attributes, setAttributes] = useState(false);
  const area = useArea();
  useToolInput('json', (given) => setInput(given.text ?? ''));

  // React tip: useDeferredValue lets typing stay fluid on a large document: the parse below
  // follows a step behind, interrupted when a newer text comes.
  const text = useDeferredValue(input);
  const parsed = useMemo(() => (text.trim() ? parseJson(text, { jsonc }) : null), [text, jsonc]);
  const result = useMemo(() => {
    if (!parsed?.ok) return '';
    const node = sorted ? sortKeys(parsed.node) : parsed.node;
    if (output === 'csharp') return jsonToCSharp(node, { rootName, records, attributes });
    return printJson(node, output === 'minify' ? 0 : indent === 'tab' ? '\t' : Number(indent));
  }, [parsed, sorted, output, indent, rootName, records, attributes]);

  let status;
  if (!parsed) status = <Status ok={null}>{t('devtools.json.empty')}</Status>;
  else if (!parsed.ok)
    status = (
      <Status ok={false} onReveal={() => revealOffset(area.current, parsed.error.offset)}>
        {t('devtools.at', { line: parsed.error.line, column: parsed.error.column })}{' '}
        {t(`devtools.json.errors.${parsed.error.code}`)}
        {parsed.error.found !== undefined && ` (${JSON.stringify(parsed.error.found)})`}
      </Status>
    );
  else {
    const s = jsonStats(parsed.node);
    const duplicate = parsed.warnings[0];
    status = duplicate ? (
      <Status ok={null} onReveal={() => revealOffset(area.current, duplicate.offset)}>
        {t('devtools.json.duplicate', {
          key: duplicate.key,
          line: duplicate.line,
          count: parsed.warnings.length,
        })}
      </Status>
    ) : (
      <Status ok>
        {t('devtools.json.valid', {
          objects: s.objects,
          arrays: s.arrays,
          values: s.values,
          depth: s.depth,
        })}
      </Status>
    );
  }

  return (
    <div className="dt-tool">
      <div className="dt-controls">
        <Segmented<Output>
          aria-label={t('devtools.output')}
          value={output}
          onChange={setOutput}
          options={[
            { value: 'format', label: t('devtools.json.format') },
            { value: 'minify', label: t('devtools.json.minify') },
            { value: 'csharp', label: t('devtools.json.csharp') },
          ]}
        />
        {output === 'format' && (
          <Select<Indent>
            aria-label={t('devtools.indent')}
            value={indent}
            onChange={setIndent}
            options={[
              { value: '2', label: t('devtools.spaces', { count: 2 }) },
              { value: '4', label: t('devtools.spaces', { count: 4 }) },
              { value: 'tab', label: t('devtools.tab') },
            ]}
          />
        )}
        {output === 'csharp' ? (
          <>
            <input
              className="input dt-small-input"
              value={rootName}
              aria-label={t('devtools.json.rootName')}
              placeholder={t('devtools.json.rootName')}
              onChange={(e) => setRootName(e.target.value)}
            />
            <label className="dt-check">
              <Switch on={records} onChange={setRecords} />
              {t('devtools.json.records')}
            </label>
            <label className="dt-check">
              <Switch on={attributes} onChange={setAttributes} />
              {t('devtools.json.attributes')}
            </label>
          </>
        ) : (
          <label className="dt-check">
            <Switch on={sorted} onChange={setSorted} />
            {t('devtools.json.sortKeys')}
          </label>
        )}
        <label className="dt-check">
          <Switch on={jsonc} onChange={setJsonc} />
          {t('devtools.json.jsonc')}
        </label>
      </div>
      <div className="dt-split">
        <TextPane
          label={t('devtools.input')}
          value={input}
          onChange={setInput}
          areaRef={area}
          invalid={parsed?.ok === false}
          placeholder={t('devtools.json.placeholder')}
          actions={
            <>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => setInput(SAMPLE_JSON)}
              >
                {t('devtools.sample')}
              </button>
              {result && output !== 'csharp' && (
                <button type="button" className="btn ghost small" onClick={() => setInput(result)}>
                  {t('devtools.useOutput')}
                </button>
              )}
            </>
          }
        />
        <TextPane
          label={output === 'csharp' ? t('devtools.json.csharpOutput') : t('devtools.output')}
          value={result}
          readOnly
          actions={<CopyButton text={result} />}
        />
      </div>
      {status}
    </div>
  );
}
