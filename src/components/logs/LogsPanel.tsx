// Logs panel (issue #60): a log view of several sources for the main tab: files and folders
// (opened from the editor's log viewer, or added here), network streams (HTTP compatible with
// Seq, UDP log4j, syslog, OTLP: Settings › Logs), the .NET companion's streams (EF SQL queries,
// live profiler). Without sources yet: the received streams to open, a file or folder to add,
// and the companion. Loaded with `React.lazy` (its own chunk with the log view).
import { Cpu, Database, FilePlus2, Radio, Settings2, SquarePlus } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useT } from '../../i18n';
import type { AttachedFolder, LogSourceSpec } from '../../lib/types';
import { useLogIngest } from '../../store/logIngest';
import { useLogSessions } from '../../store/logSessions';
import { useSettingsDialog } from '../../store/settingsDialog';
import { useActiveTab } from '../../store/workspace';
import { Combobox } from '../Select';
import { Empty, Segmented } from '../ui';
import '../../styles/logs.css';

const LogView = lazy(() => import('./LogView'));
const CompanionDialog = lazy(() => import('./CompanionDialog'));

const NO_FOLDERS: readonly AttachedFolder[] = [];

export default function LogsPanel() {
  const t = useT();
  const tab = useActiveTab();
  const session = useLogSessions((s) => s.tabs[tab.id]);
  const [companion, setCompanion] = useState<'profile' | 'sql' | null>(null);
  const onSources = useCallback(
    (sources: LogSourceSpec[]) => useLogSessions.getState().remember(tab.id, sources),
    [tab.id],
  );
  const root = tab.workspace?.root ?? '';
  const open = !!session?.sources.length;

  return (
    <div className="logs-panel">
      <div className="logs-panel-toolbar" role="toolbar" aria-label={t('logs.panel.toolbar')}>
        <button
          type="button"
          className="btn small"
          disabled={!open}
          onClick={() => useLogSessions.getState().open(tab.id, [])}
        >
          <SquarePlus size={13} aria-hidden />
          {t('logs.panel.newView')}
        </button>
        <button type="button" className="btn small" onClick={() => setCompanion('profile')}>
          <Cpu size={13} aria-hidden />
          {t('logs.dotnet.profile')}
        </button>
        <button type="button" className="btn small" onClick={() => setCompanion('sql')}>
          <Database size={13} aria-hidden />
          {t('logs.dotnet.sql')}
        </button>
        <span className="grow" />
        <IngestState />
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('logs.network.settings')}
          data-tip={t('logs.network.settings')}
          onClick={() => useSettingsDialog.getState().show('logs')}
        >
          <Settings2 size={14} />
        </button>
      </div>
      {open ? (
        <Suspense fallback={null}>
          <LogView
            key={`${tab.id}:${session.epoch}`}
            tabId={tab.id}
            source={{
              kind: 'sources',
              key: String(session.epoch),
              sources: session.sources,
              onSources,
            }}
            root={root}
            attached={tab.workspace?.attached ?? NO_FOLDERS}
          />
        </Suspense>
      ) : (
        <Start tabId={tab.id} />
      )}
      {companion && (
        <Suspense fallback={null}>
          <CompanionDialog mode={companion} onClose={() => setCompanion(null)} />
        </Suspense>
      )}
    </div>
  );
}

/** Ports listening, in a word. */
function IngestState() {
  const t = useT();
  const enabled = useLogIngest((s) => s.prefs.enabled);
  const status = useLogIngest((s) => s.status);
  const failures = status?.failures.length ?? 0;
  const listening = [status?.http, status?.udp, status?.syslog, status?.otlp].filter(Boolean);
  return (
    <span
      className={`logs-ingest-state${listening.length ? ' on' : ''}${failures ? ' error' : ''}`}
      data-tip={listening.join('\n') || undefined}
    >
      <Radio size={13} aria-hidden />
      {!enabled
        ? t('logs.network.stateOff')
        : failures
          ? t('logs.network.stateFailed', { count: failures })
          : t('logs.network.stateOn', { count: listening.length })}
    </span>
  );
}

type StartKind = 'file' | 'folder';

/** No source yet: streams received, a file or a folder. */
function Start({ tabId }: { tabId: string }) {
  const t = useT();
  const streams = useLogIngest((s) => s.streams);
  const enabled = useLogIngest((s) => s.prefs.enabled);
  const [kind, setKind] = useState<StartKind>('folder');
  const [path, setPath] = useState('logs');
  const open = (sources: LogSourceSpec[]) => useLogSessions.getState().open(tabId, sources);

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

  return (
    <div className="logs-start">
      <Empty icon={<FilePlus2 size={28} />} title={t('logs.panel.empty')}>
        <p className="faint">{t('logs.panel.emptyHint')}</p>
      </Empty>
      <form
        className="logs-start-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (path.trim())
            open([
              kind === 'folder'
                ? { kind, path: path.trim(), pattern: '*.log;*.clef;*.ndjson;*.txt' }
                : { kind, path: path.trim() },
            ]);
        }}
      >
        <Segmented<StartKind>
          value={kind}
          onChange={setKind}
          aria-label={t('logs.sources.kind')}
          options={[
            { value: 'folder', label: t('logs.sources.folder') },
            { value: 'file', label: t('logs.sources.file') },
          ]}
        />
        <Combobox
          className="input"
          aria-label={t('logs.sources.path')}
          placeholder={t(`logs.sources.${kind}Placeholder`)}
          value={path}
          onChange={setPath}
          suggestions={[]}
        />
        <button type="submit" className="btn small primary" disabled={!path.trim()}>
          {t('logs.panel.open')}
        </button>
      </form>
      <h3 className="log-sources-title">{t('logs.network.streams')}</h3>
      {!enabled ? (
        <p className="faint">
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
        <p className="faint">{t('logs.network.waiting')}</p>
      ) : (
        <div className="logs-start-streams">
          {streams.map((stream) => (
            <button
              key={stream.name}
              type="button"
              className="btn small"
              onClick={() => open([{ kind: 'stream', path: stream.name }])}
            >
              <span className="log-live-dot" aria-hidden />
              {stream.name}
              <span className="faint">
                {stream.protocol.toUpperCase()} · {t('logs.count', { count: stream.events })}
              </span>
            </button>
          ))}
          {streams.length > 1 && (
            <button
              type="button"
              className="btn small primary"
              onClick={() => open(streams.map((s) => ({ kind: 'stream', path: s.name })))}
            >
              {t('logs.network.openAll')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
