// .NET Aspire panel: the AppHost of the solution, its resources in start order (what each one
// references and waits for, read from the AppHost's code), and while it runs: its phase, the
// dashboard (opened signed in), the processes of the project resources with "Attach the
// debugger" and their addresses. Loaded with `React.lazy` when the panel is first shown.
import {
  Box,
  Bug,
  Code2,
  Container,
  Database,
  ExternalLink,
  FileCode2,
  Globe,
  Hexagon,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Play,
  RefreshCw,
  Server,
  Square,
  SquareTerminal,
  TriangleAlert,
} from 'lucide-react';
import { memo, useEffect, useMemo, type CSSProperties } from 'react';
import { useT } from '../../i18n';
import { startOrder, type AspireResource, type ResourceKind } from '../../lib/aspire/appModel';
import { appHostRun, type AppHostRun } from '../../lib/aspire/runtime';
import { backend } from '../../lib/backend';
import type { ProcessInfo } from '../../lib/types';
import { appHostChannel, useAspire, type AppHost } from '../../store/aspire';
import { useDebug } from '../../store/debug';
import { useEditors } from '../../store/editors';
import { useOutput } from '../../store/output';
import { useRun } from '../../store/run';
import { useActiveTab } from '../../store/workspace';
import type { PanelProps } from '../dock/panels';
import { Select } from '../Select';
import { Empty } from '../ui';
import '../../styles/aspire.css';

const ICONS: Record<ResourceKind, typeof Box> = {
  project: Box,
  node: Hexagon,
  python: FileCode2,
  container: Container,
  executable: SquareTerminal,
  database: Database,
  service: Server,
  parameter: KeyRound,
  connection: Link2,
};

/** Processes are read again this often while the AppHost runs and the panel is shown. */
const POLL_MS = 4000;

export default function AspirePanel({ zone }: PanelProps) {
  const t = useT();
  const tab = useActiveTab();
  if (!tab.workspace) return <Empty icon={<Layers size={28} />} title={t('aspire.noWorkspace')} />;
  // React tip: `key` gives each main tab its own view (and its own polling effect).
  return <AspireView key={tab.id} tabId={tab.id} narrow={zone === 'left' || zone === 'right'} />;
}

