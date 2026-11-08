// XML tool: well-formedness as you type (line and column of the fault), formatted or minified
// output, and XPath queries evaluated by the web view's engine.
import { useDeferredValue, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { formatXml, minifyXml, parseXml, xmlStats, xpath } from '../../lib/devtools/xml';
import { Select } from '../Select';
import { Segmented, Switch } from '../ui';
import { CopyButton, Status, TextPane } from './parts';
import { revealOffset, useArea, useToolInput } from './toolInput';

type Output = 'format' | 'minify' | 'xpath';
type Indent = '2' | '4' | 'tab';

const SAMPLE = `<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <appSettings>
    <add key="Environment" value="Staging" /><add key="FeatureX" value="true" />
  </appSettings>
  <connectionStrings>
    <add name="Shop" connectionString="Server=.;Database=Shop;Trusted_Connection=True" />
  </connectionStrings>
</configuration>`;

export function XmlTool() {
  const t = useT();
  const [input, setInput] = useState('');
  const [output, setOutput] = useState<Output>('format');
  const [indent, setIndent] = useState<Indent>('2');
  const [onLines, setOnLines] = useState(false);
  const [comments, setComments] = useState(true);
  const [query, setQuery] = useState('//add/@key');
  const area = useArea();
  useToolInput('xml', (given) => setInput(given.text ?? ''));

  const text = useDeferredValue(input);
  const parsed = useMemo(() => (text.trim() ? parseXml(text) : null), [text]);
  const deferredQuery = useDeferredValue(query);
  const result = useMemo((): { text: string; error?: string } => {
    if (!parsed?.ok) return { text: '' };
    if (output === 'minify') return { text: minifyXml(parsed.nodes, { comments }) };
    if (output === 'xpath') {
      if (!deferredQuery.trim()) return { text: '' };
      try {
        const found = xpath(text, deferredQuery);
        return { text: found.join('\n') };
      } catch (error) {
        return { text: '', error: (error as Error).message };
      }
    }
    return {
      text: formatXml(parsed.nodes, {
        indent: indent === 'tab' ? '\t' : Number(indent),
        attributesOnLines: onLines,
      }),
    };
  }, [parsed, output, comments, indent, onLines, deferredQuery, text]);

  let status;
  if (!parsed) status = <Status ok={null}>{t('devtools.xml.empty')}</Status>;
  else if (!parsed.ok) {
    const e = parsed.error;
    status = (
      <Status ok={false} onReveal={() => revealOffset(area.current, e.offset)}>
        {t('devtools.at', { line: e.line, column: e.column })}{' '}
        {t(`devtools.xml.errors.${e.code}`, { name: e.name ?? '', expected: e.expected ?? '' })}
      </Status>
    );
  } else if (result.error)
    status = <Status ok={false}>{t('devtools.xml.xpathError', { detail: result.error })}</Status>;
  else {
    const s = xmlStats(parsed.nodes);
    status = (
      <Status ok>
        {t('devtools.xml.valid', {
          elements: s.elements,
          attributes: s.attributes,
          depth: s.depth,
        })}
        {output === 'xpath' &&
          ` · ${t('devtools.xml.found', { count: result.text ? result.text.split('\n').length : 0 })}`}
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
            { value: 'xpath', label: 'XPath' },
          ]}
        />
        {output === 'format' && (
          <>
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
            <label className="dt-check">
              <Switch on={onLines} onChange={setOnLines} />
              {t('devtools.xml.attributesOnLines')}
            </label>
          </>
        )}
        {output === 'minify' && (
          <label className="dt-check">
            <Switch on={comments} onChange={setComments} />
            {t('devtools.xml.keepComments')}
          </label>
        )}
        {output === 'xpath' && (
          <input
            className="input mono dt-grow-input"
            value={query}
            aria-label={t('devtools.xml.query')}
            placeholder="//appSettings/add[@key='Environment']/@value"
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
      </div>
      <div className="dt-split">
        <TextPane
          label={t('devtools.input')}
          value={input}
          onChange={setInput}
          areaRef={area}
          invalid={parsed?.ok === false}
          placeholder={t('devtools.xml.placeholder')}
          actions={
            <>
              <button type="button" className="btn ghost small" onClick={() => setInput(SAMPLE)}>
                {t('devtools.sample')}
              </button>
              {result.text && output !== 'xpath' && (
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => setInput(result.text)}
                >
                  {t('devtools.useOutput')}
                </button>
              )}
            </>
          }
        />
        <TextPane
          label={output === 'xpath' ? t('devtools.xml.results') : t('devtools.output')}
          value={result.text}
          readOnly
          actions={<CopyButton text={result.text} />}
        />
      </div>
      {status}
    </div>
  );
}
