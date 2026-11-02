// Properties window of a .NET project (issue #33): which project of which tab. Its chunk is
// loaded on the first opening (App.tsx).
import { create } from 'zustand';

/** The properties window of a project (path relative to the workspace root). */
export interface PropertiesTarget {
  tabId: string;
  project: string;
}

export const useProjectDialogs = create<{
  properties: PropertiesTarget | null;
  /** Opened once: the chunk is loaded and stays mounted (closing animation). */
  loaded: boolean;
  openProperties(target: PropertiesTarget): void;
  close(): void;
}>()((set) => ({
  properties: null,
  loaded: false,
  openProperties: (properties) => set({ properties, loaded: true }),
  close: () => set({ properties: null }),
}));
