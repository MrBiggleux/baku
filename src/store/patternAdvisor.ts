// The pattern advisor of the "New from pattern" dialog (issue #97, docs/templates.md): the need
// typed by the user, then suggestions from the AI (Settings › AI on: one request, the catalogue
// of the language and the project facts, no code) or from the guides (AI off). Loaded with the
// dialog only (its lazy chunk), never at start-up.
import { create } from 'zustand';
import { promptLanguage } from '@bestiaire/ai';
import { backend } from '../lib/backend';
import {
  advisorPrompt,
  advisorSystem,
  localSuggestions,
  parseAdvice,
  suggestTool,
  type Advice,
} from '../lib/templates/advisor';
import type { TemplateManifest } from '../lib/templates/manifest';
import { aiTarget, currentMissing, ensureAiStatus } from './ai';
import { useAiSettings } from './aiSettings';

export type AdvisorStatus = 'idle' | 'asking' | 'done' | 'error';

interface AdvisorState {
  need: string;
  status: AdvisorStatus;
  advice: Advice | null;
  /** Why the AI was not used (`null`: it was, or the user never asked). */
  offline: 'off' | 'missing' | null;
  error: unknown;
  setNeed(need: string): void;
  /** Suggests templates of `templates` (one language) for the need. */
  ask(templates: readonly TemplateManifest[], facts: string, language: string): Promise<void>;
  cancel(): void;
  reset(): void;
}

let running: string | null = null;
let serial = 0;

export const usePatternAdvisor = create<AdvisorState>()((set, get) => ({
  need: '',
  status: 'idle',
  advice: null,
  offline: null,
  error: null,
  setNeed: (need) => set({ need }),
  async ask(templates, facts, language) {
    const need = get().need.trim();
    if (!need || !templates.length) return;
    get().cancel();
    const mine = ++serial;
    const settings = useAiSettings.getState();
    // AI off, or not ready (no key, policy): the guides answer, nothing is sent.
    let offline: AdvisorState['offline'] = settings.enabled ? null : 'off';
    if (!offline) {
      await ensureAiStatus().catch(() => undefined);
      if (currentMissing()) offline = 'missing';
    }
    if (offline) {
      set({
        status: 'done',
        offline,
        error: null,
        advice: localSuggestions(need, templates, language),
      });
      return;
    }
    set({ status: 'asking', offline: null, error: null, advice: null });
    const target = aiTarget();
    const tools = target.provider !== 'copilot';
    const opId = `advisor-${mine}`;
    running = opId;
    try {
      const reply = await backend.ai.stream(
        opId,
        target,
        {
          system: advisorSystem(tools),
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: advisorPrompt(need, templates, facts, promptLanguage(language)),
                },
              ],
            },
          ],
          tools: tools ? [suggestTool(templates.map((m) => m.id))] : [],
          maxTokens: 2048,
        },
        () => {},
      );
      if (mine !== serial || reply.cancelled) return;
      const call = reply.toolCalls.find((c) => c.name === 'suggest_patterns');
      const advice = parseAdvice(call ? call.arguments : reply.text, templates);
      // An answer that cannot be read: the guides still answer.
      set(
        advice
          ? { status: 'done', advice }
          : { status: 'done', advice: localSuggestions(need, templates, language) },
      );
    } catch (error) {
      if (mine !== serial) return;
      set({
        status: 'error',
        error,
        advice: localSuggestions(need, templates, language),
      });
    } finally {
      if (running === opId) running = null;
    }
  },
  cancel() {
    serial++;
    if (running) void backend.ai.cancel(running);
    running = null;
    if (get().status === 'asking') set({ status: 'idle' });
  },
  reset() {
    get().cancel();
    set({ need: '', status: 'idle', advice: null, offline: null, error: null });
  },
}));
