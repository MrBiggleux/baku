// Argument sets of the startup projects (lib/debug/argumentSets.ts): saved with Baku's state, by
// workspace and project, chosen from the title bar, edited in ArgumentSetsDialog.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  argumentsKey,
  chosenArgs,
  chosenSet,
  NO_PROJECT_ARGUMENTS,
  savedArguments,
  type ArgumentChoice,
  type ArgumentSet,
  type ProjectArguments,
} from '../lib/debug/argumentSets';

/** What the editor opens on. */
export interface ArgumentsEditRequest {
  tabId: string;
  /** Workspace path (the key of its choices) and root (where the project is). */
  workspace: string;
  root: string;
  /** The project, relative to the root, and its name. */
  project: string;
  name: string;
  /** Launch profile chosen for it (its arguments are shown). */
  profile: string | null;
  /** Set selected first. */
  select?: string;
}

interface ArgumentSetsState {
  /** By `argumentsKey(workspace, project)` (saved). */
  projects: Record<string, ProjectArguments>;
  editing: ArgumentsEditRequest | null;
  /** Replaces a project's sets (and its choice, kept valid). */
  save(key: string, sets: readonly ArgumentSet[], choice?: ArgumentChoice): void;
  choose(key: string, choice: ArgumentChoice): void;
  edit(request: ArgumentsEditRequest | null): void;
}

export const useArgumentSets = create<ArgumentSetsState>()(
  persist(
    (set, get) => ({
      projects: {},
      editing: null,
      save(key, sets, choice) {
        const current = get().projects[key] ?? NO_PROJECT_ARGUMENTS;
        const next = savedArguments(sets, choice ?? current.choice);
        set((s) => {
          const projects = { ...s.projects };
          // Nothing left to remember: the project is forgotten.
          if (!next.sets.length && next.choice === 'profile') delete projects[key];
          else projects[key] = next;
          return { projects };
        });
      },
      choose(key, choice) {
        const current = get().projects[key] ?? NO_PROJECT_ARGUMENTS;
        get().save(key, current.sets, choice);
      },
      edit: (editing) => set({ editing }),
    }),
    {
      name: 'baku.argumentSets',
      version: 1,
      partialize: (s) => ({ projects: s.projects }),
    },
  ),
);

/** A project's sets and choice (React tip: a narrow selector with a stable empty value). */
export const useProjectArguments = (workspace: string | null | undefined, project: string | null) =>
  useArgumentSets((s) =>
    workspace && project
      ? (s.projects[argumentsKey(workspace, project)] ?? NO_PROJECT_ARGUMENTS)
      : NO_PROJECT_ARGUMENTS,
  );

/** A project's sets and choice, outside React. */
export const projectArguments = (workspace: string, project: string) =>
  useArgumentSets.getState().projects[argumentsKey(workspace, project)] ?? NO_PROJECT_ARGUMENTS;

/**
 * What F5 and Ctrl+F5 pass to the startup project: `null` keeps the launch profile's arguments;
 * `set`: the chosen set (it names the Output channel).
 */
export function startupArguments(workspace: string, project: string) {
  const current = projectArguments(workspace, project);
  return { args: chosenArgs(current), set: chosenSet(current) };
}
