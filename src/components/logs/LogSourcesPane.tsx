// Sources of a log view of several (issue #60): its files, followed folders and network streams,
// each with its event count and clock offset (minutes, applied to its times so that machines
// whose clocks differ line up), removable; a form to add a file, a folder (name patterns,
// sub-folders) or a stream, and the streams received by the network reception, ready to add.
// Layout and behaviour adapted from Loginu 6e6cf01 `src/components/panels/SourcesPanel.tsx`
// (sources, offsets) and `src/components/StreamList.tsx` (streams received); differences: one
// pane of the view, Baku's engine calls, no colours per source, offsets in minutes only.
import { FileText, Folder, FolderOpen, Plus, Radio, Trash2, TriangleAlert } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import { backend, inDemo } from '../../lib/backend';
import type { LogSourceKind, LogSourceSpec, LogSources, LogUpdate } from '../../lib/types';
import { useLogIngest } from '../../store/logIngest';
import { useSettingsDialog } from '../../store/settingsDialog';
import { notify } from '../../store/toasts';
import { Combobox } from '../Select';
import { Segmented } from '../ui';

export interface LogSourcesPaneProps {
  id: string | null;
  sources: LogSources | null;
  onAdd: (spec: LogSourceSpec) => Promise<void>;
  /** A source was removed or shifted: the update of the view. */
  onChanged: (update: LogUpdate) => void;
}

type AddKind = Exclude<LogSourceKind, 'channel'>;

