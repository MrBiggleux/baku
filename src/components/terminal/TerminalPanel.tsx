// Terminal panel: the terminals of the active main tab in sub-tabs, a shell picker and the
// default shell. This part is light (it is mounted with the bottom group at start-up); the
// xterm.js view is loaded with the first terminal (`React.lazy`), never at start-up.
//
// Issue #73: a sub-tab shows a group of split terminals side by side (the focused one is the
// active terminal), a find bar searches the active one's buffer, and the default shell can be
// set for the workspace as well as for every one.
import { Check, ChevronDown, Columns2, Plus, Search, SquareTerminal, X } from 'lucide-react';
import { lazy, memo, Suspense, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import { useT } from '../../i18n';
import { openMenu, openMenuBelow, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { withShortcut } from '../../lib/shortcuts';
import { useSettings } from '../../store/settings';
import {
  newTerminal,
  splitTerminal,
  useTabTerminals,
  useTerminals,
  type TerminalEntry,
} from '../../store/terminal';
import { useWorkspace } from '../../store/workspace';
import { Empty, Keys, Spinner } from '../ui';
import '../../styles/terminal.css';

// React tip: `lazy` + `Suspense` load the xterm.js view (and its styles) on first use only.
const TerminalView = lazy(() => import('./TerminalView'));
const TerminalFind = lazy(() => import('./TerminalFind'));

/** Menu of the shells: a new terminal with one of them, and the default shells. */
async function shellMenu(t: ReturnType<typeof useT>, tabId: string): Promise<MenuItem[]> {
  const terminals = useTerminals.getState();
  const shells = await terminals.loadShells();
  const current = useSettings.getState().defaultShell;
  const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  const own = workspace ? (terminals.workspaceShells[workspace.path] ?? '') : '';
  const auto = shells.find((s) => s.isDefault);
  const check = (on: boolean) => (on ? <Check size={14} /> : undefined);
  return [
    `#${t('terminal.newIn')}`,
    ...shells.map((shell): MenuItem => ({
      label: shell.name,
      icon: <SquareTerminal size={14} />,
      onClick: () => void useTerminals.getState().create(tabId, shell.id),
    })),
    '-',
    workspace && {
      label: t('terminal.workspaceShell'),
      children: [
        {
          label: t('terminal.sameAsSetting'),
          icon: check(!own),
          onClick: () => useTerminals.getState().setWorkspaceShell(workspace.path, ''),
        },
        ...shells.map((shell): MenuItem => ({
          label: shell.name,
          icon: check(own === shell.id),
          onClick: () => useTerminals.getState().setWorkspaceShell(workspace.path, shell.id),
        })),
      ],
    },
    {
      label: t('terminal.defaultShell'),
      children: [
        {
          label: auto ? t('terminal.autoShell', { shell: auto.name }) : t('terminal.auto'),
          icon: check(!current),
          onClick: () => useSettings.getState().set({ defaultShell: '' }),
        },
        ...shells.map((shell): MenuItem => ({
          label: shell.name,
          icon: check(current === shell.id),
          onClick: () => useSettings.getState().set({ defaultShell: shell.id }),
        })),
      ],
    },
  ];
}

/** Sub-tabs: one per group of split terminals, in the order of their first terminal. */
function groupsOf(list: readonly TerminalEntry[]): TerminalEntry[][] {
  const groups = new Map<string, TerminalEntry[]>();
  for (const entry of list) groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry]);
  return [...groups.values()];
}

