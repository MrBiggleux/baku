// Commands of the shell (workspace, panels), offered by the command palette and run by their
// shortcuts. Features register their own commands where they are mounted.
import { FolderOpen, FileCode2, LayoutTemplate, X } from 'lucide-react';
import { createElement } from 'react';
import type { Translate } from '../i18n';
import { openWorkspaceWithDialog } from '../components/shell/openWorkspace';
import { useLayout } from '../store/layout';
import { useWorkspace } from '../store/workspace';
import { registerCommands, type Command } from './commands';
import { PANEL_IDS, type PanelId } from './panels';
import type { ShortcutId } from './shortcuts';

const icon = (component: typeof X) => createElement(component, { size: 15 });

/** Shortcut of the panels that have one (VS Code / Rider habits). */
const PANEL_SHORTCUTS: Partial<Record<PanelId, ShortcutId>> = {
  explorer: 'toggleSidebar',
  output: 'togglePanel',
  search: 'findInFiles',
  terminal: 'newTerminal',
};

/** Registers the shell commands; returns the function that unregisters them. */
export function registerShellCommands(): () => void {
  const workspace = (t: Translate) => t('shell.groups.workspace');
  const view = (t: Translate) => t('shell.groups.view');
  return registerCommands(
    {
      id: 'workspace.openFolder',
      label: (t) => t('shell.title.openFolder'),
      group: workspace,
      icon: icon(FolderOpen),
      run: () => openWorkspaceWithDialog('folder'),
    },
    {
      id: 'workspace.openSolution',
      label: (t) => t('shell.title.openSolution'),
      group: workspace,
      icon: icon(FileCode2),
      run: () => openWorkspaceWithDialog('solution'),
    },
    {
      id: 'workspace.close',
      label: (t) => t('shell.title.closeWorkspace'),
      group: workspace,
      icon: icon(X),
      enabled: () => !!useWorkspace.getState().current,
      run: () => useWorkspace.getState().close(),
    },
    ...PANEL_IDS.map((panel): Command => ({
      id: `view.${panel}`,
      label: (t) => t('shell.showPanel', { panel: t(`dock.panels.${panel}`) }),
      group: view,
      shortcut: PANEL_SHORTCUTS[panel],
      // A shortcut toggles its panel (shown, or closed when on screen); the palette shows it.
      run: () => useLayout.getState().toggle(panel),
    })),
    {
      id: 'view.resetLayout',
      label: (t) => t('dock.reset'),
      group: view,
      icon: icon(LayoutTemplate),
      run: () => useLayout.getState().resetLayout(),
    },
  );
}
