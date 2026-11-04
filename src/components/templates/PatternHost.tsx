// "New from pattern" (issue #55): its palette command, and the dialog, loaded on the first
// opening (React tip: `lazy` + `Suspense`, nothing of the templates on the start-up path).
import { Shapes } from 'lucide-react';
import { createElement, lazy, Suspense, useEffect } from 'react';
import { registerCommands } from '../../lib/commands';
import { dirOf } from '../../lib/explorerTree';
import { useEditors } from '../../store/editors';
import { useExplorer } from '../../store/explorer';
import { usePatterns } from '../../store/patterns';
import { useWorkspace } from '../../store/workspace';

const PatternDialog = lazy(() => import('./PatternDialog'));

/** Folder of the command: the explorer's selection, else the active file's folder, else the root. */
function commandTarget() {
  const { tabs, activeId } = useWorkspace.getState();
  const tab = tabs.find((t) => t.id === activeId);
  if (!tab?.workspace) return null;
  const selected = useExplorer.getState().of(tab.id).selected;
  const active = useEditors.getState().of(tab.id).active;
  let dir = '';
  if (selected?.startsWith('d:')) dir = selected.slice(2);
  else if (selected?.startsWith('p:') || selected?.startsWith('f:')) dir = dirOf(selected.slice(2));
  else if (active) dir = dirOf(active);
  return { tabId: tab.id, dir };
}

function registerPatternCommands() {
  return registerCommands({
    id: 'patterns.new',
    label: (t) => t('patterns.command'),
    group: (t) => t('shell.groups.workspace'),
    icon: createElement(Shapes, { size: 15 }),
    enabled: () => !!commandTarget(),
    run: () => {
      const target = commandTarget();
      if (target) usePatterns.getState().open(target);
    },
  });
}

export function PatternHost() {
  const loaded = usePatterns((s) => s.loaded);
  useEffect(registerPatternCommands, []);
  if (!loaded) return null;
  return (
    <Suspense fallback={null}>
      <PatternDialog />
    </Suspense>
  );
}
