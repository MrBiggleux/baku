import { create } from 'zustand';

export type SettingsSection =
  | 'general'
  | 'appearance'
  // Hidden symbols, indentation and save rules (issue #63).
  | 'editor'
  // Language servers, formatters and exclusions (issue #72).
  | 'languages'
  | 'keymap'
  | 'accessibility'
  // Plugins (issue #53), and the built-in Jira, Confluence, GitHub and webhooks (issue #56).
  | 'plugins'
  // Log reception and the .NET companion (issue #60).
  | 'logs'
  // AI chat (issue #58): providers, keys, models.
  | 'ai'
  // The tools Baku and the projects need: found, missing, installed from here.
  | 'prerequisites'
  | 'about';

interface SettingsDialogState {
  open: boolean;
  section: SettingsSection;
  show: (section?: SettingsSection) => void;
  hide: () => void;
}

/** Settings window: open state and section (opened from anywhere: title bar, palette, help). */
export const useSettingsDialog = create<SettingsDialogState>()((set) => ({
  open: false,
  section: 'general',
  show: (section) => set((s) => ({ open: true, section: section ?? s.section })),
  hide: () => set({ open: false }),
}));
