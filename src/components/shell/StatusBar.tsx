import { Boxes, CircleCheck, FolderTree } from 'lucide-react';
import { useMemo } from 'react';
import { useT } from '../../i18n';
import { EditorStatus } from '../editor/EditorStatus';
import { useActiveTab, useWorkspaceName } from '../../store/workspace';
import { DotnetStatus } from './DotnetStatus';
import { TrustStatus } from './TrustStatus';
import { BuildStatus } from '../build/BuildStatus';
import '../../styles/output.css';
import { LanguageServerStatus } from './LanguageServerStatus';
import { PluginStatusItems } from '../../plugins/PluginStatusItems';
import { NotificationCenter } from '../NotificationCenter';
import { GitStatusItem } from '../git/GitStatusItem';

/** Status bar: workspace, projects, build configuration, state of the background work. */
export function StatusBar() {
  const t = useT();
  const tab = useActiveTab();
  const workspace = tab.workspace;
  const opening = tab.opening;
  const name = useWorkspaceName(workspace?.path, workspace?.name ?? '');
  // React tip: `useMemo` keeps the count until the workspace object changes, instead of walking
  // the solution tree on every render.
  const projects = useMemo(() => {
    let count = 0;
    const walk = (nodes: NonNullable<typeof workspace>['solution']['nodes']) => {
      for (const node of nodes) {
        if (node.type === 'project') count++;
        else if (node.type === 'folder') walk(node.children);
      }
    };
    if (workspace) walk(workspace.solution.nodes);
    return count;
  }, [workspace]);

  return (
    <footer className="statusbar" role="status">
      {workspace ? (
        <>
          <span className="status-item">
            <FolderTree size={13} />
            {t(`shell.kinds.${workspace.kind}`)} · {name}
          </span>
          {workspace.kind !== 'folder' && (
            <span className="status-item">
              <Boxes size={13} />
              {t('shell.status.projects', { count: projects })}
            </span>
          )}
        </>
      ) : (
        <span className="status-item faint">{t('shell.status.noWorkspace')}</span>
      )}
      {/* Branch and ahead / behind; a click opens Gitsune (issue #75). */}
      {workspace && <GitStatusItem tabId={tab.id} />}
      {/* Restricted mode: the folder's code does not run (ADR 0023). */}
      {workspace && <TrustStatus tabId={tab.id} />}
      <span className="grow" />
      {/* Status items of the plugins (issue #53). */}
      <PluginStatusItems />
      {/* Active editor: position and language (issue #17). */}
      <EditorStatus tabId={tab.id} />
      {/* Language servers of the tab (issues #24–#26). */}
      <LanguageServerStatus tabId={tab.id} />
      {workspace && workspace.kind !== 'folder' && <DotnetStatus tabId={tab.id} />}
      {/* Build configuration and state of the last build (issue #23). */}
      {workspace && workspace.kind !== 'folder' && (
        <BuildStatus tabId={tab.id} workspace={workspace} />
      )}
      <span className="status-item">
        <CircleCheck size={13} />
        {opening ? t('common.loading') : t('shell.status.ready')}
      </span>
      {/* Notification centre (issue #68): key events of the IDE, unread count. */}
      <NotificationCenter />
    </footer>
  );
}
