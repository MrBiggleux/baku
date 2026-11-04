// Entity Framework manager (ADR 0018): its commands in the palette, and its dialogs, loaded the
// first time one opens (React tip: `lazy` + `Suspense`, nothing on the start-up path).
import { Database } from 'lucide-react';
import { createElement, lazy, Suspense, useEffect } from 'react';
import type { Translate } from '../../i18n';
import { registerCommands } from '../../lib/commands';
import { efProjects } from '../../lib/ef/documents';
import { showEfPanel, useEf } from '../../store/ef';
import { useWorkspace } from '../../store/workspace';

const EfDialogs = lazy(() => import('./EfDialogs'));

const activeTab = () => {
  const { tabs, activeId } = useWorkspace.getState();
  return tabs.find((tab) => tab.id === activeId);
};

/** The first project of contexts of the active tab, once the panel listed them. */
function firstProject() {
  const tab = activeTab();
  const discovery = tab ? useEf.getState().of(tab.id).discovery : null;
  const project = discovery ? efProjects(discovery)[0] : undefined;
  return tab && project ? { tabId: tab.id, project } : null;
}

function registerEfCommands() {
  const group = (t: Translate) => t('ef.group');
  const icon = createElement(Database, { size: 15 });
  const dotnet = () => {
    const kind = activeTab()?.workspace?.kind;
    return !!kind && kind !== 'folder';
  };
  return registerCommands(
    {
      id: 'ef.panel',
      label: (t) => t('ef.commands.panel'),
      group,
      icon,
      enabled: dotnet,
      run: () => {
        const tab = activeTab();
        if (tab) showEfPanel(tab.id);
      },
    },
    {
      id: 'ef.readModels',
      label: (t) => t('ef.commands.readModels'),
      group,
      icon,
      enabled: () => !!firstProject(),
      run: () => {
        const first = firstProject();
        if (!first) return;
        showEfPanel(first.tabId);
        void useEf.getState().readModels(first.tabId, first.project.path);
      },
    },
    {
      id: 'ef.scaffold',
      label: (t) => t('ef.commands.scaffold'),
      group,
      icon,
      enabled: () => firstProject()?.project.framework === 'core',
      run: () => {
        const first = firstProject();
        if (first) useEf.getState().openDialog({ kind: 'scaffold', project: first.project.path });
      },
    },
  );
}

export function EfHost() {
  const dialog = useEf((s) => !!s.dialog);
  const tabId = useWorkspace((s) => s.activeId);
  useEffect(registerEfCommands, []);
  if (!dialog || !tabId) return null;
  return (
    <Suspense fallback={null}>
      <EfDialogs tabId={tabId} />
    </Suspense>
  );
}
