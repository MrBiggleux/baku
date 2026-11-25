// .NET Framework workspaces: the diagnostic of Settings › Prerequisites (`netfx_diagnose`) and
// the explicit restore of what their projects need before a build or the C# language server
// (`netfx_restore`: reference assemblies, `packages.config` packages copied into the solution's
// `packages` folder). The restore runs in the Output panel like a build; once it succeeded, the
// C# server of the tab starts again (its projects load with the packages) and the explorer's
// evaluations are read again. Loaded by `import()` on first use.
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { NetfxDiagnosis } from '../lib/types';
import { useDotnet } from './dotnet';
import { useLayout } from './layout';
import { useLsp } from './lsp';
import { useOutput } from './output';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

/** The diagnostic of a tab's workspace; `null` without a .NET Framework project. */
export async function diagnose(tabId: string): Promise<NetfxDiagnosis | null> {
  const workspace = workspaceOf(tabId);
  if (!workspace || workspace.kind === 'folder') return null;
  return backend.netfxDiagnose(workspace.path).catch(() => null);
}

/** Channel of the restore in the Output panel. */
export const RESTORE_CHANNEL = 'netfx-restore';

/**
 * Restores a tab's .NET Framework packages in the Output panel; resolves with its success
 * (`false` too when there is nothing to restore, said in a notification).
 */
export function restore(tabId: string): Promise<boolean> {
  const workspace = workspaceOf(tabId);
  if (!workspace || workspace.kind === 'folder') {
    notify.info(t('netfx.restore.nothing'));
    return Promise.resolve(false);
  }
  useLayout.getState().show('output');
  return new Promise<boolean>((resolve) => {
    let nothing = false;
    void useOutput
      .getState()
      .run({
        tabId,
        key: RESTORE_CHANNEL,
        kind: 'task',
        label: t('netfx.restore.channel'),
        cwd: workspace.root,
        start: async () => {
          const id = await backend.netfxRestore(tabId, workspace.path);
          if (id === null) {
            nothing = true;
            throw { code: 'not-found', subject: workspace.name };
          }
          return id;
        },
        onExit: (exit) => {
          const ok = exit?.code === 0;
          if (ok) {
            notify.success(t('netfx.restore.done'));
            // The packages are there: the C# server loads its projects again with them, and the
            // explorer reads its evaluations again.
            if (useLsp.getState().tabs[tabId]?.csharp)
              void backend.lspRestart(tabId, 'csharp').catch(() => {});
            useDotnet.getState().evaluate(tabId, workspace, true);
          } else if (exit) notify.error(t('netfx.restore.failed'));
          resolve(ok);
        },
      })
      .then((failure) => {
        if (!failure) return;
        if (nothing) notify.info(t('netfx.restore.nothing'));
        else notify.error(t('netfx.restore.failed'), failure);
        resolve(false);
      });
  });
}
