// Diagram entries of the explorer menus (issue #54): the dependency diagram of the solution or
// of a project (highlighted), the class diagram of a project, a folder or a file.
import { Network, Workflow } from 'lucide-react';
import type { Translate } from '../../i18n';
import type { MenuItem } from '../../lib/contextMenu';
import { dirOf, type ExplorerRow } from '../../lib/explorerTree';
import { useDiagrams } from '../../store/diagrams';
import { DIAGRAM_SOURCE } from './DiagramHost';

const ICON = 14;

export function diagramMenuItems(tabId: string, row: ExplorerRow, t: Translate): MenuItem[] {
  const { open } = useDiagrams.getState();
  const path = row.path ?? '';
  const projects: MenuItem = {
    label: t('diagrams.menu.projects'),
    icon: <Network size={ICON} />,
    onClick: () =>
      open({ kind: 'projects', tabId, project: row.kind === 'project' ? path : undefined }),
  };
  const classes = (scope: Parameters<typeof open>[0]): MenuItem => ({
    label: t('diagrams.menu.classes'),
    icon: <Workflow size={ICON} />,
    onClick: () => open(scope),
  });
  switch (row.kind) {
    case 'solution':
      return [projects];
    case 'project':
      return [
        projects,
        classes({
          kind: 'classes',
          tabId,
          scope: { kind: 'folder', path: dirOf(path), project: path },
        }),
      ];
    case 'folder':
    case 'attached':
      return [classes({ kind: 'classes', tabId, scope: { kind: 'folder', path } })];
    case 'file':
      return DIAGRAM_SOURCE.test(path)
        ? [classes({ kind: 'classes', tabId, scope: { kind: 'file', path } })]
        : [];
    default:
      return [];
  }
}
