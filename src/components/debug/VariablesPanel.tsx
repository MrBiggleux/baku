// Variables panel (issue #42): the scopes of the selected stack frame (Locals…) and their
// values, expanded lazily (ValueTree.tsx). A right click copies a value or adds it to the watch.
import { Variable } from 'lucide-react';
import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import { useT } from '../../i18n';
import { shortcutText } from '../../lib/shortcuts';
import { openMenu } from '../../lib/contextMenu';
import type { TreeRoot, ValueRow } from '../../lib/debug/variables';
import { useDebug, useDebugSession } from '../../store/debug';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { Empty } from '../ui';
import { ValueTree } from './ValueTree';
import '../../styles/debug.css';

export function VariablesPanel() {
  const t = useT();
  const tab = useActiveTab();
  const session = useDebugSession(tab.id);
  const stopped = session?.status === 'stopped' && session.frameId !== null;
  const generation = session?.generation ?? 0;
  const frameId = session?.frameId ?? null;
  // Another session focused (a compound one): its own values.
  const sessionId = session?.id ?? null;
  const [roots, setRoots] = useState<TreeRoot[]>([]);

  useEffect(() => {
    if (!stopped) return;
    let alive = true;
    useDebug
      .getState()
      .scopes(tab.id)
      .then(
        (scopes) => {
          if (!alive) return;
          setRoots(
            scopes.map((scope, i) => ({
              key: `s:${scope.name}`,
              name: scope.name,
              ref: scope.variablesReference,
              // The first scope (Locals) open; the expensive ones (Registers) closed.
              open: i === 0 && !scope.expensive,
            })),
          );
        },
        () => alive && setRoots([]),
      );
    return () => {
      alive = false;
    };
  }, [stopped, tab.id, generation, frameId, sessionId]);

  const workspace = tab.workspace?.path ?? null;
  const onMenu = useCallback(
    (row: ValueRow, event: MouseEvent) => {
      const copy = (text: string) =>
        void navigator.clipboard.writeText(text).then(() => notify.flash(t('debug.copied')));
      openMenu(event, [
        { label: t('debug.variables.copyValue'), onClick: () => copy(row.value) },
        row.evaluateName && {
          label: t('debug.variables.copyExpression'),
          onClick: () => copy(row.evaluateName!),
        },
        workspace &&
          row.evaluateName && {
            label: t('debug.watch.add'),
            onClick: () => {
              const { watches, setWatches } = useDebug.getState();
              setWatches(workspace, [...(watches[workspace] ?? []), row.evaluateName!]);
            },
          },
      ]);
    },
    [t, workspace],
  );

  if (!session)
    return (
      <Empty icon={<Variable size={28} />} title={t('debug.variables.empty')}>
        <p className="faint">
          {t('debug.variables.emptyHint', { key: shortcutText('debugStart', t) })}
        </p>
      </Empty>
    );
  if (!stopped) return <Empty title={t('debug.variables.running')} />;
  return (
    <div className="debug-panel">
      <ValueTree
        key={sessionId ?? ''}
        tabId={tab.id}
        roots={roots}
        generation={generation}
        label={t('dock.panels.variables')}
        onMenu={onMenu}
      />
    </div>
  );
}
