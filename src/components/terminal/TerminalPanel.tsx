// Terminal panel: the terminals of the active main tab in sub-tabs, a shell picker and the
// default shell. This part is light (it is mounted with the bottom group at start-up); the
// xterm.js view is loaded with the first terminal (`React.lazy`), never at start-up.
import { Check, ChevronDown, Plus, SquareTerminal, X } from 'lucide-react';
import { lazy, memo, Suspense, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import { useT } from '../../i18n';
import { openMenu, openMenuBelow, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { withShortcut } from '../../lib/shortcuts';
import { useSettings } from '../../store/settings';
import {
  newTerminal,
  useTabTerminals,
  useTerminals,
  type TerminalEntry,
} from '../../store/terminal';
import { useWorkspace } from '../../store/workspace';
import { Empty, Keys, Spinner } from '../ui';
import '../../styles/terminal.css';

// React tip: `lazy` + `Suspense` load the xterm.js view (and its styles) on first use only.
const TerminalView = lazy(() => import('./TerminalView'));

/** Menu of the shells: a new terminal with one of them, and the default shell. */
async function shellMenu(t: ReturnType<typeof useT>, tabId: string): Promise<MenuItem[]> {
  const shells = await useTerminals.getState().loadShells();
  const current = useSettings.getState().defaultShell;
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

export function TerminalPanel() {
  const t = useT();
  // React tip: narrow selectors: only the active tab id, and this tab's terminals.
  const tabId = useWorkspace((s) => s.activeId);
  const { list, active } = useTabTerminals(tabId);
  const strip = useRef<HTMLDivElement>(null);
  const current = list.find((e) => e.key === active);

  const openShells = async (button: HTMLElement, keyboard: boolean) =>
    openMenuBelow(button, await shellMenu(t, tabId), keyboard);

  // Keyboard: arrows move between sub-tabs (roving focus), Delete closes one.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>, entry: TerminalEntry, index: number) => {
    const focusTab = (i: number) => {
      const items = strip.current?.querySelectorAll<HTMLElement>('[role="tab"]');
      const next = items?.[(i + list.length) % list.length];
      next?.focus();
      next?.click();
    };
    if (e.key === 'ArrowRight') focusTab(index + 1);
    else if (e.key === 'ArrowLeft') focusTab(index - 1);
    else if (e.key === 'Delete') useTerminals.getState().close(tabId, entry.key);
    else return;
    e.preventDefault();
  };

  return (
    <div className="terminal-panel">
      <div className="terminal-toolbar">
        <div ref={strip} className="terminal-tabs" role="tablist" aria-label={t('terminal.tabs')}>
          {list.map((entry, index) => (
            <TerminalTab
              key={entry.key}
              entry={entry}
              active={entry.key === active}
              closeLabel={t('terminal.close')}
              endedLabel={t('terminal.ended')}
              onKeyDown={(e) => onKeyDown(e, entry, index)}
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
          aria-label={t('terminal.chooseShell')}
          aria-haspopup="menu"
          data-tip={t('terminal.chooseShell')}
          onClick={(e) => void openShells(e.currentTarget, e.detail === 0)}
        >
          <ChevronDown size={14} />
        </button>
      </div>
      <div className="terminal-body">
        {current ? (
          <Suspense
            fallback={
              <div className="terminal-loading">
                <Spinner />
              </div>
            }
          >
            {/* React tip: `key` gives each terminal its own view (attached to its xterm.js). */}
            <TerminalView key={current.key} entryKey={current.key} />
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
  entry: TerminalEntry;
  active: boolean;
  closeLabel: string;
  endedLabel: string;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}

// React tip: `memo`: a sub-tab re-renders only when its own terminal or its state changes.
const TerminalTab = memo(function TerminalTab({
  entry,
  active,
  closeLabel,
  endedLabel,
  onKeyDown,
}: TabProps) {
  const close = () => useTerminals.getState().close(entry.tabId, entry.key);
  const menu: MenuItem[] = [{ label: closeLabel, icon: <X size={14} />, onClick: close }];
  return (
    <div
      role="tab"
      tabIndex={active ? 0 : -1}
      aria-selected={active}
      className={`terminal-tab${active ? ' active' : ''}${entry.exited ? ' exited' : ''}`}
      title={entry.cwd || undefined}
      onClick={() => useTerminals.getState().activate(entry.tabId, entry.key)}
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
      <SquareTerminal size={13} className="terminal-tab-icon" aria-hidden />
      <span className="ellipsis">{entry.name}</span>
      {entry.exited && <span className="terminal-tab-ended">({endedLabel})</span>}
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
