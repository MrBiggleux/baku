// View of one terminal (xterm.js), loaded with the first terminal (`React.lazy` in
// TerminalPanel.tsx). The xterm.js instance itself lives in sessions.ts and survives the view.
import { ClipboardPaste, Copy, Eraser, TextSelect, X } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { useT } from '../../i18n';
import { isMenuKey, openMenu, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { useTerminals } from '../../store/terminal';
import { attach, copy, fit, paste, sessionOf } from './sessions';

const entryOf = (key: string) =>
  Object.values(useTerminals.getState().tabs)
    .flatMap((tab) => tab.list)
    .find((e) => e.key === key);

export default function TerminalView({ entryKey }: { entryKey: string }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);

  // React tip: `useLayoutEffect` attaches the terminal before the browser paints, so the view
  // never flashes empty when switching sub-tabs.
  useLayoutEffect(() => {
    const entry = entryOf(entryKey);
    const container = ref.current;
    if (!entry || !container) return;
    const isNew = !sessionOf(entryKey);
    const detach = attach(entry, container);
    const session = sessionOf(entryKey)!;
    // A new terminal takes the focus, to type at once (and after a sub-tab click).
    if (
      isNew ||
      container.contains(document.activeElement) ||
      document.activeElement === document.body
    )
      session.term.focus();
    // Fitted on every size change of the view (zone resized, window, panel shown again), once
    // per frame at most.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fit(session));
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      detach();
    };
  }, [entryKey]);

  const menu = (): MenuItem[] => {
    const session = sessionOf(entryKey);
    if (!session) return [];
    const { term } = session;
    const entry = entryOf(entryKey);
    return [
      {
        label: t('terminal.copy'),
        icon: <Copy size={14} />,
        shortcut: 'terminalCopy',
        disabled: !term.hasSelection(),
        onClick: () => copy(term),
      },
      {
        label: t('terminal.paste'),
        icon: <ClipboardPaste size={14} />,
        shortcut: 'terminalPaste',
        onClick: () => void paste(term),
      },
      {
        label: t('terminal.selectAll'),
        icon: <TextSelect size={14} />,
        onClick: () => term.selectAll(),
      },
      '-',
      { label: t('terminal.clear'), icon: <Eraser size={14} />, onClick: () => term.clear() },
      entry && {
        label: t('terminal.close'),
        icon: <X size={14} />,
        onClick: () => useTerminals.getState().close(entry.tabId, entry.key),
      },
    ];
  };

  return (
    <div
      ref={ref}
      className="terminal-view"
      onContextMenu={(e) => openMenu(e, menu())}
      // Shift+F10 / Menu key: the terminal's menu with the keyboard.
      onKeyDownCapture={(e) => {
        if (!isMenuKey(e)) return;
        e.preventDefault();
        e.stopPropagation();
        openMenuFrom(e.currentTarget, menu());
      }}
    />
  );
}