/** Offset field, applied when it is left or on Enter (minutes, −1 440 to 1 440). */
function OffsetInput({
  value,
  label,
  onChange,
}: {
  value: number;
  label: string;
  onChange: (minutes: number) => void;
}) {
  return (
    <input
      key={value}
      className="input log-offset"
      type="number"
      min={-1440}
      max={1440}
      step={1}
      defaultValue={value}
      aria-label={label}
      data-tip={label}
      onBlur={(e) => {
        const minutes = Math.round(Number(e.target.value));
        if (Number.isFinite(minutes) && Math.abs(minutes) <= 1440 && minutes !== value)
          onChange(minutes);
        else e.target.value = String(value);
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

export const LogSourcesPane = memo(function LogSourcesPane({
  id,
  sources,
  onAdd,
  onChanged,
}: LogSourcesPaneProps) {
  const t = useT();
  const locale = useLocale();
  const streams = useLogIngest((s) => s.streams);
  const listening = useLogIngest((s) => s.prefs.enabled);
  const [kind, setKind] = useState<AddKind>('file');
  const [path, setPath] = useState('');
  const [pattern, setPattern] = useState('*.log;*.clef;*.ndjson;*.txt');
  const [recursive, setRecursive] = useState(false);

  // Streams received: read again every second while the pane is shown.
  useEffect(() => {
    const refresh = () =>
      void useLogIngest
        .getState()
        .refresh()
        .catch(() => {});
    refresh();
    const timer = setInterval(refresh, 1_000);
    return () => clearInterval(timer);
  }, []);

  const shown = new Set(sources?.sources.map((s) => s.path) ?? []);
  const run = async (call: () => Promise<LogUpdate>) => {
    try {
      onChanged(await call());
    } catch (e) {
      notify.error(t('logs.sources.changeFailed'), e);
    }
  };
  const browse = async () => {
    const picked =
      kind === 'folder'
        ? await backend.pickWorkspace('folder')
        : ((await backend.pickFiles('', 'any'))?.[0] ?? null);
    if (picked) setPath(picked);
  };
  const add = (spec: LogSourceSpec) => {
    void onAdd(spec).then(() => setPath(''));
  };
  const submit = () => {
    const value = path.trim();
    if (!value) return;
    add(
      kind === 'folder'
        ? { kind, path: value, pattern, recursive }
        : { kind, path: kind === 'stream' ? value.replace(/^stream:\/\//, '') : value },
    );
  };
  const time = (ms?: number) =>
    ms === undefined ? '' : new Date(ms).toLocaleTimeString(locale, { hour12: false });

  return (
    <aside className="log-sources" aria-label={t('logs.sources.title')}>
      <h3 className="log-sources-title">{t('logs.sources.title')}</h3>
      <ul className="log-source-list">
        {sources?.folders.map((folder) => (
          <li key={`f${folder.index}`} className="log-source folder">
            <FolderOpen size={14} aria-hidden />
            <span className="log-source-name" data-tip={`${folder.path}\n${folder.pattern}`}>
              {folder.path.split(/[\\/]/).pop()}
              <span className="faint"> · {t('logs.sources.files', { count: folder.files })}</span>
            </span>
            <OffsetInput
              value={folder.offsetMinutes}
              label={t('logs.sources.offset')}
              onChange={(minutes) =>
                id && void run(() => backend.setLogOffset(id, { folder: folder.index }, minutes))
              }
            />
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('logs.sources.removeFolder')}
              data-tip={t('logs.sources.removeFolder')}
              onClick={() =>
                id && void run(() => backend.removeLogSource(id, { folder: folder.index }))
              }
            >
              <Trash2 size={13} />
            </button>
          </li>
        ))}
        {sources?.sources.map((s) => (
          <li
            key={`s${s.index}`}
            className={`log-source${s.folder !== undefined ? ' in-folder' : ''}${s.missing ? ' missing' : ''}`}
          >
            {s.kind === 'stream' ? (
              <Radio size={14} aria-hidden />
            ) : s.folder !== undefined ? (
              <Folder size={14} aria-hidden />
            ) : (
              <FileText size={14} aria-hidden />
            )}
            <span
              className="log-source-name"
              data-tip={[s.path, s.first && `${time(s.first)} → ${time(s.last)}`]
                .filter(Boolean)
                .join('\n')}
            >
              {s.name}
              <span className="faint"> · {t('logs.count', { count: s.events })}</span>
              {s.missing && (
                <TriangleAlert
                  size={12}
                  className="log-source-missing"
                  aria-label={t('logs.sources.missing')}
                />
              )}
            </span>
            <OffsetInput
              value={s.offsetMinutes}
              label={t('logs.sources.offset')}
              onChange={(minutes) =>
                id && void run(() => backend.setLogOffset(id, { source: s.index }, minutes))
              }
            />
            {s.folder === undefined && (
              <button
                type="button"
                className="icon-btn small"
                aria-label={t('logs.sources.remove')}
                data-tip={t('logs.sources.remove')}
                disabled={(sources?.sources.length ?? 0) < 2}
                onClick={() =>
                  id && void run(() => backend.removeLogSource(id, { source: s.index }))
                }
              >
                <Trash2 size={13} />
              </button>
            )}
          </li>
        ))}
      </ul>

      <form
        className="log-source-add"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Segmented<AddKind>
          value={kind}
          onChange={setKind}
          aria-label={t('logs.sources.kind')}
          options={[
            { value: 'file', label: t('logs.sources.file') },
            { value: 'folder', label: t('logs.sources.folder') },
            { value: 'stream', label: t('logs.sources.stream') },
          ]}
        />
        <div className="log-source-path">
          <Combobox
            className="input"
            placeholder={t(`logs.sources.${kind}Placeholder`)}
            aria-label={t('logs.sources.path')}
            value={path}
            onChange={setPath}
            suggestions={kind === 'stream' ? streams.map((s) => s.name) : []}
          />
          {kind !== 'stream' && !inDemo && (
            <button type="button" className="btn small" onClick={() => void browse()}>
              {t('logs.sources.browse')}
            </button>
          )}
        </div>
        {kind === 'folder' && (
          <>
            <input
              className="input"
              aria-label={t('logs.sources.pattern')}
              placeholder={t('logs.sources.pattern')}
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
            />
            <label className="log-source-check">
              <input
                type="checkbox"
                checked={recursive}
                onChange={(e) => setRecursive(e.target.checked)}
              />
              {t('logs.sources.recursive')}
            </label>
          </>
        )}
        <button type="submit" className="btn small primary" disabled={!path.trim() || !id}>
          <Plus size={13} aria-hidden />
          {t('logs.sources.add')}
        </button>
      </form>

      <h3 className="log-sources-title">{t('logs.network.streams')}</h3>
      {!listening ? (
        <p className="faint log-sources-hint">
          {t('logs.network.off')}{' '}
          <button
            type="button"
            className="log-link"
            onClick={() => useSettingsDialog.getState().show('logs')}
          >
            {t('logs.network.settings')}
          </button>
        </p>
      ) : streams.length === 0 ? (
        <p className="faint log-sources-hint">{t('logs.network.waiting')}</p>
      ) : (
        <ul className="log-source-list">
          {streams.map((stream) => {
            const added = shown.has(stream.path);
            return (
              <li key={stream.name} className="log-source stream">
                <span className="log-live-dot" aria-hidden />
                <span
                  className="log-source-name"
                  data-tip={t('logs.network.streamTip', {
                    protocol: stream.protocol.toUpperCase(),
                    remote: stream.remote,
                    count: stream.events,
                  })}
                >
                  {stream.name}
                  <span className="faint">
                    {' '}
                    · {stream.protocol.toUpperCase()} · {t('logs.count', { count: stream.events })}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn small"
                  disabled={added || !id}
                  onClick={() => add({ kind: 'stream', path: stream.name })}
                >
                  {added ? t('logs.network.added') : t('logs.sources.add')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
});
