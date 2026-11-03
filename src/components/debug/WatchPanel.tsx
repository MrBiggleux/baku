// Watch panel (issue #42): expressions of the workspace (saved by Baku), evaluated in the
// selected frame each time the program stops; their values expand like the variables.
// Add one in the field at the bottom (or from a variable's menu); Delete removes the selected
// one.
import { Eye, X } from 'lucide-react';
import { useCallback, useEffect, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { describeError, useT } from '../../i18n';
import { openMenu } from '../../lib/contextMenu';
import type { TreeRoot, ValueRow } from '../../lib/debug/variables';
import { useDebug, useDebugSession, useWatches } from '../../store/debug';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { Empty } from '../ui';
import { ValueTree } from './ValueTree';
import '../../styles/debug.css';

/** Index of a watch from its root key (`w:<index>:<expression>`); -1 for a child row. */
const watchIndex = (row: ValueRow) => (row.root ? Number(row.key.split(':')[1]) : -1);

export function WatchPanel() {
  const t = useT();
  const tab = useActiveTab();
  const workspace = tab.workspace?.path ?? null;
  const session = useDebugSession(tab.id);
  const watches = useWatches(workspace);
  const [draft, setDraft] = useState('');
  const [roots, setRoots] = useState<TreeRoot[]>([]);
  const stopped = session?.status === 'stopped' && session.frameId !== null;
  const generation = session?.generation ?? 0;
  const frameId = session?.frameId ?? null;
  // Another session focused (a compound one): its own values.
  const sessionId = session?.id ?? null;

  useEffect(() => {
    let alive = true;
    const pending = watches.map(async (expression, i): Promise<TreeRoot> => {
      const key = `w:${i}:${expression}`;
      if (!stopped) return { key, name: expression, ref: 0 };
      try {
        const result = await useDebug.getState().evaluate(tab.id, expression, 'watch');
        return {
          key,
          name: expression,
          value: result.result,
          type: result.type,
          ref: result.variablesReference,
        };
      } catch (error) {
        // The debugger's own message (`error CS0103: …`) says more than a generic failure.
        const detail = (error as { detail?: unknown }).detail;
        const message = typeof detail === 'string' && detail ? detail : describeError(error, t);
        return { key, name: expression, ref: 0, error: message };
      }
    });
    void Promise.all(pending).then((list) => alive && setRoots(list));
    return () => {
      alive = false;
    };
  }, [watches, stopped, tab.id, generation, frameId, sessionId, t]);

  const set = useCallback(
    (list: string[]) => workspace && useDebug.getState().setWatches(workspace, list),
    [workspace],
  );
  const remove = useCallback(
    (index: number) => set(watches.filter((_, i) => i !== index)),
    [set, watches],
  );
  const add = () => {
    const expression = draft.trim();
    if (!expression) return;
    set([...watches, expression]);
    setDraft('');
  };

  const onMenu = useCallback(
    (row: ValueRow, event: MouseEvent) => {
      const index = watchIndex(row);
      openMenu(event, [
        {
          label: t('debug.variables.copyValue'),
          onClick: () =>
            void navigator.clipboard
              .writeText(row.value)
              .then(() => notify.flash(t('debug.copied'))),
        },
        index >= 0 && {
          label: t('debug.watch.remove'),
          danger: true,
          onClick: () => remove(index),
        },
      ]);
    },
    [t, remove],
  );
  const onKey = useCallback(
    (row: ValueRow, event: KeyboardEvent) => {
      const index = watchIndex(row);
      if (event.key !== 'Delete' || index < 0) return false;
      event.preventDefault();
      remove(index);
      return true;
    },
    [remove],
  );
  const extra = useCallback(
    (row: ValueRow) =>
      row.root && (
        <button
          type="button"
          className="icon-btn small value-remove"
          aria-label={t('debug.watch.remove')}
          data-tip={t('debug.watch.remove')}
          onClick={(e) => {
            e.stopPropagation();
            remove(watchIndex(row));
          }}
        >
          <X size={12} />
        </button>
      ),
    [t, remove],
  );

  return (
    <div className="debug-panel">
      {watches.length ? (
        <ValueTree
          key={sessionId ?? ''}
          tabId={tab.id}
          roots={roots}
          generation={generation}
          label={t('dock.panels.watch')}
          onMenu={onMenu}
          onKey={onKey}
          extra={extra}
        />
      ) : (
        <Empty icon={<Eye size={28} />} title={t('debug.watch.empty')}>
          <p className="faint">{t('debug.watch.emptyHint')}</p>
        </Empty>
      )}
      <input
        className="input debug-input"
        placeholder={t('debug.watch.placeholder')}
        aria-label={t('debug.watch.add')}
        value={draft}
        disabled={!workspace}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add();
          }
        }}
      />
    </div>
  );
}
