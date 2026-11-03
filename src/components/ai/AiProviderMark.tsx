// From Gitsune d1e8270 `src/components/AiProviderMark.tsx`; differences: English comments, the
// kit's `AiProvider`, logos in src/assets/ai/.
import { Cpu, Plug } from 'lucide-react';
import type { AiProvider } from '@bestiaire/ai';
import claudeLogo from '../../assets/ai/claude.svg';
import geminiLogo from '../../assets/ai/gemini.svg';
import { COPILOT_PATH, OPENAI_PATH } from './aiLogos';

/**
 * Logo of an AI provider (trademarks, to identify the service): Claude and Gemini in colour,
 * OpenAI and Copilot (black originally) follow the theme; a processor for a local model (no
 * brand: LM Studio, Ollama…), a plug for an OpenAI-compatible endpoint.
 */
export function AiProviderMark({ provider, size = 14 }: { provider: AiProvider; size?: number }) {
  return (
    <span className="ai-provider-mark" style={{ width: size, height: size }}>
      {provider === 'local' ? (
        <Cpu size={size} aria-hidden />
      ) : provider === 'compatible' ? (
        <Plug size={size} aria-hidden />
      ) : provider === 'anthropic' || provider === 'gemini' ? (
        <img src={provider === 'anthropic' ? claudeLogo : geminiLogo} alt="" draggable={false} />
      ) : (
        <svg viewBox={provider === 'openai' ? '0 0 256 260' : '0 0 24 24'} aria-hidden>
          <path fill="currentColor" d={provider === 'openai' ? OPENAI_PATH : COPILOT_PATH} />
        </svg>
      )}
    </span>
  );
}
