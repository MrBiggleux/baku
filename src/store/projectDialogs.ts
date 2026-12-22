// Windows of the .NET project and solution editing (issues #33, #34): which one is open, for
// which tab, project or solution folder. Their chunk is loaded on the first opening (App.tsx).
import { create } from 'zustand';

/** The properties window of a project (path relative to the workspace root). */
export interface PropertiesTarget {
  tabId: string;
  project: string;
}

/** The properties window of a file of a project (paths relative to the workspace root). */
export interface FileTarget extends PropertiesTarget {
  file: string;
}

/** A window of the solution: new project, existing projects, files or folder, solution folder. */
export type SolutionDialog =
  | { kind: 'newProject'; tabId: string; folder: string }
  | { kind: 'addExisting'; tabId: string; folder: string; items: 'project' | 'file' | 'folder' }
  | { kind: 'newFolder'; tabId: string; folder: string }
  | { kind: 'renameFolder'; tabId: string; folder: string };

/** No window open. */
const NONE = {
  properties: null,
  file: null,
  solution: null,
  configurations: null,
  dependencies: null,
};

export const useProjectDialogs = create<{
  properties: PropertiesTarget | null;
  file: FileTarget | null;
  solution: SolutionDialog | null;
  /** The configuration manager of a tab's solution. */
  configurations: { tabId: string } | null;
  /** Project Dependencies and Build Order of a tab's solution (a project chosen first). */
  dependencies: { tabId: string; project?: string } | null;
  /** Opened once: the chunk is loaded and stays mounted (closing animation). */
  loaded: boolean;
  openProperties(target: PropertiesTarget): void;
  openFileProperties(target: FileTarget): void;
  openSolution(dialog: SolutionDialog): void;
  openConfigurations(tabId: string): void;
  openDependencies(tabId: string, project?: string): void;
  close(): void;
}>()((set) => ({
  ...NONE,
  loaded: false,
  openProperties: (properties) => set({ ...NONE, properties, loaded: true }),
  openFileProperties: (file) => set({ ...NONE, file, loaded: true }),
  openSolution: (solution) => set({ ...NONE, solution, loaded: true }),
  openConfigurations: (tabId) => set({ ...NONE, configurations: { tabId }, loaded: true }),
  openDependencies: (tabId, project) =>
    set({ ...NONE, dependencies: { tabId, ...(project ? { project } : {}) }, loaded: true }),
  close: () => set(NONE),
}));
