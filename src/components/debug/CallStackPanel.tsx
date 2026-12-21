// Call Stack panel with the threads (issues #42, #43). Every session of the tab is a row (a
// compound session: the API, the dev server, the browser; js-debug's child sessions, a Node
// process or a page, under the session that spawned them); a paused session shows the frames
// of its thread from the current statement down. Frames without source in the workspace (the
// framework's, a package's) are grouped into one "[External code]" row, as with Visual Studio's
// "Just My Code", unless they are shown. A click (or Enter) selects a frame: its line opens in
// the editor, its session gets the focus, the Variables and Watch panels follow it. The thread
// list belongs to the focused session.
import { Cpu, Globe, Hexagon, Layers, Server, Square } from 'lucide-react';
import { memo, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { shortcutText } from '../../lib/shortcuts';
import { openMenu } from '../../lib/contextMenu';
import { shortName } from '../../lib/debug/variables';
import type { DapStackFrame, DebugType } from '../../lib/types';
import {
  depthOf,
  frameLocation,
  canDecompile,
  useDebug,
  useDebugSession,
  useDebugSessions,
  type DebugSession,
} from '../../store/debug';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../Select';
import { Empty } from '../ui';
import '../../styles/debug.css';

type Row =
  | { kind: 'session'; session: DebugSession; depth: number }
  | {
      kind: 'frame';
      session: DebugSession;
      frame: DapStackFrame;
      location: string | null;
      depth: number;
    }
  | { kind: 'external'; session: DebugSession; count: number; depth: number };

const TYPE_ICONS: Record<DebugType, ReactNode> = {
  dotnet: <Server size={13} aria-hidden />,
  node: <Hexagon size={13} aria-hidden />,
  chrome: <Globe size={13} aria-hidden />,
  msedge: <Globe size={13} aria-hidden />,
  arduino: <Cpu size={13} aria-hidden />,
};

const indent = (depth: number) => ({ paddingLeft: 8 + depth * 14 });

const FrameLine = memo(function FrameLine({
  row,
  id,
  selected,
  current,
  onSelect,
}: {
  row: Extract<Row, { kind: 'frame' }>;
  id: string;
  selected: boolean;
  current: boolean;
  onSelect: (sessionId: string, frameId: number) => void;
}) {
  const t = useT();
  const { frame, location, session } = row;
  const file = (location ?? frame.source?.path)?.split(/[\\/]/).pop();
  // A .NET frame without source: a click shows its method decompiled (ADR 0015).
  const decompilable = !file && canDecompile(session, frame);
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      className={`frame-row${selected ? ' selected' : ''}${location ? '' : ' external'}`}
      style={indent(row.depth)}
      onClick={() => onSelect(session.id, frame.id)}
      onContextMenu={(e) =>
        openMenu(e, [
          {
            label: t('debug.stack.copy'),
            onClick: () =>
              void navigator.clipboard
                .writeText(frame.name)
                .then(() => notify.flash(t('debug.copied'))),
          },
        ])
      }
      data-tip={decompilable ? `${frame.name}\n${t('debug.stack.decompileTip')}` : frame.name}
    >
      <span className={`frame-marker${current ? ' current' : ''}`} aria-hidden />
      <span className="frame-name">{shortName(frame.name)}</span>
      {file && (
        <span className="frame-place">
          {file}:{frame.line}
        </span>
      )}
      {(decompilable || frame.source?.origin === 'decompiled') && (
        <span className="frame-place frame-decompiled">{t('debug.stack.decompiled')}</span>
      )}
    </div>
  );
});

/** Status of a session in its row: paused (and why), running, starting… */
function statusText(session: DebugSession, t: ReturnType<typeof useT>) {
  if (session.status === 'stopped')
    return t('debug.status.paused', {
      reason: t(
        `debug.reasons.${(['breakpoint', 'step', 'exception', 'pause', 'entry'] as const).find((r) => r === session.stop?.reason) ?? 'other'}`,
      ),
    });
  if (session.status === 'downloading') return t('debug.status.downloading');
  return t(`debug.status.${session.status}`);
}

const SessionLine = memo(function SessionLine({
  row,
  id,
  selected,
  onFocus,
  onStop,
}: {
  row: Extract<Row, { kind: 'session' }>;
  id: string;
  selected: boolean;
  onFocus: (sessionId: string) => void;
  onStop: (sessionId: string) => void;
}) {
  const t = useT();
  const { session } = row;
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      className={`frame-row session-row${selected ? ' selected' : ''} session-${session.status}`}
      style={indent(row.depth)}
      onClick={() => onFocus(session.id)}
      onContextMenu={(e) =>
        openMenu(e, [
          {
            label: t('debug.sessions.stop', { name: session.name }),
            onClick: () => onStop(session.id),
          },
        ])
      }
    >
      <span className="session-icon">{TYPE_ICONS[session.type]}</span>
      <span className="frame-name session-name">{session.name}</span>
      <span className="frame-place">{statusText(session, t)}</span>
      {!session.parentId && (
        <button
          type="button"
          className="icon-btn session-stop"
          tabIndex={-1}
          aria-label={t('debug.sessions.stop', { name: session.name })}
          data-tip={t('debug.sessions.stop', { name: session.name })}
          disabled={session.status === 'stopping'}
          onClick={(e) => {
            e.stopPropagation();
            onStop(session.id);
          }}
        >
          <Square size={11} />
        </button>
      )}
    </div>
  );
});

