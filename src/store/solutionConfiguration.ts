// The solution configuration (`Release|x64`) last chosen for each workspace, saved with Baku's
// state: a solution opened again (or Baku started again) builds, evaluates and runs with it, as
// the startup project and its launch profile are remembered by the debug store.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface SolutionConfigurationState {
  /** By workspace path. */
  chosen: Record<string, string>;
  remember(workspace: string, configuration: string): void;
}

export const useSolutionConfiguration = create<SolutionConfigurationState>()(
  persist(
    (set) => ({
      chosen: {},
      remember: (workspace, configuration) =>
        set((s) =>
          s.chosen[workspace] === configuration
            ? s
            : { chosen: { ...s.chosen, [workspace]: configuration } },
        ),
    }),
    { name: 'baku.solutionConfiguration', version: 1 },
  ),
);

/**
 * The configuration a workspace uses when its tab has chosen none: the one remembered while the
 * solution still has it, else its first one.
 */
export function rememberedConfiguration(
  workspace: { path: string; solution: { configurations: readonly string[] } } | null,
): string | undefined {
  if (!workspace) return undefined;
  const list = workspace.solution.configurations;
  const saved = useSolutionConfiguration.getState().chosen[workspace.path];
  return saved && list.includes(saved) ? saved : list[0];
}
