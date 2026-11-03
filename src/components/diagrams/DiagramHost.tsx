// Diagrams (issue #54): their commands in the palette, and the window, loaded on the first
// opening (React tip: `lazy` + `Suspense`, nothing on the start-up path).
import { Network } from 'lucide-react';
import { createElement, lazy, Suspense, useEffect } from 'react';
import type { Translate } from '../../i18n';
import { registerCommands } from '../../lib/commands';
import { currentProject } from '../../lib/solutionEdit';
import { useCursorStatus, useEditors } from '../../store/editors';
import { useDiagrams } from '../../store/diagrams';
import { useExplorer } from '../../store/explorer';
import { useWorkspace } from '../../store/workspace';

const DiagramWindow = lazy(() => import('./DiagramWindow'));

/** Files a class or usage diagram can be drawn from (their language servers). */
export const DIAGRAM_SOURCE = /\.(cs|ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i;

const activeTab = () => {
  const { tabs, activeId } = useWorkspace.getState();
  return tabs.find((tab) => tab.id === activeId);
};

/** The cursor of the active editor of the active tab, in a source file. */
function cursor() {
  const tab = activeTab();
  const status = useCursorStatus.getState().status;
  if (!tab?.workspace || !status || status.tabId !== tab.id) return null;
  if (useEditors.getState().of(tab.id).active !== status.path) return null;
  if (!DIAGRAM_SOURCE.test(status.path)) return null;
  return {
    tabId: tab.id,
    path: status.path,
    at: { line: status.line - 1, character: status.column - 1 },
  };
}

function registerDiagramCommands() {
  const group = (t: Translate) => t('diagrams.group');
  const icon = createElement(Network, { size: 15 });
  const { open } = useDiagrams.getState();
  return registerCommands(
    {
      id: 'diagrams.projects',
      label: (t) => t('diagrams.commands.projects'),
      group,
      icon,
      enabled: () => !!activeTab()?.workspace?.solution.nodes.length,
      run: () => {
        const tab = activeTab();
        if (!tab?.workspace) return;
        const project = currentProject(
          tab.workspace.solution.nodes,
          useExplorer.getState().of(tab.id).selected,
          useEditors.getState().of(tab.id).active,
        );
        open({ kind: 'projects', tabId: tab.id, project: project ?? undefined });
      },
    },
    {
      id: 'diagrams.classes',
      label: (t) => t('diagrams.commands.classes'),
      group,
      icon,
      enabled: () => !!cursor(),
      run: () => {
        const at = cursor();
        if (at) open({ kind: 'classes', tabId: at.tabId, scope: { kind: 'file', path: at.path } });
      },
    },
    {
      id: 'diagrams.type',
      label: (t) => t('diagrams.commands.type'),
      group,
      icon,
      enabled: () => !!cursor(),
      run: () => {
        const at = cursor();
        if (at)
          open({
            kind: 'classes',
            tabId: at.tabId,
            scope: { kind: 'type', path: at.path, at: at.at },
          });
      },
    },
    {
      id: 'diagrams.usages',
      label: (t) => t('diagrams.commands.usages'),
      group,
      icon,
      enabled: () => !!cursor(),
      run: () => {
        const at = cursor();
        if (at) open({ kind: 'usages', tabId: at.tabId, path: at.path, at: at.at });
      },
    },
    {
      id: 'diagrams.reopen',
      label: (t) => t('diagrams.commands.reopen'),
      group,
      icon,
      enabled: () => !!useDiagrams.getState().last,
      run: () => useDiagrams.getState().reopen(),
    },
  );
}

export function DiagramHost() {
  const loaded = useDiagrams((s) => s.loaded);
  useEffect(registerDiagramCommands, []);
  if (!loaded) return null;
  return (
    <Suspense fallback={null}>
      <DiagramWindow />
    </Suspense>
  );
}
