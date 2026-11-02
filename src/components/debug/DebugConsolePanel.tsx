// Debug console (issue #42): the debug adapter's messages, the logpoints, the exceptions, and
// expressions evaluated in the selected frame (the field at the bottom: Enter evaluates, ↑ / ↓
// go through the history). The program's own output is in its "Debug" channel of the Output
// panel. Lines are virtualised (5 000 kept).
import { useVirtualizer } from '@tanstack/react-virtual';
import { Eraser, SquareChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { useDebug, useDebugConsole, useDebugSession } from '../../store/debug';
import { useActiveTab } from '../../store/workspace';
import { Empty } from '../ui';
import '../../styles/debug.css';

/** Expressions typed, most recent last (kept for this run of Baku). */
const history: string[] = [];

export function DebugConsolePanel() {
  const t = useT();
  const tab = useActiveTab();
  const lines = useDebugConsole(tab.id);
  const session = useDebugSession(tab.id);
  const [draft, setDraft] = useState('');
  const [back, setBack] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  // TanStack Virtual, as the other lists: its functions are read at each render (no memo).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 20,
    overscan: 12,
  });

  // New lines: the end stays in view.
  useEffect(() => {
    if (lines.length) virtualizer.scrollToIndex(lines.length - 1, { align: 'end' });
  }, [lines.length, virtualizer]);

  const evaluate = () => {
    const text = draft.trim();
    if (!text) return;
    if (history.at(-1) !== text) history.push(text);
    setBack(0);
    setDraft('');
    void useDebug.getState().consoleEvaluate(tab.id, text);
  };

  return (
    <div className="debug-panel debug-console">
      <div className="debug-panel-toolbar">
        <span className="faint">
          {session ? `${session.target} · ${session.name}` : t('debug.console.idle')}
        </span>
        <span className="grow" />
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('debug.console.clear')}
          data-tip={t('debug.console.clear')}
          disabled={!lines.length}
          onClick={() => useDebug.getState().clearConsole(tab.id)}
        >
          <Eraser size={14} />
        </button>
      </div>
      {lines.length ? (
        <div
          ref={scroller}
          className="console-lines"
          role="log"
          aria-label={t('dock.panels.debugConsole')}
          tabIndex={0}
        >
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((item) => {
              const line = lines[item.index];
              return (
                <div
                  key={line.id}
                  ref={virtualizer.measureElement}
                  data-index={item.index}
                  className={`console-line console-${line.kind}`}
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  {line.kind === 'input' ? `› ${line.text}` : line.text.replace(/\n$/, '')}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <Empty icon={<SquareChevronRight size={28} />} title={t('debug.console.empty')}>
          <p className="faint">{t('debug.console.emptyHint')}</p>
        </Empty>
      )}
      <input
        className="input debug-input console-input"
        placeholder={t(
          session?.status === 'stopped' ? 'debug.console.placeholder' : 'debug.console.notPaused',
        )}
        aria-label={t('debug.console.evaluate')}
        value={draft}
        disabled={!session}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            evaluate();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            const next = Math.max(
              0,
              Math.min(history.length, back + (e.key === 'ArrowUp' ? 1 : -1)),
            );
            if (next === back) return;
            e.preventDefault();
            setBack(next);
            setDraft(next ? history[history.length - next] : '');
          }
        }}
      />
    </div>
  );
}
