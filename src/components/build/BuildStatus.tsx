// Build items of the status bar (issue #23): the state of the tab's build: running, or the result
// of the last one (a click shows the Error List, or the output while it runs). The solution
// configuration is in the title bar, next to the build commands (ConfigurationSelect.tsx).
import { CircleCheck, CircleSlash, CircleX, Loader2 } from 'lucide-react';
import { useT } from '../../i18n';
import type { Workspace } from '../../lib/types';
import { BUILD_CHANNEL, useTabBuild } from '../../store/build';
import { useLayout } from '../../store/layout';
import { useOutput } from '../../store/output';
import { BuildResultText } from './BuildResultText';
import { CompileCheckBadge } from './CompileCheckBadge';

export function BuildStatus({ tabId, workspace }: { tabId: string; workspace: Workspace }) {
  const t = useT();
  const build = useTabBuild(tabId);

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
    </>
  );
}
