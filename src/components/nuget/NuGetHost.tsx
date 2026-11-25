// NuGet package manager (issue #35): its commands in the palette, and its window, loaded on the
// first opening (React tip: `lazy` + `Suspense`, nothing on the start-up path). The same window
// shows the npm packages (store/npmPackages.ts), opened by the `npm.manage` command.
import { Package } from 'lucide-react';
import { createElement, lazy, Suspense, useEffect } from 'react';
import type { Translate } from '../../i18n';
import { registerCommands } from '../../lib/commands';
import { currentProject } from '../../lib/solutionEdit';
import { useEditors } from '../../store/editors';
import { useExplorer } from '../../store/explorer';
import { useNpmPackages } from '../../store/npmPackages';
import { nugetContext, useNuget } from '../../store/nuget';
import { useWorkspace } from '../../store/workspace';

const NuGetManager = lazy(() => import('./NuGetManager'));
const NpmPackageManager = lazy(() =>
  import('./NuGetManager').then((m) => ({ default: m.NpmPackageManager })),
);

const activeTab = () => {
  const { tabs, activeId } = useWorkspace.getState();
  return tabs.find((tab) => tab.id === activeId);
};

function registerNugetCommands() {
  const group = (t: Translate) => t('shell.groups.workspace');
  const icon = createElement(Package, { size: 15 });
  const usable = () => {
    const tab = activeTab();
    return !!tab && !!nugetContext(tab.id);
  };
  return registerCommands(
    {
      id: 'nuget.manageSolution',
      label: (t) => t('nuget.commands.manageSolution'),
      group,
      icon,
      enabled: usable,
      run: () => {
        const tab = activeTab();
        if (tab) useNuget.getState().open({ tabId: tab.id, view: 'browse' });
      },
    },
    {
      id: 'nuget.manageProject',
      label: (t) => t('nuget.commands.manageProject'),
      group,
      icon,
      enabled: () => {
        const tab = activeTab();
        return (
          usable() &&
          !!currentProject(
            tab!.workspace!.solution.nodes,
            useExplorer.getState().of(tab!.id).selected,
            useEditors.getState().of(tab!.id).active,
          )
        );
      },
      run: () => {
        const tab = activeTab();
        if (!tab?.workspace) return;
        const project = currentProject(
          tab.workspace.solution.nodes,
          useExplorer.getState().of(tab.id).selected,
          useEditors.getState().of(tab.id).active,
        );
        if (project) useNuget.getState().open({ tabId: tab.id, project, view: 'installed' });
      },
    },
    {
      id: 'nuget.restore',
      label: (t) => t('nuget.commands.restore'),
      group,
      icon,
      enabled: usable,
      run: () => {
        const tab = activeTab();
        if (!tab) return;
        void useNuget
          .getState()
          .load(tab.id)
          .then(() => useNuget.getState().restore(tab.id));
      },
    },
  );
}

export function NuGetHost() {
  const loaded = useNuget((s) => s.loaded);
  const npmLoaded = useNpmPackages((s) => s.loaded);
  useEffect(registerNugetCommands, []);
  return (
    <>
      {loaded && (
        <Suspense fallback={null}>
          <NuGetManager />
        </Suspense>
      )}
      {npmLoaded && (
        <Suspense fallback={null}>
          <NpmPackageManager />
        </Suspense>
      )}
    </>
  );
}
