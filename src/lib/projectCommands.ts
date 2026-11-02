// Commands of the .NET projects (issue #33), in the palette: properties of the current project.
import { Settings2, type LucideIcon } from 'lucide-react';
import { createElement } from 'react';
import type { Translate } from '../i18n';
import { useEditors } from '../store/editors';
import { useExplorer } from '../store/explorer';
import { useProjectDialogs } from '../store/projectDialogs';
import { useWorkspace } from '../store/workspace';
import { registerCommands } from './commands';
import { currentProject } from './solutionEdit';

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

/** Registers the commands; returns the function that unregisters them. */
export function registerProjectCommands(): () => void {
  const group = (t: Translate) => t('shell.groups.workspace');
  const dialogs = () => useProjectDialogs.getState();
  return registerCommands({
    id: 'project.properties',
    label: (t) => t('dotnet.properties.command'),
    group,
    icon: icon(Settings2),
    enabled: () => !!propertiesTarget(),
    run: () => {
      const target = propertiesTarget();
      if (target) dialogs().openProperties(target);
    },
  });
}
