// Settings › AI (issue #58), persisted under `baku.ai.settings`: AI on or off (off by default,
// docs/AI.md), the provider, the model of each, the addresses of a local server and of a
// compatible endpoint, and the redaction of secrets. Keys are never here: they are in the system
// keychain, and the UI only knows whether one is saved (store/ai.ts). A store of its own, not a
// part of store/settings.ts: nothing of the AI layer is read at start-up.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AiProvider } from '@bestiaire/ai';

export interface AiSettingsState {
  /** AI turned on: the panel, its actions and commands work. Off: nothing is ever sent. */
  enabled: boolean;
  provider: AiProvider;
  /** Model chosen per provider (absent: the catalogue's default). */
  models: Partial<Record<AiProvider, string>>;
  /** Address of the local server (empty: LM Studio's default). */
  localUrl: string;
  /** Address of the OpenAI-compatible endpoint. */
  compatibleUrl: string;
  /** Secrets masked before anything is sent (on by default). */
  redact: boolean;
  /** The active editor's file, selection and diagnostics offered as context chips. */
  autoContext: boolean;
  set: (patch: Partial<Omit<AiSettingsState, 'set'>>) => void;
}

export const useAiSettings = create<AiSettingsState>()(
  persist(
    (set) => ({
      enabled: false,
      provider: 'anthropic',
      models: {},
      localUrl: '',
      compatibleUrl: '',
      redact: true,
      autoContext: true,
      set: (patch) => set(patch),
    }),
    { name: 'baku.ai.settings', version: 1 },
  ),
);
