// Explorer entries of the references of a project (issue #65): "Add NuGet package…", "Add
// project reference…" and "Add assembly / file reference…" on a project (submenu), its
// Dependencies node and its groups; "Remove reference" on a referenced project or assembly.
import { FileBox, FolderKanban, Link2, PackagePlus, Unlink } from 'lucide-react';
import type { Translate } from '../../i18n';
import type { MenuItem } from '../../lib/contextMenu';
import type { ExplorerRow } from '../../lib/explorerTree';
import { removeAssemblyReference, removeProjectReference } from '../../lib/referenceActions';
import { useNuget } from '../../store/nuget';
import { useReferenceDialogs } from '../../store/referenceDialogs';
import { useWorkspace } from '../../store/workspace';

const ICON = 14;

/** The three ways to add a reference to a project. */
function addEntries(tabId: string, project: string, t: Translate) {
  const open = useReferenceDialogs.getState().open;
  return {
    nuget: {
      label: t('references.menu.nuget'),
      icon: <PackagePlus size={ICON} />,
      onClick: () => useNuget.getState().open({ tabId, project, view: 'browse' }),
    },
    project: {
      label: t('references.menu.project'),
      icon: <FolderKanban size={ICON} />,
      onClick: () => open({ kind: 'project', tabId, project }),
    },
    assembly: {
      label: t('references.menu.assembly'),
      icon: <FileBox size={ICON} />,
      onClick: () => open({ kind: 'assembly', tabId, project }),
    },
  } satisfies Record<string, MenuItem>;
}

/** Entries for the row, `[]` for the rows without references. */
export function referenceMenuItems(tabId: string, row: ExplorerRow, t: Translate): MenuItem[] {
  const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  if (!workspace || workspace.kind === 'folder') return [];
  const project = row.kind === 'project' ? row.path : row.project;
  if (!project) return [];
  const add = addEntries(tabId, project, t);
  switch (row.kind) {
    case 'project':
      return [
        {
          label: t('references.menu.add'),
          icon: <Link2 size={ICON} />,
          children: [add.nuget, add.project, add.assembly],
        },
      ];
    case 'dependencies':
      return [add.nuget, add.project, add.assembly];
    case 'dep-group':
      return row.group === 'packages'
        ? [add.nuget]
        : row.group === 'projects'
          ? [add.project]
          : row.group === 'assemblies'
            ? [add.assembly]
            : [];
    case 'dep-project':
      return row.path
        ? [
            {
              label: t('references.menu.remove'),
              icon: <Unlink size={ICON} />,
              danger: true,
              onClick: () => void removeProjectReference(tabId, project, row.path!),
            },
          ]
        : [];
    case 'dep-assembly':
      return row.include
        ? [
            {
              label: t('references.menu.remove'),
              icon: <Unlink size={ICON} />,
              danger: true,
              disabled: row.imported,
              tip: row.imported ? t('references.menu.imported') : undefined,
              onClick: () => void removeAssemblyReference(tabId, project, row.include!, row.label),
            },
          ]
        : [];
    default:
      return [];
  }
}
