// Explorer entries of the NuGet package manager (issue #35): "Manage NuGet packages" on the
// solution, a project and its Packages group; update, remove and "show in the manager" on a
// package of Dependencies › Packages.
import { ArrowUpCircle, Package, PackageMinus } from 'lucide-react';
import type { Translate } from '../../i18n';
import { askConfirm } from '../../lib/confirm';
import type { MenuItem } from '../../lib/contextMenu';
import type { ExplorerRow } from '../../lib/explorerTree';
import {
  absoluteProject,
  compareVersions,
  latestOf,
  requestedVersion,
} from '../../lib/nuget/packages';
import { useNuget } from '../../store/nuget';
import { useWorkspace } from '../../store/workspace';

const ICON = 14;

/** Project path and package of a `dep-package` row (`dk:<project>|<name>`), or of a Packages group (`dg:<project>|packages`). */
function parse(row: ExplorerRow): { project: string; name: string } | null {
  const match = /^d[kg]:(.*)\|([^|]+)$/.exec(row.key);
  return match ? { project: match[1], name: match[2] } : null;
}

const manage = (tabId: string, project?: string, packageId?: string) =>
  useNuget
    .getState()
    .open({ tabId, project, view: packageId || project ? 'installed' : 'browse', packageId });

/** Entries for the row, `[]` for the rows without NuGet. */
export function nugetMenuItems(tabId: string, row: ExplorerRow, t: Translate): MenuItem[] {
  const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  if (!workspace || workspace.kind === 'folder') return [];
  switch (row.kind) {
    case 'solution':
      return [
        {
          label: t('nuget.menu.manageSolution'),
          icon: <Package size={ICON} />,
          onClick: () => manage(tabId),
        },
      ];
    case 'project':
      return row.path
        ? [
            {
              label: t('nuget.menu.manage'),
              icon: <Package size={ICON} />,
              onClick: () => manage(tabId, row.path),
            },
          ]
        : [];
    case 'dep-group': {
      const target = parse(row);
      return row.group === 'packages' && target
        ? [
            {
              label: t('nuget.menu.manage'),
              icon: <Package size={ICON} />,
              onClick: () => manage(tabId, target.project),
            },
          ]
        : [];
    }
    case 'dep-package': {
      const target = parse(row);
      if (!target) return [];
      const { project, name } = target;
      const meta = useNuget.getState().of(tabId).metadata[name.toLowerCase()];
      const installed = requestedVersion(row.detail);
      const latest = latestOf(meta, !!installed?.includes('-'));
      const outdated = !!latest && !!installed && compareVersions(installed, latest) < 0;
      return [
        {
          label: t('nuget.menu.show'),
          icon: <Package size={ICON} />,
          onClick: () => manage(tabId, project, name),
        },
        !row.ignored &&
          outdated && {
            label: t('nuget.menu.update', { version: latest }),
            icon: <ArrowUpCircle size={ICON} />,
            onClick: () =>
              void useNuget.getState().apply(tabId, [
                {
                  project: absoluteProject(workspace.root, project),
                  action: 'update',
                  id: name,
                  version: latest,
                },
              ]),
          },
        !row.ignored && {
          label: t('nuget.menu.remove'),
          icon: <PackageMinus size={ICON} />,
          danger: true,
          onClick: async () => {
            const ok = await askConfirm({
              title: t('nuget.confirmUninstall', { id: name, count: '1' }),
              confirmLabel: t('nuget.actions.uninstall'),
              danger: true,
            });
            if (ok)
              await useNuget.getState().apply(tabId, [
                {
                  project: absoluteProject(workspace.root, project),
                  action: 'uninstall',
                  id: name,
                },
              ]);
          },
        },
      ];
    }
    default:
      return [];
  }
}
