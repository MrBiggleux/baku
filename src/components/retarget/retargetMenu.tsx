// Explorer entry of the retargeting (issue #36): on the solution and on a .NET project.
import { Crosshair } from 'lucide-react';
import type { Translate } from '../../i18n';
import type { MenuItem } from '../../lib/contextMenu';
import { nugetContext } from '../../store/nuget';
import { useRetarget } from '../../store/retarget';

/** "Change target framework…" of the solution, or of a project (`project`: relative path). */
export function retargetMenuItem(tabId: string, t: Translate, project?: string): MenuItem[] {
  if (!nugetContext(tabId)) return [];
  return [
    {
      label: t('retarget.menu'),
      icon: <Crosshair size={14} />,
      onClick: () =>
        useRetarget.getState().open({ tabId, projects: project ? [project] : undefined }),
    },
  ];
}
