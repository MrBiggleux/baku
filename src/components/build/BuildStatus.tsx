// Build items of the status bar (issue #23): the solution configuration of the tab (a `Select`,
// remembered per main tab) and the state of its build: running, or the result of the last one
// (a click shows the Error List, or the output while it runs).
import { CircleCheck, CircleSlash, CircleX, Hammer, Loader2 } from 'lucide-react';
import { useT } from '../../i18n';
import type { Workspace } from '../../lib/types';
import { BUILD_CHANNEL, configurationOf, useBuild, useTabBuild } from '../../store/build';
import { useLayout } from '../../store/layout';
import { useOutput } from '../../store/output';
import { useProjectDialogs } from '../../store/projectDialogs';
import { Select } from '../Select';
import { BuildResultText } from './BuildResultText';
import { CompileCheckBadge } from './CompileCheckBadge';

/** Item of the configuration list that opens the configuration manager. */
const MANAGE = '\u0000manage';

const openConfigurations = (tabId: string) =>
  useProjectDialogs.getState().openConfigurations(tabId);

export function BuildStatus({ tabId, workspace }: { tabId: string; workspace: Workspace }) {
  const t = useT();
  const build = useTabBuild(tabId);
  const configurations = workspace.solution.configurations;
  const configuration = configurationOf(build, workspace);

  let state = null;
  if (build.running)
    state = (
      <button
        type="button"
        className="status-item"
        onClick={() => {
          useOutput.getState().activate(tabId, BUILD_CHANNEL);
          useLayout.getState().show('output');
        }}
      >
        <Loader2 size={13} className="spin" aria-hidden />
        {t('build.running', {
          action: t(`build.actions.${build.running.action}`),
          target: build.running.target,
        })}
      </button>
    );
  else if (build.result) {
    const { status } = build.result;
    const Icon = status === 'succeeded' ? CircleCheck : status === 'failed' ? CircleX : CircleSlash;
    state = (
      <button
        type="button"
        className={`status-item${status === 'succeeded' ? ' ok' : status === 'failed' ? ' error' : ''}`}
        data-tip={t('build.showErrors')}
        onClick={() => useLayout.getState().show('errors')}
      >
        <Icon size={13} aria-hidden />
        <BuildResultText result={build.result} />
      </button>
    );
  }

  return (
    <>
      {/* .NET Framework outside Windows: compile check (issue #37). */}
      <CompileCheckBadge tabId={tabId} workspace={workspace} />
      {state}
      {configurations.length > 0 && (
        <span className="status-item" data-tip={t('build.configuration')}>
          <Hammer size={13} aria-hidden />
          <Select
            className="status-config"
            aria-label={t('build.configuration')}
            value={configuration}
            options={[
              ...configurations.map((c) => ({ value: c, label: c })),
              ...(workspace.kind === 'sln' || workspace.kind === 'slnx'
                ? (['-', { value: MANAGE, label: t('dotnet.configurations.manage') }] as const)
                : []),
            ]}
            onChange={(value) =>
              value === MANAGE
                ? openConfigurations(tabId)
                : useBuild.getState().setConfiguration(tabId, value)
            }
            disabled={!!build.running}
          />
        </span>
      )}
    </>
  );
}
