// The solution configuration of a tab (`Debug|Any CPU`), next to the build and start commands of
// the title bar, as in Visual Studio; the last item opens the configuration manager.
import { useT } from '../../i18n';
import type { Workspace } from '../../lib/types';
import { configurationOf, useBuild, useTabBuild } from '../../store/build';
import { useProjectDialogs } from '../../store/projectDialogs';
import { Select } from '../Select';

/** Item of the list that opens the configuration manager. */
const MANAGE = '\u0000manage';

export function ConfigurationSelect({ tabId, workspace }: { tabId: string; workspace: Workspace }) {
  const t = useT();
  const build = useTabBuild(tabId);
  const configurations = workspace.solution.configurations;
  if (!configurations.length) return null;
  return (
    <Select
      className="debug-configuration"
      aria-label={t('build.configuration')}
      title={t('build.configuration')}
      value={configurationOf(build, workspace)}
      options={[
        ...configurations.map((c) => ({ value: c, label: c })),
        ...(workspace.kind === 'sln' || workspace.kind === 'slnx'
          ? (['-', { value: MANAGE, label: t('dotnet.configurations.manage') }] as const)
          : []),
      ]}
      onChange={(value) =>
        value === MANAGE
          ? useProjectDialogs.getState().openConfigurations(tabId)
          : useBuild.getState().setConfiguration(tabId, value)
      }
      disabled={!!build.running}
    />
  );
}
