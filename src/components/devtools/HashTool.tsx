// Hash tool: MD5, SHA-1, SHA-2 and CRC-32 of a text (UTF-8) or of a file (read by the engine,
// by blocks), the check of a downloaded file against its published checksum, and HMAC.
import { CheckCircle2, FileSearch, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  HASH_ALGORITHMS,
  HMAC_ALGORITHMS,
  hashText,
  hmac,
  matchingAlgorithm,
  type HashAlgorithm,
  type HmacAlgorithm,
} from '../../lib/devtools/hash';
import { errorText } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Select } from '../Select';
import { Segmented, Spinner, Switch } from '../ui';
import { TextPane, ValueRow } from './parts';
import { useToolInput } from './toolInput';

type Source = 'text' | 'file';
type Hashes = Partial<Record<HashAlgorithm, string>>;

const formatSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1 << 20
      ? `${(bytes / 1024).toFixed(1)} KiB`
      : `${(bytes / (1 << 20)).toFixed(1)} MiB`;

export function HashTool() {
  const t = useT();
  const [source, setSource] = useState<Source>('text');
  const [text, setText] = useState('');
  const [file, setFile] = useState<string | null>(null);
  const [fileResult, setFileResult] = useState<{
    file: string;
    size: number;
    hashes: Hashes;
  } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [textHashes, setTextHashes] = useState<Hashes>({});
  const [upper, setUpper] = useState(false);
  const [expected, setExpected] = useState('');
  const [hmacKey, setHmacKey] = useState('');
  const [hmacAlgorithm, setHmacAlgorithm] = useState<HmacAlgorithm>('SHA-256');
  const [hmacValue, setHmacValue] = useState<{ hex: string; base64: string } | null>(null);
  useToolInput('hash', (given) => {
    if (given.file) {
      setSource('file');
      setFile(given.file);
    } else {
      setSource('text');
      setText(given.text ?? '');
    }
  });

  useEffect(() => {
    let live = true;
    void hashText(text).then((h) => live && setTextHashes(h));
    return () => {
      live = false;
    };
  }, [text]);

  useEffect(() => {
    if (!hmacKey) return;
    let live = true;
    void hmac(hmacAlgorithm, hmacKey, text).then((h) => live && setHmacValue(h));
    return () => {
      live = false;
    };
  }, [hmacKey, hmacAlgorithm, text]);

  // A file: hashed by the engine; a new choice stops the previous reading.
  useEffect(() => {
    if (!file) return;
    let live = true;
    void backend.hashFile(file, HASH_ALGORITHMS).then(
      (r) =>
        live &&
        setFileResult({ file, size: r.size, hashes: Object.fromEntries(r.hashes) as Hashes }),
      (e: unknown) => {
        if (live && (e as { code?: string })?.code !== 'cancelled') setFailure(errorText(e));
      },
    );
    return () => {
      live = false;
      void backend.cancelHash();
    };
  }, [file]);

  const choose = async () => {
    const root =
      useWorkspace.getState().tabs.find((tab) => tab.id === useWorkspace.getState().activeId)
        ?.workspace?.root ?? '';
    const picked = await backend.pickFiles(root, 'any');
    if (!picked?.[0]) return;
    setFailure(null);
    setFile(picked[0]);
  };

  const hashes =
    source === 'text' ? textHashes : fileResult?.file === file ? fileResult.hashes : {};
  const computing = source === 'file' && !!file && fileResult?.file !== file && !failure;
  const match = expected.trim() ? matchingAlgorithm(expected, hashes) : undefined;
  const shown = (value: string | undefined) => (value ? (upper ? value.toUpperCase() : value) : '');

  return (
    <div className="dt-tool">
      <div className="dt-controls">
        <Segmented<Source>
          aria-label={t('devtools.hash.source')}
          value={source}
          onChange={setSource}
          options={[
            { value: 'text', label: t('devtools.hash.text') },
            { value: 'file', label: t('devtools.hash.file') },
          ]}
        />
        <label className="dt-check">
          <Switch on={upper} onChange={setUpper} />
          {t('devtools.uppercase')}
        </label>
      </div>
      {source === 'text' ? (
        <div className="dt-short">
          <TextPane
            label={t('devtools.hash.text')}
            value={text}
            onChange={setText}
            wrap
            placeholder={t('devtools.hash.placeholder')}
          />
        </div>
      ) : (
        <div className="dt-file">
          <button type="button" className="btn" onClick={() => void choose()}>
            <FileSearch size={14} aria-hidden />
            {t('devtools.hash.choose')}
          </button>
          <span className="mono dt-file-name">{file ?? t('devtools.hash.noFile')}</span>
          {computing && <Spinner />}
          {fileResult?.file === file && (
            <span className="faint">{formatSize(fileResult.size)}</span>
          )}
          {failure && (
            <span className="new-file-error" role="alert">
              {failure}
            </span>
          )}
        </div>
      )}
      <div className="dt-values">
        {HASH_ALGORITHMS.map((a) => (
          <ValueRow key={a} label={a} value={shown(hashes[a])} />
        ))}
      </div>
      <div className="dt-row">
        <label className="field-label" htmlFor="dt-expected">
          {t('devtools.hash.expected')}
        </label>
        <input
          id="dt-expected"
          className="input mono dt-grow-input"
          value={expected}
          spellCheck={false}
          placeholder={t('devtools.hash.expectedPlaceholder')}
          onChange={(e) => setExpected(e.target.value)}
        />
        {match !== undefined &&
          (match ? (
            <span className="dt-badge ok" role="status">
              <CheckCircle2 size={14} aria-hidden />{' '}
              {t('devtools.hash.matches', { algorithm: match })}
            </span>
          ) : (
            <span className="dt-badge error" role="status">
              <XCircle size={14} aria-hidden /> {t('devtools.hash.differs')}
            </span>
          ))}
      </div>
      {source === 'text' && (
        <div className="dt-row">
          <label className="field-label" htmlFor="dt-hmac">
            HMAC
          </label>
          <Select<HmacAlgorithm>
            aria-label={t('devtools.hash.hmacAlgorithm')}
            value={hmacAlgorithm}
            onChange={setHmacAlgorithm}
            options={HMAC_ALGORITHMS.map((a) => ({ value: a, label: `HMAC-${a}` }))}
          />
          <input
            id="dt-hmac"
            className="input mono dt-grow-input"
            type="password"
            value={hmacKey}
            autoComplete="off"
            placeholder={t('devtools.hash.hmacKey')}
            onChange={(e) => setHmacKey(e.target.value)}
          />
        </div>
      )}
      {source === 'text' && hmacKey && hmacValue && (
        <div className="dt-values">
          <ValueRow label={`HMAC (hex)`} value={shown(hmacValue.hex)} />
          <ValueRow label={`HMAC (Base64)`} value={hmacValue.base64} />
        </div>
      )}
    </div>
  );
}
