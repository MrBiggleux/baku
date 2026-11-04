// References of a project (issue #65): palette commands, and the windows that add project and
// assembly references, loaded on their first opening (React tip: `lazy` + `Suspense`, nothing
// on the start-up path).
import { Link2 } from 'lucide-react';
import { createElement, lazy, Suspense, useEffect } from 'react';
import type { Translate } from '../../i18n';
import { registerCommands } from '../../lib/commands';
import { currentProject } from '../../lib/solutionEdit';
import { useEditors } from '../../store/editors';
import { useExplorer } from '../../store/explorer';
import { nugetContext } from '../../store/nuget';
import { useReferenceDialogs, type ReferenceDialog } from '../../store/referenceDialogs';
import { useWorkspace } from '../../store/workspace';

const ReferenceDialogs = lazy(() => import('./ReferenceDialogs'));

/** The project of the active tab a command is about (explorer selection, open file). */
function activeProject() {
  const { tabs, activeId } = useWorkspace.getState();
  const tab = tabs.find((tb) => tb.id === activeId);
  if (!tab?.workspace || !nugetContext(tab.id)) return undefined;
  const project = currentProject(
    tab.workspace.solution.nodes,
    useExplorer.getState().of(tab.id).selected,
    useEditors.getState().of(tab.id).active,
  );
  return project ? { tabId: tab.id, project } : undefined;
}

function registerReferenceCommands() {
  const group = (t: Translate) => t('shell.groups.workspace');
  const icon = createElement(Link2, { size: 15 });
  const command = (kind: ReferenceDialog['kind']) => ({
    id: `references.${kind}`,
    label: (t: Translate) => t(`references.commands.${kind}`),
    group,
    icon,
    enabled: () => !!activeProject(),
    run: () => {
      const target = activeProject();
      if (target) useReferenceDialogs.getState().open({ kind, ...target });
    },
  });
  return registerCommands(command('project'), command('assembly'));
}

export function ReferenceHost() {
  const loaded = useReferenceDialogs((s) => s.loaded);
  useEffect(registerReferenceCommands, []);
  if (!loaded) return null;
  return (
    <Suspense fallback={null}>
      <ReferenceDialogs />
    </Suspense>
  );
}
