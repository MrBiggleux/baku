// Debug console (issue #42): the debug adapter's messages, the logpoints, the exceptions, and
// expressions evaluated in the selected frame (the field at the bottom: Enter evaluates, ↑ / ↓
// go through the history). Lines are virtualised (5 000 kept). The program's own output is in
// its "Debug" channel of the Output panel; "Program output" shows that channel here too, in the
// structured log view (issue #57: columns, filters, exceptions, jump to source).
// Live (issue #60): the end is followed until the user scrolls up ("follow" toggle); then the line
// at the top of the screen stays there while lines arrive or the oldest ones are dropped.
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDownToLine, Eraser, ScrollText, SquareChevronRight } from 'lucide-react';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import type { AttachedFolder } from '../../lib/types';
import { DEBUG_CHANNEL, useDebug, useDebugConsole, useDebugSession } from '../../store/debug';
import { useTabOutput } from '../../store/output';
import { useActiveTab } from '../../store/workspace';
import { Empty, Segmented } from '../ui';
import '../../styles/debug.css';

// Structured log view: its own chunk (the Output panel loads the same one).
const LogView = lazy(() => import('../logs/LogView'));

type ConsoleView = 'console' | 'program';

/** The program output of the debug console: the debug channel of the session, structured. */
function ProgramOutput({ tabId }: { tabId: string }) {
  const t = useT();
  const tab = useActiveTab();
  const session = useDebugSession(tabId);
  const { channels } = useTabOutput(tabId);
  const debug = channels.filter((c) => c.kind === 'debug');
  const channel =
    debug.find((c) => session && c.key === `${DEBUG_CHANNEL}:${session.target}`) ?? debug.at(-1);
  if (!channel)
    return (
      <Empty icon={<ScrollText size={28} />} title={t('logs.noProgram')}>
        <p className="faint">{t('debug.console.emptyHint')}</p>
      </Empty>
    );
  return (
    <Suspense fallback={null}>
      <LogView
        key={channel.key}
        tabId={tabId}
        source={{ kind: 'channel', channel }}
        root={tab.workspace?.root ?? ''}
        attached={tab.workspace?.attached ?? NO_FOLDERS}
      />
    </Suspense>
  );
}

const NO_FOLDERS: readonly AttachedFolder[] = [];

/** Expressions typed, most recent last (kept for this run of Baku). */
const history: string[] = [];

export function DebugConsolePanel() {
  const t = useT();
  const tab = useActiveTab();
  const lines = useDebugConsole(tab.id);
  const session = useDebugSession(tab.id);
  const [draft, setDraft] = useState('');
  const [back, setBack] = useState(0);
  const [view, setView] = useState<ConsoleView>('console');
  const scroller = useRef<HTMLDivElement>(null);
  // TanStack Virtual, as the other lists: its functions are read at each render (no memo).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 20,
    overscan: 12,
  });

  const [follow, setFollow] = useState(true);
  // New lines: the end stays in view while followed.
  useEffect(() => {
    if (follow && lines.length) virtualizer.scrollToIndex(lines.length - 1, { align: 'end' });
  }, [follow, lines.length, virtualizer]);
  // Not followed: the line at the top of the screen (by id) stays there when the oldest lines
  // are dropped (5 000 kept). React tip: a layout effect scrolls before the browser paints.
  const anchor = useRef<{ id: number; index: number } | null>(null);
  const remember = () => {
    const top = virtualizer
      .getVirtualItems()
      .find((item) => item.end > (scroller.current?.scrollTop ?? 0));
    anchor.current = top && lines[top.index] ? { id: lines[top.index].id, index: top.index } : null;
  };
  useLayoutEffect(() => {
    const kept = anchor.current;
    if (follow || !kept || lines[kept.index]?.id === kept.id) return;
    let index = Math.min(kept.index, lines.length - 1);
    while (index >= 0 && lines[index].id !== kept.id) index--;
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'start' });
    anchor.current = index >= 0 ? { id: kept.id, index } : null;
  }, [lines, follow, virtualizer]);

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
        <Segmented<ConsoleView>
          value={view}
          onChange={setView}
          aria-label={t('logs.views')}
          options={[
            { value: 'console', label: t('logs.console') },
            { value: 'program', label: t('logs.programOutput') },
          ]}
        />
        <span className="faint">
          {session ? `${session.target} · ${session.name}` : t('debug.console.idle')}
        </span>
        <span className="grow" />
        {view === 'console' && (
          <button
            type="button"
            className={`icon-btn small${follow ? ' active' : ''}`}
            aria-pressed={follow}
            aria-label={t(follow ? 'logs.follow' : 'logs.paused')}
            data-tip={t(follow ? 'logs.follow' : 'logs.paused')}
            onClick={() => setFollow(!follow)}
          >
            <ArrowDownToLine size={14} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('debug.console.clear')}
          data-tip={t('debug.console.clear')}
          disabled={!lines.length || view !== 'console'}
          onClick={() => useDebug.getState().clearConsole(tab.id)}
        >
          <Eraser size={14} />
        </button>
      </div>
      {view === 'program' ? (
        <ProgramOutput tabId={tab.id} />
      ) : lines.length ? (
        <div
          ref={scroller}
          className="console-lines"
          role="log"
          aria-label={t('dock.panels.debugConsole')}
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
            if (atBottom !== follow) setFollow(atBottom);
            remember();
          }}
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
      {view === 'console' && (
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
      )}
    </div>
  );
}
