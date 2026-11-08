// Encoders: Base64 (standard and URL-safe), URL, HTML entities, JSON and C# string literals,
// both ways, as you type; a URL decoded shows its parts and its query parameters.
import { ArrowDownUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import {
  base64Decode,
  base64Encode,
  csharpEscape,
  htmlDecode,
  htmlEncode,
  jsonEscape,
  jsonUnescape,
  urlDecode,
  urlEncode,
  urlParts,
} from '../../lib/devtools/encode';
import { Select } from '../Select';
import { Segmented } from '../ui';
import { CopyButton, Status, TextPane, ValueRow } from './parts';
import { useToolInput } from './toolInput';

const MODES = [
  'base64',
  'base64url',
  'url',
  'urlFull',
  'html',
  'htmlAll',
  'json',
  'csharp',
  'csharpVerbatim',
] as const;
type Mode = (typeof MODES)[number];
type Direction = 'encode' | 'decode';

/** Decoding a C# literal: a JSON string is close enough for `\"`, `\n`, `é`; verbatim doubles quotes. */
const csharpDecode = (text: string, verbatim: boolean) => {
  const s = text.trim();
  if (verbatim || s.startsWith('@"')) return s.replace(/^@"|"$/g, '').replace(/""/g, '"');
  return jsonUnescape(s.replace(/\\0/g, '\\u0000'));
};

function convert(
  mode: Mode,
  direction: Direction,
  input: string,
): { text: string; binary?: number } {
  const encode = direction === 'encode';
  switch (mode) {
    case 'base64':
    case 'base64url': {
      if (encode) return { text: base64Encode(input, mode === 'base64url') };
      const text = base64Decode(input);
      return text === null
        ? { text: '', binary: Math.floor((input.replace(/[\s=]/g, '').length * 3) / 4) }
        : { text };
    }
    case 'url':
    case 'urlFull':
      return { text: encode ? urlEncode(input, mode === 'url') : urlDecode(input) };
    case 'html':
    case 'htmlAll':
      return { text: encode ? htmlEncode(input, mode === 'htmlAll') : htmlDecode(input) };
    case 'json':
      return { text: encode ? jsonEscape(input) : jsonUnescape(input) };
    case 'csharp':
    case 'csharpVerbatim':
      return {
        text: encode
          ? csharpEscape(input, mode === 'csharpVerbatim')
          : csharpDecode(input, mode === 'csharpVerbatim'),
      };
  }
}

export function EncodeTool() {
  const t = useT();
  const [mode, setMode] = useState<Mode>('base64');
  const [direction, setDirection] = useState<Direction>('encode');
  const [input, setInput] = useState('');
  useToolInput('encode', (given) => {
    const text = given.text ?? '';
    setInput(text);
    // A selection that looks encoded is decoded.
    if (/^[A-Za-z0-9+/_-]{8,}={0,2}$/.test(text.trim())) setDirection('decode');
    else if (/%[0-9A-F]{2}/i.test(text)) {
      setMode('url');
      setDirection('decode');
    }
  });

  const result = useMemo((): { text: string; binary?: number; error?: string } => {
    if (!input) return { text: '' };
    try {
      return convert(mode, direction, input);
    } catch (error) {
      return { text: '', error: (error as { code?: string })?.code ?? 'invalid' };
    }
  }, [mode, direction, input]);
  const parts = mode.startsWith('url') && direction === 'decode' ? urlParts(input) : null;

  return (
    <div className="dt-tool">
      <div className="dt-controls">
        <Select<Mode>
          aria-label={t('devtools.encode.mode')}
          value={mode}
          onChange={setMode}
          options={MODES.map((m) => ({ value: m, label: t(`devtools.encode.modes.${m}`) }))}
        />
        <Segmented<Direction>
          aria-label={t('devtools.encode.direction')}
          value={direction}
          onChange={setDirection}
          options={[
            { value: 'encode', label: t('devtools.encode.encode') },
            { value: 'decode', label: t('devtools.encode.decode') },
          ]}
        />
        <button
          type="button"
          className="btn small"
          disabled={!result.text}
          onClick={() => {
            setInput(result.text);
            setDirection(direction === 'encode' ? 'decode' : 'encode');
          }}
        >
          <ArrowDownUp size={13} aria-hidden />
          {t('devtools.encode.swap')}
        </button>
      </div>
      <div className="dt-split">
        <TextPane
          label={t('devtools.input')}
          value={input}
          onChange={setInput}
          wrap
          invalid={!!result.error}
        />
        <TextPane
          label={t('devtools.output')}
          value={result.text}
          readOnly
          wrap
          actions={<CopyButton text={result.text} />}
        />
      </div>
      {result.error ? (
        <Status ok={false}>
          {t(
            `devtools.encode.errors.${result.error === 'invalid-base64' || result.error === 'invalid-url-encoding' || result.error === 'invalid-string' ? result.error : 'invalid'}`,
          )}
        </Status>
      ) : result.binary !== undefined ? (
        <Status ok={null}>{t('devtools.encode.binary', { count: result.binary })}</Status>
      ) : (
        <Status ok={input ? true : null}>
          {t('devtools.encode.lengths', { input: input.length, output: result.text.length })}
        </Status>
      )}
      {parts && (
        <div className="dt-values">
          <ValueRow
            label={t('devtools.encode.url.host')}
            value={`${parts.protocol}://${parts.host}${parts.port ? `:${parts.port}` : ''}`}
          />
          <ValueRow label={t('devtools.encode.url.path')} value={parts.path} />
          {parts.query.map(([key, value], index) => (
            <ValueRow key={`${key}-${index}`} label={`?${key}`} value={value} />
          ))}
          {parts.fragment && <ValueRow label="#" value={parts.fragment} />}
        </div>
      )}
    </div>
  );
}