function AspireView({ tabId, narrow }: { tabId: string; narrow: boolean }) {
  const t = useT();
  const state = useAspire((s) => s.tabs[tabId]);
  const appHosts = state?.appHosts ?? null;
  const host = appHosts?.find((h) => h.project === state?.selected) ?? appHosts?.[0] ?? null;
  const channels = useOutput((s) => s.tabs[tabId]?.channels);
  const channel = useMemo(() => appHostChannel(channels ?? []), [channels]);
  const running = channel?.status === 'running' || channel?.status === 'starting';
  // React tip: derived from the store at render time, never copied into a state of its own.
  const run = useMemo(
    () => (channel ? appHostRun(channel.lines, running) : null),
    [channel, running],
  );
  const busy = useRun((s) => (s.tabs[tabId]?.length ?? 0) > 0);
  const debugging = useDebug((s) => (s.tabs[tabId]?.sessions.length ?? 0) > 0);
  const store = useAspire.getState();

  useEffect(() => {
    void useAspire.getState().discover(tabId);
  }, [tabId]);

  // While the app runs: which project resources have a process.
  const started = run?.phase === 'started';
  useEffect(() => {
    if (!started) return;
    void useAspire.getState().refreshProcesses(tabId);
    const timer = window.setInterval(
      () => void useAspire.getState().refreshProcesses(tabId),
      POLL_MS,
    );
    return () => window.clearInterval(timer);
  }, [tabId, started, host?.project]);

  if (!appHosts)
    return state?.error ? (
      <Empty icon={<TriangleAlert size={28} />} title={t('aspire.readFailed')} />
    ) : (
      <div className="aspire-loading">
        <Loader2 size={18} className="spin" aria-hidden /> {t('aspire.reading')}
      </div>
    );
  if (!host)
    return (
      <Empty icon={<Layers size={28} />} title={t('aspire.noAppHost')}>
        {t('aspire.noAppHostHint')}
      </Empty>
    );

  const stop = () => {
    useRun.getState().stop(tabId);
    useDebug.getState().stop(tabId);
  };
  const ordered = startOrder(host.model.resources);
  const processes = running ? (state?.processes ?? {}) : {};

  return (
    <div className={`aspire-panel${narrow ? ' narrow' : ''}`}>
      <div className="aspire-toolbar" role="toolbar" aria-label={t('aspire.title')}>
        {appHosts.length > 1 ? (
          <Select
            className="aspire-host"
            aria-label={t('aspire.appHost')}
            value={host.project}
            options={appHosts.map((h) => ({ value: h.project, label: h.name }))}
            onChange={(value) => store.select(tabId, value)}
          />
        ) : (
          <span className="aspire-host-name" title={host.project}>
            <Layers size={14} aria-hidden /> {host.name}
          </span>
        )}
        <Phase run={run} />
        <span className="grow" />
        {running || busy ? (
          <button
            type="button"
            className="icon-btn"
            aria-label={t('aspire.stop')}
            data-tip={t('aspire.stop')}
            onClick={stop}
          >
            <Square size={14} />
          </button>
        ) : (
          <>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('aspire.run')}
              data-tip={t('aspire.runTip')}
              disabled={debugging}
              onClick={() => void store.start(tabId, host.project, false)}
            >
              <Play size={15} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('aspire.debug')}
              data-tip={t('aspire.debugTip')}
              disabled={debugging}
              onClick={() => void store.start(tabId, host.project, true)}
            >
              <Bug size={15} />
            </button>
          </>
        )}
        <button
          type="button"
          className={`btn small aspire-dashboard${run?.dashboard && running ? ' ready' : ''}`}
          disabled={!run?.dashboard || !running}
          data-tip={t('aspire.dashboardTip')}
          onClick={() => run?.dashboard && void backend.openUrl(run.dashboard)}
        >
          <ExternalLink size={13} aria-hidden /> {t('aspire.dashboard')}
        </button>
        {host.file && (
          <button
            type="button"
            className="icon-btn"
            aria-label={t('aspire.openCode')}
            data-tip={t('aspire.openCode')}
            onClick={() => useEditors.getState().open(tabId, host.file!, { pin: true })}
          >
            <Code2 size={15} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={t('aspire.refresh')}
          data-tip={t('aspire.refresh')}
          disabled={state?.loading}
          onClick={() => void store.discover(tabId, true)}
        >
          {state?.loading ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
        </button>
      </div>
      {run?.noContainerRuntime && running && (
        <p className="aspire-warning" role="alert">
          <TriangleAlert size={14} aria-hidden /> {t('aspire.noContainerRuntime')}
        </p>
      )}
      {!host.file ? (
        <p className="faint aspire-note">{t('aspire.noModel')}</p>
      ) : !ordered.length ? (
        <p className="faint aspire-note">{t('aspire.noResources')}</p>
      ) : (
        <ul className="aspire-resources" aria-label={t('aspire.resources')}>
          {ordered.map((resource, index) => (
            <ResourceRow
              key={resource.name}
              tabId={tabId}
              host={host}
              resource={resource}
              index={index}
              running={running}
              debugging={debugging}
              processes={processes[resource.name]}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function Phase({ run }: { run: AppHostRun | null }) {
  const t = useT();
  const phase = run?.phase ?? 'stopped';
  return (
    <span className={`aspire-phase phase-${phase}`} role="status">
      <span className="aspire-dot" aria-hidden />
      {t(`aspire.phases.${phase}`)}
      {run?.version && <span className="faint"> · {run.version.split('+')[0]}</span>}
    </span>
  );
}

interface RowProps {
  tabId: string;
  host: AppHost;
  resource: AspireResource;
  index: number;
  running: boolean;
  debugging: boolean;
  processes: ProcessInfo[] | undefined;
}

/** React tip: `memo` keeps the rows still while the polling updates another one. */
const ResourceRow = memo(function ResourceRow({
  tabId,
  host,
  resource,
  index,
  running,
  debugging,
  processes,
}: RowProps) {
  const t = useT();
  const Icon = ICONS[resource.kind];
  const project = host.projects[resource.name];
  const urls = host.urls[resource.name] ?? [];
  const live = !!processes?.length;
  const state = !running || resource.kind !== 'project' ? null : live ? 'up' : 'waiting';
  const kindLabel =
    resource.tech && resource.kind !== 'database'
      ? resource.tech
      : t(`aspire.kinds.${resource.kind}`);
  const detail = resource.image ?? resource.folder ?? (project ? project : undefined);
  const store = useAspire.getState();

  return (
    <li
      className={`aspire-resource kind-${resource.kind}${resource.parent ? ' child' : ''}${state ? ` state-${state}` : ''}`}
      style={{ '--i': Math.min(index, 12) } as CSSProperties}
    >
      <span className="aspire-resource-icon" aria-hidden>
        <Icon size={15} />
        {state && <span className="aspire-dot" />}
      </span>
      <div className="aspire-resource-main">
        <div className="aspire-resource-title">
          <button
            type="button"
            className="aspire-resource-name"
            data-tip={t('aspire.reveal', { line: resource.line })}
            onClick={() => store.reveal(tabId, resource)}
          >
            {resource.name}
          </button>
          <span className="aspire-kind">{kindLabel}</span>
          {resource.replicas && resource.replicas > 1 && (
            <span className="aspire-badge">×{resource.replicas}</span>
          )}
          {resource.persistent && (
            <span className="aspire-badge" data-tip={t('aspire.persistentTip')}>
              {t('aspire.persistent')}
            </span>
          )}
          {resource.external && (
            <span className="aspire-badge" data-tip={t('aspire.externalTip')}>
              {t('aspire.external')}
            </span>
          )}
          {live && (
            <span className="aspire-badge pid">PID {processes!.map((p) => p.pid).join(', ')}</span>
          )}
        </div>
        {detail && <div className="aspire-resource-detail faint">{detail}</div>}
        {(resource.references.length > 0 || resource.waitsFor.length > 0) && (
          <div className="aspire-links faint">
            {resource.references.length > 0 && (
              <span>
                {t('aspire.references')} <strong>{resource.references.join(', ')}</strong>
              </span>
            )}
            {resource.waitsFor.length > 0 && (
              <span>
                {t('aspire.waitsFor')} <strong>{resource.waitsFor.join(', ')}</strong>
              </span>
            )}
          </div>
        )}
      </div>
      <div className="aspire-resource-actions">
        {running && urls[0] && (
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('aspire.openUrl', { url: urls[0] })}
            data-tip={urls[0]}
            onClick={() => void backend.openUrl(urls[0])}
          >
            <Globe size={14} />
          </button>
        )}
        {project && (
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('aspire.openProject')}
            data-tip={t('aspire.openProject')}
            onClick={() => useEditors.getState().open(tabId, project, { pin: true })}
          >
            <FileCode2 size={14} />
          </button>
        )}
        {project && running && (
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('aspire.attach', { name: resource.name })}
            data-tip={t(debugging ? 'aspire.debugBusy' : 'aspire.attachTip')}
            disabled={!live || debugging}
            onClick={() => void store.attach(tabId, resource.name)}
          >
            <Bug size={14} />
          </button>
        )}
      </div>
    </li>
  );
});
