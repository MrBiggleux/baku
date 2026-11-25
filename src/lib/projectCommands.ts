// Commands of the .NET projects and solutions (issues #33, #34), in the palette: properties of
// the current project, new or existing project, new solution folder, conversion to .slnx.
import {
  FileInput,
  FolderPlus,
  ListOrdered,
  PackagePlus,
  Repeat,
  Settings2,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { createElement } from 'react';
import type { Translate } from '../i18n';
import { useEditors } from '../store/editors';
import { useExplorer } from '../store/explorer';
import { useProjectDialogs } from '../store/projectDialogs';
import { useWorkspace } from '../store/workspace';
import { registerCommands } from './commands';
import { migrateSolution } from './solutionActions';
import { currentProject, hasSolutionFile } from './solutionEdit';

const icon = (component: LucideIcon) => createElement(component, { size: 15 });

const active = () => {
  const { tabs, activeId } = useWorkspace.getState();
  return tabs.find((tab) => tab.id === activeId);
};

/** The project of the properties command in the active tab, if any. */
function propertiesTarget() {
  const tab = active();
  if (!tab?.workspace) return undefined;
  const project = currentProject(
    tab.workspace.solution.nodes,
    useExplorer.getState().of(tab.id).selected,
    useEditors.getState().of(tab.id).active,
  );
  return project ? { tabId: tab.id, project } : undefined;
}

const solutionTab = () => {
  const tab = active();
  return tab && hasSolutionFile(tab.workspace) ? tab.id : undefined;
};

/** Registers the commands; returns the function that unregisters them. */
export function registerProjectCommands(): () => void {
  const group = (t: Translate) => t('shell.groups.workspace');
  const dialogs = () => useProjectDialogs.getState();
  return registerCommands(
    {
      id: 'project.properties',
      label: (t) => t('dotnet.properties.command'),
      group,
      icon: icon(Settings2),
      enabled: () => !!propertiesTarget(),
      run: () => {
        const target = propertiesTarget();
        if (target) dialogs().openProperties(target);
      },
    },
    {
      id: 'solution.configurations',
      label: (t) => t('dotnet.configurations.command'),
      group,
      icon: icon(SlidersHorizontal),
      enabled: () => !!solutionTab(),
      run: () => dialogs().openConfigurations(solutionTab()!),
    },
    {
      id: 'solution.dependencies',
      label: (t) => t('dotnet.dependencies.command'),
      group,
      icon: icon(ListOrdered),
      enabled: () => !!solutionTab(),
      run: () => dialogs().openDependencies(solutionTab()!),
    },
    {
      id: 'solution.newProject',
      label: (t) => t('dotnet.solution.commands.newProject'),
      group,
      icon: icon(PackagePlus),
      enabled: () => !!solutionTab(),
      run: () => dialogs().openSolution({ kind: 'newProject', tabId: solutionTab()!, folder: '' }),
    },
    {
      id: 'solution.existingProject',
      label: (t) => t('dotnet.solution.commands.existingProject'),
      group,
      icon: icon(FileInput),
      enabled: () => !!solutionTab(),
      run: () =>
        dialogs().openSolution({
          kind: 'addExisting',
          tabId: solutionTab()!,
          folder: '',
          items: 'project',
        }),
    },
    {
      id: 'solution.newFolder',
      label: (t) => t('dotnet.solution.commands.newFolder'),
      group,
      icon: icon(FolderPlus),
      enabled: () => !!solutionTab(),
      run: () => dialogs().openSolution({ kind: 'newFolder', tabId: solutionTab()!, folder: '' }),
    },
    {
      id: 'solution.migrate',
      label: (t) => t('dotnet.solution.commands.migrate'),
      group,
      icon: icon(Repeat),
      enabled: () => active()?.workspace?.kind === 'sln',
      run: () => migrateSolution(useWorkspace.getState().activeId),
    },
  );
}