export function CallStackPanel() {
  const t = useT();
  const tab = useActiveTab();
  const session = useDebugSession(tab.id);
  const sessions = useDebugSessions(tab.id);
  const [external, setExternal] = useState(false);
  const workspace = tab.workspace;
  // One session without children: its stack only, as before compound sessions.
  const tree = sessions.length > 1;

  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const s of sessions) {
      const depth = tree ? depthOf(sessions, s) : 0;
      if (tree) out.push({ kind: 'session', session: s, depth });
      if (s.status !== 'stopped') continue;
      const frameDepth = tree ? depth + 1 : 0;
      for (const frame of s.frames) {
        const location = frameLocation(workspace, frame);
        const last = out.at(-1);
        if (!location && !external) {
          if (last?.kind === 'external' && last.session === s) last.count++;
          else out.push({ kind: 'external', session: s, count: 1, depth: frameDepth });
        } else out.push({ kind: 'frame', session: s, frame, location, depth: frameDepth });
      }
    }
    return out;
  }, [sessions, tree, workspace, external]);

  if (!session)
    return (
      <Empty icon={<Layers size={28} />} title={t('debug.stack.empty')}>
        <p className="faint">
          {t('debug.variables.emptyHint', { key: shortcutText('debugStart', t) })}
        </p>
      </Empty>
    );

  const stopped = session.status === 'stopped';
  const debug = useDebug.getState();
  // Rows the keyboard moves through: sessions and frames.
  const items = rows.filter((r): r is Exclude<Row, { kind: 'external' }> => r.kind !== 'external');
  const isSelected = (row: Exclude<Row, { kind: 'external' }>) =>
    row.kind === 'frame'
      ? row.session.id === session.id && row.frame.id === session.frameId
      : row.session.id === session.id &&
        !items.some(
          (r) =>
            r.kind === 'frame' && r.session.id === session.id && r.frame.id === session.frameId,
        );
  const index = Math.max(0, items.findIndex(isSelected));
  const select = (sessionId: string, frameId: number) =>
    debug.selectFrame(tab.id, frameId, true, sessionId);
  const focus = (sessionId: string) => debug.focus(tab.id, sessionId);
  const stop = (sessionId: string) => debug.stopSession(tab.id, sessionId);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    const item = items[index];
    if (step) {
      const next = items[Math.max(0, Math.min(items.length - 1, index + step))];
      if (next?.kind === 'frame') debug.selectFrame(tab.id, next.frame.id, false, next.session.id);
      else if (next) focus(next.session.id);
    } else if (e.key === 'Enter' && item) {
      if (item.kind === 'frame') select(item.session.id, item.frame.id);
      else focus(item.session.id);
    } else if (e.key === 'Delete' && item?.kind === 'session') stop(item.session.id);
    else return;
    e.preventDefault();
  };
  const showList = tree || stopped;

  return (
    <div className="debug-panel">
      <div className="debug-panel-toolbar">
        <Select
          className="debug-thread"
          aria-label={t('debug.stack.thread')}
          title={t('debug.stack.thread')}
          value={String(session.threadId ?? '')}
          placeholder={t('debug.stack.noThread')}
          disabled={!stopped || !session.threads.length}
          options={session.threads.map((thread) => ({
            value: String(thread.id),
            label: thread.name || `#${thread.id}`,
            hint:
              thread.id === session.stop?.threadId ? t('debug.stack.stoppedHere') : `#${thread.id}`,
          }))}
          onChange={(value) => void debug.selectThread(tab.id, Number(value))}
        />
        <span className="grow" />
        <label className="debug-check">
          <input
            type="checkbox"
            checked={external}
            onChange={(e) => setExternal(e.target.checked)}
          />
          {t('debug.stack.showExternal')}
        </label>
      </div>
      {!showList ? (
        <Empty title={t('debug.variables.running')} />
      ) : (
        <div
          className="frame-list"
          role="listbox"
          aria-label={t('dock.panels.callStack')}
          tabIndex={0}
          aria-activedescendant={items.length ? `stack-${tab.id}-${index}` : undefined}
          onKeyDown={onKeyDown}
        >
          {rows.map((row, i) => {
            if (row.kind === 'external')
              return (
                <button
                  key={`x${row.session.id}-${i}`}
                  type="button"
                  className="frame-row external-group"
                  style={indent(row.depth)}
                  onClick={() => setExternal(true)}
                >
                  <span className="frame-marker" aria-hidden />
                  {t('debug.stack.external', { count: row.count })}
                </button>
              );
            const id = `stack-${tab.id}-${items.indexOf(row)}`;
            return row.kind === 'session' ? (
              <SessionLine
                key={`s${row.session.id}`}
                id={id}
                row={row}
                selected={isSelected(row)}
                onFocus={focus}
                onStop={stop}
              />
            ) : (
              <FrameLine
                key={`f${row.session.id}-${row.frame.id}`}
                id={id}
                row={row}
                selected={isSelected(row)}
                current={row.frame === row.session.frames[0]}
                onSelect={select}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
