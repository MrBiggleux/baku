// Contract of the AI chat panel (issue #58) with the engine: the commands of
// `src-tauri/src/ai.rs` over the Bestiaire kit's `bestiaire-ai`. Types only (the engines import
// it): the shapes are the kit's (`@bestiaire/ai`).
import type {
  AiKeyStatus,
  AiPolicy,
  AiProvider,
  AiRequest,
  AiStreamChunk,
  AiTarget,
  CopilotStatus,
  DeviceCode,
  Reply,
} from '@bestiaire/ai';

export interface AiBackend {
  /** Workstation policy (`BAKU_AI`): AI off, or the local model only. */
  policy(): Promise<AiPolicy>;
  /** Providers with a key in the system keychain (never the keys themselves). */
  keyStatus(): Promise<AiKeyStatus>;
  /** Saves a key in the keychain (`null` or empty: removes it). */
  setKey(provider: AiProvider, key: string | null): Promise<void>;
  /** Checks the typed key, or else the saved one (Claude, OpenAI, Gemini). */
  check(provider: AiProvider, key: string | null): Promise<void>;
  /** Models of a service, a local server or a compatible endpoint (a connection test). */
  models(target: AiTarget, key: string | null): Promise<string[]>;
  /**
   * One turn of the conversation as the request `opId` (cancelled by `cancel`): text and tool
   * calls through `onChunk` as they come, then the whole reply.
   */
  stream(
    opId: string,
    target: AiTarget,
    request: AiRequest,
    onChunk: (chunk: AiStreamChunk) => void,
  ): Promise<Reply>;
  /** Stops a request (the text received is kept: the reply says `cancelled`). */
  cancel(opId: string): Promise<void>;
  /** GitHub Copilot CLI: installed, version, account. */
  copilotStatus(): Promise<CopilotStatus>;
  /** Signs the Copilot CLI in: the device code comes through `onCode`. */
  copilotLogin(onCode: (code: DeviceCode) => void): Promise<void>;
  copilotLoginCancel(): Promise<void>;
}
