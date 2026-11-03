// Retargeting of a solution (issue #36): which tab the window is open for and on which
// projects, and the operation itself: the host writes everything or nothing, then the explorer
// and the NuGet manager read the projects again and the packages are restored in the Output
// panel. The window's chunk is loaded on its first opening (RetargetHost, `React.lazy`).
import { create } from 'zustand';
import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { backend } from '../lib/backend';
import type { NugetProject } from '../lib/nuget/types';
import type { RetargetRequest, RetargetResult } from '../lib/retarget/types';
import { useDotnet } from './dotnet';
import { nugetContext, useNuget } from './nuget';
import { errorText, notify } from './toasts';

export interface RetargetTarget {
  tabId: string;
  /** Projects ticked at first (relative paths); the whole solution when absent. */
  projects?: string[];
  /** Each opening reads the projects again (set by `open`). */
  opening?: number;
}

interface RetargetState {
  target: RetargetTarget | null;
  /** Opened once: the chunk is loaded and stays mounted (closing animation). */
  loaded: boolean;
  open(target: RetargetTarget): void;
  close(): void;
}

let openings = 0;

export const useRetarget = create<RetargetState>()((set) => ({
  target: null,
  loaded: false,
  open: (target) => set({ target: { ...target, opening: ++openings }, loaded: true }),
  close: () => set({ target: null }),
}));

/** Message of a failure: what the host said (a project file, a feed), else the engine's text. */
export function retargetErrorText(error: unknown): string {
  if (isEngineError(error) && error.code === 'dotnet-host-failed' && error.detail)
    return error.detail;
  return errorText(error);
}

/**
 * Applies a retargeting; answers the result, or null when it failed (the host put every file
 * back). Then: evaluations and NuGet projects read again, `dotnet restore` of what changed.
 */
export async function applyRetarget(
  tabId: string,
  target: string,
  request: RetargetRequest,
): Promise<RetargetResult | null> {
  const context = nugetContext(tabId);
  if (!context) return null;
  let result: RetargetResult;
  try {
    result = await backend.retarget(tabId, context.workspace.path, request);
  } catch (error) {
    notify.error(t('retarget.failed'), retargetErrorText(error));
    return null;
  }
  const count = String(request.changes.length);
  const details = [
    t('retarget.written', { count: String(result.written.length) }),
    result.reinstall.length
      ? t('retarget.reinstall', {
          count: String(result.reinstall.length),
          packages: result.reinstall.map((r) => r.id).join(', '),
        })
      : '',
  ].filter(Boolean);
  notify.success(t('retarget.applied', { count, target }), details.join('\n'), {
    source: context.workspace.name,
  });
  useDotnet.getState().evaluate(tabId, context.workspace, true);
  const nuget = useNuget.getState();
  if (nuget.of(tabId).projects) void nuget.load(tabId, true);
  if (result.restore.length) {
    // `dotnet restore` of the solution (or of the projects of a project opened alone).
    const restored: NugetProject[] = result.restore.map((path) => ({
      path: `${context.root}/${path}`,
      style: 'packageReference',
      targetFrameworks: [],
      packages: [],
    }));
    await nuget.restore(tabId, restored);
  }
  return result;
}
