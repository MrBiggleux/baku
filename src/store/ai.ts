// State of the AI layer (issue #58): the workstation policy (`BAKU_AI`), the keys saved in the
// keychain (booleans only) and GitHub Copilot CLI, read the first time they are needed; the
// target of a request from Settings › AI; whether the chat can send. Structure from Gitsune
// d1e8270 `src/store/assist.ts`; differences: English, the kit's catalogue (`@bestiaire/ai`),
// the policy read from the engine, settings in store/aiSettings.ts.
import { create } from 'zustand';
import {
  DEFAULT_LOCAL_URL,
  DEFAULT_MODELS,
  type AiKeyHolder,
  type AiKeyStatus,
  type AiPolicy,
  type AiProvider,
  type AiTarget,
  type CopilotStatus,
} from '@bestiaire/ai';
import { backend } from '../lib/backend';
import { useAiSettings, type AiSettingsState } from './aiSettings';
import { useSettingsDialog } from './settingsDialog';

interface AiState {
  policy: AiPolicy | null;
  keys: AiKeyStatus | null;
  copilot: CopilotStatus | null;
  /** Reads the policy and the keys (again). */
  load(): Promise<void>;
  loadCopilot(): Promise<void>;
}

const NO_KEYS: AiKeyStatus = {
  anthropicKey: false,
  openaiKey: false,
  geminiKey: false,
  compatibleKey: false,
};

export const useAi = create<AiState>()((set) => ({
  policy: null,
  keys: null,
  copilot: null,
  async load() {
    const [policy, keys] = await Promise.all([
      backend.ai.policy().catch((): AiPolicy => ({ disabled: false, localOnly: false })),
      backend.ai.keyStatus().catch(() => NO_KEYS),
    ]);
    set({ policy, keys });
  },
  async loadCopilot() {
    const copilot = await backend.ai
      .copilotStatus()
      .catch((): CopilotStatus => ({ installed: false, version: null, auth: null }));
    set({ copilot });
  },
}));

/** A key is saved for a provider that has one. */
export const hasKey = (keys: AiKeyStatus | null, provider: AiKeyHolder) =>
  !!keys?.[`${provider}Key`];

type Endpoints = Pick<AiSettingsState, 'localUrl' | 'compatibleUrl' | 'models'>;

/** Address of the local server (LM Studio's when none is typed). */
export const localUrlOf = (s: Pick<AiSettingsState, 'localUrl'>) =>
  s.localUrl.trim() || DEFAULT_LOCAL_URL;

/** Model asked of a provider: the chosen one, else the catalogue's default. */
export const modelOf = (s: Pick<AiSettingsState, 'models'>, provider: AiProvider) =>
  s.models[provider]?.trim() || DEFAULT_MODELS[provider];

/** What a provider still needs before the chat can send, `null` when it is ready. */
export type Missing = 'policy' | 'key' | 'copilot' | 'endpoint' | 'model' | null;

export function missingFor(
  provider: AiProvider,
  settings: Endpoints,
  state: Pick<AiState, 'policy' | 'keys' | 'copilot'>,
): Missing {
  const policy = state.policy;
  if (policy?.disabled || (policy?.localOnly && provider !== 'local')) return 'policy';
  switch (provider) {
    case 'local':
      return modelOf(settings, 'local') ? null : 'model';
    case 'compatible':
      if (!settings.compatibleUrl.trim()) return 'endpoint';
      if (!modelOf(settings, 'compatible')) return 'model';
      return hasKey(state.keys, 'compatible') ? null : 'key';
    case 'copilot':
      return state.copilot?.installed ? null : 'copilot';
    default:
      return hasKey(state.keys, provider) ? null : 'key';
  }
}

/** The request's target from the settings. */
export function aiTarget(): AiTarget {
  const settings = useAiSettings.getState();
  const provider = settings.provider;
  return {
    provider,
    model: modelOf(settings, provider),
    endpoint:
      provider === 'local'
        ? localUrlOf(settings)
        : provider === 'compatible'
          ? settings.compatibleUrl.trim()
          : null,
  };
}

/** Reads what the current provider needs (once: later calls are free). */
export async function ensureAiStatus() {
  const state = useAi.getState();
  const provider = useAiSettings.getState().provider;
  await Promise.all([
    state.policy && state.keys ? null : state.load(),
    provider === 'copilot' && !state.copilot ? state.loadCopilot() : null,
  ]);
}

/** What is missing now (after `ensureAiStatus`). */
export const currentMissing = () =>
  missingFor(useAiSettings.getState().provider, useAiSettings.getState(), useAi.getState());

/** Opens Settings › AI. */
export const openAiSettings = () => useSettingsDialog.getState().show('ai');
