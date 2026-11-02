// Call Stack panel with the threads (issue #42): the thread whose stack is shown (the stopped
// one first), its frames from the current statement down; frames without source in the
// workspace (the framework's) are grouped into one "[External code]" row, as with Visual
// Studio's "Just My Code", unless they are shown. A click (or Enter) selects a frame: its line
// opens in the editor, the Variables and Watch panels follow it.
import { Layers } from 'lucide-react';
import { memo, useMemo, useState, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import { shortcutText } from '../../lib/shortcuts';
import { openMenu } from '../../lib/contextMenu';
import { shortName } from '../../lib/debug/variables';
import type { DapStackFrame } from '../../lib/types';
import { frameLocation, useDebug, useDebugSession } from '../../store/debug';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../Select';
import { Empty } from '../ui';
import '../../styles/debug.css';

type Row =
  | { kind: 'frame'; frame: DapStackFrame; location: string | null }
  | { kind: 'external'; count: number };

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
  onSelect: (frameId: number) => void;
}) {
  const t = useT();
  const { frame, location } = row;
  const file = location?.split('/').pop();
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      className={`frame-row${selected ? ' selected' : ''}${location ? '' : ' external'}`}
      onClick={() => onSelect(frame.id)}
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
      data-tip={frame.name}
    >
      <span className={`frame-marker${current ? ' current' : ''}`} aria-hidden />
      <span className="frame-name">{shortName(frame.name)}</span>
      {file && (
        <span className="frame-place">
          {file}:{frame.line}
        </span>
      )}
    </div>
  );
});

export function CallStackPanel() {
  const t = useT();
  const tab = useActiveTab();
  const session = useDebugSession(tab.id);
  const [external, setExternal] = useState(false);
  const workspace = tab.workspace;

  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const frame of session?.frames ?? []) {
      const location = frameLocation(workspace, frame);
      const last = out.at(-1);
      if (!location && !external) {
        if (last?.kind === 'external') last.count++;
        else out.push({ kind: 'external', count: 1 });
      } else out.push({ kind: 'frame', frame, location });
    }
    return out;
  }, [session?.frames, workspace, external]);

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
  const frames = rows.filter((r): r is Extract<Row, { kind: 'frame' }> => r.kind === 'frame');
  const index = Math.max(
    0,
    frames.findIndex((r) => r.frame.id === session.frameId),
  );
  const select = (frameId: number) => debug.selectFrame(tab.id, frameId);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      const next = frames[Math.max(0, Math.min(frames.length - 1, index + step))];
      if (next) debug.selectFrame(tab.id, next.frame.id, false);
    } else if (e.key === 'Enter' && frames[index]) select(frames[index].frame.id);
    else return;
    e.preventDefault();
  };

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
      {!stopped ? (
        <Empty title={t('debug.variables.running')} />
      ) : (
        <div
          className="frame-list"
          role="listbox"
          aria-label={t('dock.panels.callStack')}
          tabIndex={0}
          aria-activedescendant={frames.length ? `frame-${tab.id}-${index}` : undefined}
          onKeyDown={onKeyDown}
        >
          {rows.map((row, i) =>
            row.kind === 'external' ? (
              <button
                key={`x${i}`}
                type="button"
                className="frame-row external-group"
                onClick={() => setExternal(true)}
              >
                <span className="frame-marker" aria-hidden />
                {t('debug.stack.external', { count: row.count })}
              </button>
            ) : (
              <FrameLine
                key={row.frame.id}
                id={`frame-${tab.id}-${frames.indexOf(row)}`}
                row={row}
                selected={row.frame.id === session.frameId}
                current={row.frame === session.frames[0]}
                onSelect={select}
              />
            ),
          )}
        </div>
      )}
    </div>
  );
}
