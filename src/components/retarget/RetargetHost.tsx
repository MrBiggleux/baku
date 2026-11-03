// Retargeting of a solution (issue #36): its commands in the palette, its explorer entries, and
// its window, loaded on the first opening (React tip: `lazy` + `Suspense`, nothing on the
// start-up path).
import { Crosshair } from 'lucide-react';
import { createElement, lazy, Suspense, useEffect } from 'react';
import type { Translate } from '../../i18n';
import { registerCommands } from '../../lib/commands';
import { currentProject } from '../../lib/solutionEdit';
import { useEditors } from '../../store/editors';
import { useExplorer } from '../../store/explorer';
import { nugetContext } from '../../store/nuget';
import { useRetarget } from '../../store/retarget';
import { useWorkspace } from '../../store/workspace';

const RetargetDialog = lazy(() => import('./RetargetDialog'));

const activeTab = () => {
  const { tabs, activeId } = useWorkspace.getState();
  return tabs.find((tab) => tab.id === activeId);
};

/** The project of the active tab the command is about (explorer selection, open file). */
function activeProject() {
  const tab = activeTab();
  if (!tab?.workspace || !nugetContext(tab.id)) return undefined;
  const project = currentProject(
    tab.workspace.solution.nodes,
    useExplorer.getState().of(tab.id).selected,
    useEditors.getState().of(tab.id).active,
  );
  return project ? { tabId: tab.id, project } : undefined;
}

function registerRetargetCommands() {
  const group = (t: Translate) => t('shell.groups.workspace');
  const icon = createElement(Crosshair, { size: 15 });
  return registerCommands(
    {
      id: 'retarget.solution',
      label: (t) => t('retarget.commands.solution'),
      group,
      icon,
      enabled: () => {
        const tab = activeTab();
        return !!tab && !!nugetContext(tab.id);
      },
      run: () => {
        const tab = activeTab();
        if (tab) useRetarget.getState().open({ tabId: tab.id });
      },
    },
    {
      id: 'retarget.project',
      label: (t) => t('retarget.commands.project'),
      group,
      icon,
      enabled: () => !!activeProject(),
      run: () => {
        const target = activeProject();
        if (target)
          useRetarget.getState().open({ tabId: target.tabId, projects: [target.project] });
      },
    },
  );
}

export function RetargetHost() {
  const loaded = useRetarget((s) => s.loaded);
  useEffect(registerRetargetCommands, []);
  if (!loaded) return null;
  return (
    <Suspense fallback={null}>
      <RetargetDialog />
    </Suspense>
  );
}
