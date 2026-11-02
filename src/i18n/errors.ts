// From Gitsune ae9906a `src/i18n/errors.ts` and Inkoi d5ddf2a `src/i18n/errors.ts`; differences:
// English comments, short variant without subject (`errors.bare.<code>`, as Inkoi's
// `errorsBare`), unknown codes named in the message (as Inkoi). Only depends on types: the
// engines (`lib/backend/tauri.ts`, `demo.ts`) may import it (ENGINE_DEPENDENCIES, vite.config.ts).
import type { MessageKey, Translate } from './index';

/** Structured error returned by the engine (`baku_core::Error`, crates/baku-core/src/error.rs). */
export interface EngineError {
  code: string;
  subject?: string;
  detail?: string;
}

export const isEngineError = (error: unknown): error is EngineError =>
  typeof error === 'object' && error !== null && typeof (error as EngineError).code === 'string';

/**
 * Readable message in the current language for an engine or JavaScript error. Texts:
 * `errors.<code>` (variable `{subject}`), `errors.bare.<code>` when there is no subject,
 * `errors.unknown` and `errors.withDetail` (`locales/*\/errors.ts`).
 */
export function describeError(error: unknown, t: Translate): string {
  if (isEngineError(error)) {
    const translated = (key: string, params?: Record<string, string>) => {
      const text = t(key as MessageKey, params);
      return text === key ? undefined : text;
    };
    const text =
      (!error.subject && translated(`errors.bare.${error.code}`)) ||
      translated(`errors.${error.code}`, { subject: error.subject ?? '' }) ||
      t('errors.unknown', { subject: error.code });
    if (!error.detail || error.detail === text) return text;
    return t('errors.withDetail', { message: text, detail: error.detail });
  }
  if (error instanceof Error) return error.message;
  return String(error);
}
