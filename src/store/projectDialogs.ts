// Windows of the .NET project and solution editing (issues #33, #34): which one is open, for
// which tab, project or solution folder. Their chunk is loaded on the first opening (App.tsx).
import { create } from 'zustand';

/** The properties window of a project (path relative to the workspace root). */
export interface PropertiesTarget {
  tabId: string;
  project: string;
}

/** A window of the solution: new project, existing project or item, new or renamed folder. */
export type SolutionDialog =
  | { kind: 'newProject'; tabId: string; folder: string }
  | { kind: 'addExisting'; tabId: string; folder: string; items: 'project' | 'file' }
  | { kind: 'newFolder'; tabId: string; folder: string }
  | { kind: 'renameFolder'; tabId: string; folder: string };

export const useProjectDialogs = create<{
  properties: PropertiesTarget | null;
  solution: SolutionDialog | null;
  /** The configuration manager of a tab's solution. */
  configurations: { tabId: string } | null;
  /** Opened once: the chunk is loaded and stays mounted (closing animation). */
  loaded: boolean;
  openProperties(target: PropertiesTarget): void;
  openSolution(dialog: SolutionDialog): void;
  openConfigurations(tabId: string): void;
  close(): void;
}>()((set) => ({
  properties: null,
  solution: null,
  configurations: null,
  loaded: false,
  openProperties: (properties) =>
    set({ properties, solution: null, configurations: null, loaded: true }),
  openSolution: (solution) =>
    set({ solution, properties: null, configurations: null, loaded: true }),
  openConfigurations: (tabId) =>
    set({ configurations: { tabId }, properties: null, solution: null, loaded: true }),
  close: () => set({ properties: null, solution: null, configurations: null }),
}));
