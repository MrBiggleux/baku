// Library manager (ADR 0019, E-M3): without a search, the installed libraries and those of the
// active sketch's core (Wire, SPI…); with one, the libraries of the index that match (installed
// ones first). Each row installs, updates or removes its library as a task of the tab, includes
// it in the active sketch source, and copies one of its examples into the workspace as a new
// sketch. Loaded with `React.lazy` when the panel is first shown.
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  BookOpen,
  Download,
  ExternalLink,
  FileCode2,
  Import,
  LibraryBig,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { useT, type Translate } from '../../i18n';
import { backend } from '../../lib/backend';
import type { ArduinoLibrary, CoreAction } from '../../lib/boards/backend';
import { exampleLabel, isRemovable, isUpdatable } from '../../lib/boards/libraries';
import { openMenu, openMenuBelow, type MenuItem } from '../../lib/contextMenu';
import { activeSketch, fqbnOf, useBoards, useBoardsChoice, useTabBoards } from '../../store/boards';
import { useLibraries, useTabLibraries } from '../../store/libraries';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import type { PanelProps } from '../dock/panels';
import { Empty } from '../ui';
import '../../styles/boards.css';

const ROW_HEIGHT = 62;
/** Typing pauses this long before the index is searched. */
const SEARCH_DELAY = 300;
/** Versions offered by "Install another version" (the newest ones). */
const MAX_VERSIONS = 12;

export default function LibrariesPanel({ zone }: PanelProps) {
  const t = useT();
  const tab = useActiveTab();
  if (!tab.workspace) return <Empty icon={<LibraryBig size={28} />} title={t('boards.noSketch')} />;
  // React tip: `key` gives each main tab its own list and scroll position.
  return (
    <LibrariesView
      key={tab.id}
      tabId={tab.id}
      workspace={tab.workspace.path}
      narrow={zone === 'left' || zone === 'right'}
    />
  );
}