export function TerminalPanel() {
  const t = useT();
  // React tip: narrow selectors: only the active tab id, and this tab's terminals.
  const tabId = useWorkspace((s) => s.activeId);
  const { list, active } = useTabTerminals(tabId);
  const finding = useTerminals((s) => s.finding);
  const strip = useRef<HTMLDivElement>(null);
  const current = list.find((e) => e.key === active);
  const groups = groupsOf(list);
  const panes = current ? list.filter((e) => e.group === current.group) : [];

  const openShells = async (button: HTMLElement, keyboard: boolean) =>
    openMenuBelow(button, await shellMenu(t, tabId), keyboard);

  // Keyboard: arrows move between sub-tabs (roving focus), Delete closes one.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>, group: TerminalEntry[], index: number) => {
    const focusTab = (i: number) => {
      const items = strip.current?.querySelectorAll<HTMLElement>('[role="tab"]');
      const next = items?.[(i + groups.length) % groups.length];
      next?.focus();
      next?.click();
    };
    if (e.key === 'ArrowRight') focusTab(index + 1);
    else if (e.key === 'ArrowLeft') focusTab(index - 1);
    else if (e.key === 'Delete')
      for (const entry of group) useTerminals.getState().close(tabId, entry.key);
    else return;
    e.preventDefault();
  };

  return (
    <div className="terminal-panel">
      <div className="terminal-toolbar">
        <div ref={strip} className="terminal-tabs" role="tablist" aria-label={t('terminal.tabs')}>
          {groups.map((group, index) => (
            <TerminalTab
              key={group[0].group}
              group={group}
              active={!!current && group[0].group === current.group}
              closeLabel={t('terminal.close')}
              endedLabel={t('terminal.ended')}
              onKeyDown={(e) => onKeyDown(e, group, index)}
            />
          ))}
        </div>
        <button
          type="button"
          className="icon-btn small"
          aria-label={withShortcut(t('terminal.new'), 'newTerminal', t)}
          data-tip={withShortcut(t('terminal.new'), 'newTerminal', t)}
          onClick={() => void newTerminal()}
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={withShortcut(t('terminal.split'), 'terminalSplit', t)}
          data-tip={withShortcut(t('terminal.split'), 'terminalSplit', t)}
          disabled={!current}
          onClick={() => void splitTerminal()}
        >
          <Columns2 size={14} />
        </button>
        <button
          type="button"
          className={`icon-btn small${finding ? ' active' : ''}`}
          aria-label={withShortcut(t('terminal.find'), 'terminalFind', t)}
          aria-pressed={finding}
          data-tip={withShortcut(t('terminal.find'), 'terminalFind', t)}
          disabled={!current}
          onClick={() => useTerminals.getState().setFinding(!finding)}
        >
          <Search size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('terminal.chooseShell')}
          aria-haspopup="menu"
          data-tip={t('terminal.chooseShell')}
          onClick={(e) => void openShells(e.currentTarget, e.detail === 0)}
        >
          <ChevronDown size={14} />
        </button>
      </div>
      {current && finding && (
        <Suspense fallback={null}>
          <TerminalFind entryKey={current.key} />
        </Suspense>
      )}
      <div className="terminal-body">
        {current ? (
          <Suspense
            fallback={
              <div className="terminal-loading">
                <Spinner />
              </div>
            }
          >
            <div className="terminal-split">
              {panes.map((entry) => (
                <div
                  key={entry.key}
                  className={`terminal-pane${entry.key === active ? ' active' : ''}`}
                  // The pane clicked or focused becomes the active terminal (find, split).
                  onFocusCapture={() => {
                    if (entry.key !== active) useTerminals.getState().activate(tabId, entry.key);
                  }}
                >
                  {panes.length > 1 && (
                    <div className="terminal-pane-head">
                      <SquareTerminal size={12} aria-hidden />
                      <span className="ellipsis">{entry.name}</span>
                      <button
                        type="button"
                        className="icon-btn small"
                        aria-label={`${t('terminal.close')} · ${entry.name}`}
                        onClick={() => useTerminals.getState().close(tabId, entry.key)}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )}
                  {/* React tip: `key` gives each terminal its own view (attached to its xterm.js). */}
                  <TerminalView key={entry.key} entryKey={entry.key} />
                </div>
              ))}
            </div>
          </Suspense>
        ) : (
          <Empty icon={<SquareTerminal size={28} />} title={t('terminal.empty')}>
            <p className="faint">{t('terminal.emptyHint')}</p>
            <button type="button" className="btn small" onClick={() => void newTerminal()}>
              <Plus size={14} />
              {t('terminal.new')}
              <Keys id="newTerminal" />
            </button>
          </Empty>
        )}
      </div>
    </div>
  );
}

interface TabProps {
  /** The terminals of the sub-tab (several when split). */
  group: TerminalEntry[];
  active: boolean;
  closeLabel: string;
  endedLabel: string;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}

// React tip: `memo`: a sub-tab re-renders only when its own terminals or its state change.
const TerminalTab = memo(function TerminalTab({
  group,
  active,
  closeLabel,
  endedLabel,
  onKeyDown,
}: TabProps) {
  const [first] = group;
  const close = () => {
    for (const entry of group) useTerminals.getState().close(entry.tabId, entry.key);
  };
  const menu: MenuItem[] = [{ label: closeLabel, icon: <X size={14} />, onClick: close }];
  const exited = group.every((e) => e.exited);
  return (
    <div
      role="tab"
      tabIndex={active ? 0 : -1}
      aria-selected={active}
      className={`terminal-tab${active ? ' active' : ''}${exited ? ' exited' : ''}`}
      title={first.cwd || undefined}
      onClick={() => {
        if (!active) useTerminals.getState().activate(first.tabId, first.key);
      }}
      onAuxClick={(e: MouseEvent) => {
        if (e.button === 1) close();
      }}
      onKeyDown={(e) => {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          openMenuFrom(e.currentTarget, menu);
        } else onKeyDown(e);
      }}
      onContextMenu={(e) => openMenu(e, menu)}
    >
      {group.length > 1 ? (
        <Columns2 size={13} className="terminal-tab-icon" aria-hidden />
      ) : (
        <SquareTerminal size={13} className="terminal-tab-icon" aria-hidden />
      )}
      <span className="ellipsis">{group.map((e) => e.name).join(' | ')}</span>
      {exited && <span className="terminal-tab-ended">({endedLabel})</span>}
      <button
        type="button"
        className="terminal-tab-close"
        tabIndex={-1}
        aria-label={closeLabel}
        onClick={(e) => {
          e.stopPropagation();
          close();
        }}
      >
        <X size={12} />
      </button>
    </div>
  );
});
