// Boards manager (ADR 0019, E-M1): the cores of the package indexes (installed ones first,
// then by name), filtered by name, id, maintainer or board; each row installs, updates or
// removes its core as a task of the tab (output in the Output panel), the toolbar downloads
// the indexes again. Third-party cores come from the additional URLs of the settings. Loaded
// with `React.lazy` when the panel is first shown.
import { useVirtualizer } from '@tanstack/react-virtual';
import { Cpu, Download, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import type { ArduinoCore, CoreAction } from '../../lib/boards/backend';
import { useBoards, useTabBoards } from '../../store/boards';
import { useActiveTab } from '../../store/workspace';
import type { PanelProps } from '../dock/panels';
import { Empty } from '../ui';
import '../../styles/boards.css';

const ROW_HEIGHT = 58;

/** Cores whose name, id, maintainer or boards contain the query (case and accents aside). */
export function filterCores(cores: readonly ArduinoCore[], query: string): ArduinoCore[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...cores];
  return cores.filter((c) =>
    [c.name, c.id, c.maintainer, ...c.boards].some((text) => text.toLowerCase().includes(q)),
  );
}

export default function BoardsPanel({ zone }: PanelProps) {
  const t = useT();
  const tab = useActiveTab();
  if (!tab.workspace) return <Empty icon={<Cpu size={28} />} title={t('boards.noSketch')} />;
  // React tip: `key` gives each main tab its own filter and scroll position.
  return <CoresView key={tab.id} tabId={tab.id} narrow={zone === 'left' || zone === 'right'} />;
}

function CoresView({ tabId, narrow }: { tabId: string; narrow: boolean }) {
  const t = useT();
  const state = useTabBoards(tabId);
  const [query, setQuery] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const installed = state.status?.installed ?? false;
  useEffect(() => {
    void useBoards.getState().load(tabId);
  }, [tabId]);
  useEffect(() => {
    if (installed) void useBoards.getState().loadCores(tabId);
  }, [tabId, installed]);
  const rows = filterCores(state.cores, query);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });
  const store = useBoards.getState();

  return (
    <div className={`boards-panel${narrow ? ' narrow' : ''}`}>
      <div className="boards-panel-toolbar" role="toolbar" aria-label={t('boards.manager.title')}>
        <input
          className="input boards-panel-filter"
          type="search"
          aria-label={t('boards.manager.filter')}
          placeholder={t('boards.manager.filter')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="grow" />
        <button
          type="button"
          className="icon-btn"
          aria-label={t('boards.manager.refresh')}
          data-tip={t('boards.manager.refresh')}
          disabled={!installed || state.coresLoading}
          onClick={() => void store.updateIndex(tabId)}
        >
          {state.coresLoading ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
        </button>
      </div>
      {!installed ? (
        <Empty icon={<Cpu size={28} />} title={t('boards.manager.noCli')}>
          <button
            type="button"
            className="btn"
            disabled={!!state.installing}
            onClick={() => void store.install(tabId)}
          >
            {state.installing ? t('boards.installing') : t('boards.installCli')}
          </button>
        </Empty>
      ) : !state.cores.length ? (
        <Empty
          icon={<Cpu size={28} />}
          title={state.coresLoading ? t('boards.manager.loading') : t('boards.manager.empty')}
        />
      ) : !rows.length ? (
        <Empty icon={<Cpu size={28} />} title={t('boards.manager.empty')} />
      ) : (
        <div className="boards-panel-scroll" ref={scroller}>
          <div
            className="boards-panel-list"
            role="list"
            style={{ height: virtualizer.getTotalSize() }}
          >
            {virtualizer.getVirtualItems().map((item) => {
              const core = rows[item.index];
              return (
                <CoreRow
                  key={core.id}
                  core={core}
                  busy={state.coreBusy}
                  top={item.start}
                  onAction={(action) => void store.coreAction(tabId, action, core.id)}
                />
              );
            })}
          </div>
        </div>
      )}
      <p className="boards-panel-hint faint">{t('boards.manager.urlsHint')}</p>
    </div>
  );
}

/** A core: name and version, maintainer and boards, its install / update / remove. */
const CoreRow = memo(function CoreRow({
  core,
  busy,
  top,
  onAction,
}: {
  core: ArduinoCore;
  /** Id of the core an operation runs on (none: `null`). */
  busy: string | null;
  top: number;
  onAction: (action: CoreAction) => void;
}) {
  const t = useT();
  const mine = busy === core.id;
  const disabled = busy !== null;
  const updatable =
    !!core.installedVersion && !!core.latestVersion && core.installedVersion !== core.latestVersion;
  return (
    <div
      className={`boards-core${core.installedVersion ? ' installed' : ''}`}
      role="listitem"
      style={{ transform: `translateY(${top}px)` }}
    >
      <div className="boards-core-main">
        <div className="boards-core-title ellipsis">
          <span className="boards-core-name">{core.name || core.id}</span>
          {core.deprecated && (
            <span className="boards-core-deprecated">{t('boards.manager.deprecated')}</span>
          )}
        </div>
        <div className="boards-core-meta ellipsis faint">
          {core.id}
          {core.maintainer ? ` · ${core.maintainer}` : ''}
          {' · '}
          {core.installedVersion
            ? t('boards.manager.installed', { version: core.installedVersion })
            : t('boards.manager.available', { version: core.latestVersion ?? '' })}
        </div>
        {core.boards.length > 0 && (
          <div className="boards-core-boards ellipsis faint" title={core.boards.join(', ')}>
            {t('boards.manager.boards', { boards: core.boards.slice(0, 6).join(', ') })}
            {core.boards.length > 6 ? '…' : ''}
          </div>
        )}
      </div>
      <div className="boards-core-actions">
        {mine ? (
          <Loader2 size={15} className="spin" aria-hidden />
        ) : core.installedVersion ? (
          <>
            {updatable && (
              <button
                type="button"
                className="icon-btn"
                aria-label={t('boards.manager.upgrade', { version: core.latestVersion ?? '' })}
                data-tip={t('boards.manager.upgrade', { version: core.latestVersion ?? '' })}
                disabled={disabled}
                onClick={() => onAction('upgrade')}
              >
                <Download size={15} />
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label={t('boards.manager.remove')}
              data-tip={t('boards.manager.remove')}
              disabled={disabled}
              onClick={() => onAction('remove')}
            >
              <Trash2 size={15} />
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn small"
            disabled={disabled}
            onClick={() => onAction('install')}
          >
            {t('boards.manager.install')}
          </button>
        )}
      </div>
    </div>
  );
});