function LibrariesView({
  tabId,
  workspace,
  narrow,
}: {
  tabId: string;
  workspace: string;
  narrow: boolean;
}) {
  const t = useT();
  const boards = useTabBoards(tabId);
  const choice = useBoardsChoice(workspace);
  const state = useTabLibraries(tabId);
  const [refreshing, setRefreshing] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const installed = boards.status?.installed ?? false;
  const fqbn = fqbnOf(activeSketch(boards, choice), choice);
  const store = useLibraries.getState();

  useEffect(() => {
    void useBoards.getState().load(tabId);
  }, [tabId]);
  // The installed list depends on the board (its core's libraries): read again when it changes.
  useEffect(() => {
    if (installed && !useLibraries.getState().tabs[tabId]?.query.trim())
      void useLibraries.getState().load(tabId, true);
  }, [tabId, installed, fqbn]);
  // React tip: the effect's cleanup cancels the previous timer, so only the last keystroke
  // searches (a debounce without a library).
  useEffect(() => {
    if (!installed) return;
    const timer = setTimeout(() => void useLibraries.getState().load(tabId), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [tabId, installed, state.query]);

  const rows = state.libraries;
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  async function refresh() {
    setRefreshing(true);
    try {
      await backend.boards.updateIndex();
    } catch (error) {
      notify.error(t('boards.libraries.loadFailed'), error);
    } finally {
      setRefreshing(false);
    }
    await useLibraries.getState().load(tabId, true);
  }

  const searching = !!state.query.trim();
  return (
    <div className={`boards-panel${narrow ? ' narrow' : ''}`}>
      <div className="boards-panel-toolbar" role="toolbar" aria-label={t('boards.libraries.title')}>
        <input
          className="input boards-panel-filter"
          type="search"
          aria-label={t('boards.libraries.search')}
          placeholder={t('boards.libraries.search')}
          value={state.query}
          disabled={!installed}
          onChange={(e) => store.setQuery(tabId, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void store.load(tabId, true);
          }}
        />
        <span className="grow" />
        <button
          type="button"
          className="icon-btn"
          aria-label={t('boards.libraries.refresh')}
          data-tip={t('boards.libraries.refresh')}
          disabled={!installed || refreshing}
          onClick={() => void refresh()}
        >
          {refreshing || state.loading ? (
            <Loader2 size={15} className="spin" />
          ) : (
            <RefreshCw size={15} />
          )}
        </button>
      </div>
      {!installed ? (
        <Empty icon={<LibraryBig size={28} />} title={t('boards.libraries.noCli')}>
          <button
            type="button"
            className="btn"
            disabled={!!boards.installing}
            onClick={() => void useBoards.getState().install(tabId)}
          >
            {boards.installing ? t('boards.installing') : t('boards.installCli')}
          </button>
        </Empty>
      ) : !rows.length ? (
        <Empty
          icon={<LibraryBig size={28} />}
          title={
            state.loading || state.shown === null
              ? t('boards.libraries.loading')
              : searching
                ? t('boards.libraries.empty')
                : t('boards.libraries.emptyInstalled')
          }
        />
      ) : (
        <div className="boards-panel-scroll" ref={scroller} aria-busy={state.loading}>
          <div
            className="boards-panel-list"
            role="list"
            aria-label={t('boards.libraries.title')}
            style={{ height: virtualizer.getTotalSize() }}
          >
            {virtualizer.getVirtualItems().map((item) => {
              const library = rows[item.index];
              return (
                <LibraryRow
                  key={library.name}
                  library={library}
                  busy={state.busy}
                  top={item.start}
                  tabId={tabId}
                />
              );
            })}
          </div>
        </div>
      )}
      {!searching && <p className="boards-panel-hint faint">{t('boards.libraries.hint')}</p>}
    </div>
  );
}

/** The examples of a library: each one copied as a new sketch of the workspace. */
function examplesMenu(tabId: string, library: ArduinoLibrary): MenuItem[] {
  return library.examples.map((path) => ({
    label: exampleLabel(path),
    icon: <FileCode2 size={14} />,
    onClick: () => void useLibraries.getState().openExample(tabId, path),
  }));
}

/** Everything a library offers: examples, versions, update, removal, website. */
function libraryMenu(
  t: Translate,
  tabId: string,
  library: ArduinoLibrary,
  disabled: boolean,
): MenuItem[] {
  const store = useLibraries.getState();
  const run = (action: CoreAction, version?: string) =>
    void store.run(tabId, action, library, version);
  const versions = (library.availableVersions ?? []).slice(-MAX_VERSIONS).reverse();
  return [
    `#${library.name}`,
    !!library.installedVersion && {
      label: t('boards.libraries.include'),
      icon: <Import size={14} />,
      onClick: () => void store.include(tabId, library),
    },
    library.examples.length > 0 && {
      label: t('boards.libraries.examples'),
      icon: <BookOpen size={14} />,
      children: examplesMenu(tabId, library),
    },
    '-',
    !library.installedVersion && {
      label: t('boards.libraries.install'),
      icon: <Download size={14} />,
      disabled,
      onClick: () => run('install'),
    },
    isUpdatable(library) && {
      label: t('boards.libraries.upgrade', { version: library.latestVersion ?? '' }),
      icon: <Download size={14} />,
      disabled,
      onClick: () => run('upgrade'),
    },
    versions.length > 1 && {
      label: t('boards.libraries.installVersion'),
      disabled,
      children: versions.map((version) => ({
        label: version,
        disabled: version === library.installedVersion,
        onClick: () => run('install', version),
      })),
    },
    isRemovable(library) && {
      label: t('boards.libraries.remove'),
      icon: <Trash2 size={14} />,
      danger: true,
      disabled,
      onClick: () => run('remove'),
    },
    !!library.website && '-',
    !!library.website && {
      label: t('boards.libraries.website'),
      icon: <ExternalLink size={14} />,
      onClick: () => void backend.openUrl(library.website),
    },
  ];
}

/** A library: name and version, author, description; its main actions and a menu. */
const LibraryRow = memo(function LibraryRow({
  library,
  busy,
  top,
  tabId,
}: {
  library: ArduinoLibrary;
  /** Name of the library an operation runs on (none: `null`). */
  busy: string | null;
  top: number;
  tabId: string;
}) {
  const t = useT();
  const mine = busy === library.name;
  const disabled = busy !== null;
  const store = useLibraries.getState();
  const builtIn = !!library.installedVersion && !isRemovable(library);
  const menu = () => libraryMenu(t, tabId, library, disabled);
  return (
    <div
      className={`boards-core boards-library${library.installedVersion ? ' installed' : ''}`}
      role="listitem"
      style={{ transform: `translateY(${top}px)` }}
      onContextMenu={(e) => openMenu(e, menu())}
    >
      <div className="boards-core-main">
        <div className="boards-core-title ellipsis">
          <span className="boards-core-name">{library.name}</span>
          {builtIn && <span className="boards-library-badge">{t('boards.libraries.builtIn')}</span>}
        </div>
        <div className="boards-core-meta ellipsis faint">
          {library.author ? `${t('boards.libraries.by', { author: library.author })} · ` : ''}
          {library.installedVersion
            ? t('boards.libraries.installed', { version: library.installedVersion })
            : t('boards.libraries.available', { version: library.latestVersion ?? '' })}
          {isUpdatable(library)
            ? ` · ${t('boards.libraries.updateAvailable', { version: library.latestVersion ?? '' })}`
            : ''}
        </div>
        {library.sentence && (
          <div className="boards-core-boards ellipsis faint" title={library.sentence}>
            {library.sentence}
          </div>
        )}
      </div>
      <div className="boards-core-actions">
        {mine ? (
          <Loader2 size={15} className="spin" aria-hidden />
        ) : library.installedVersion ? (
          <>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('boards.libraries.include')}
              data-tip={t('boards.libraries.include')}
              onClick={() => void store.include(tabId, library)}
            >
              <Import size={15} />
            </button>
            {library.examples.length > 0 && (
              <button
                type="button"
                className="icon-btn"
                aria-label={t('boards.libraries.examples')}
                data-tip={t('boards.libraries.examples')}
                aria-haspopup="menu"
                onClick={(e) =>
                  openMenuBelow(e.currentTarget, examplesMenu(tabId, library), e.detail === 0)
                }
              >
                <BookOpen size={15} />
              </button>
            )}
            {isUpdatable(library) && (
              <button
                type="button"
                className="icon-btn"
                aria-label={t('boards.libraries.upgrade', { version: library.latestVersion ?? '' })}
                data-tip={t('boards.libraries.upgrade', { version: library.latestVersion ?? '' })}
                disabled={disabled}
                onClick={() => void store.run(tabId, 'upgrade', library)}
              >
                <Download size={15} />
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            className="btn small"
            disabled={disabled}
            onClick={() => void store.run(tabId, 'install', library)}
          >
            {t('boards.libraries.install')}
          </button>
        )}
        {!mine && (
          <button
            type="button"
            className="icon-btn"
            aria-label={t('boards.libraries.actions', { name: library.name })}
            data-tip={t('boards.libraries.actions', { name: library.name })}
            aria-haspopup="menu"
            onClick={(e) => openMenuBelow(e.currentTarget, menu(), e.detail === 0)}
          >
            <MoreHorizontal size={15} />
          </button>
        )}
      </div>
    </div>
  );
});
