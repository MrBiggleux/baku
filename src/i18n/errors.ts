// From Gitsune ae9906a `src/i18n/errors.ts` and Inkoi d5ddf2a `src/i18n/errors.ts`; differences:
// English comments, short variant without subject (`errors.bare.<code>`, as Inkoi's
// `errorsBare`), unknown codes named in the message (as Inkoi). Only depends on types: the
// engines (`lib/backend/tauri.ts`, `demo.ts`) may import it (ENGINE_DEPENDENCIES, vite.config.ts).
import type { MessageKey, Translate } from './index';

/**
 * `198.18.0.12 benchmark; 10.1.2.3 private` (detail of a `blocked` error, bestiaire-net) →
 * addresses and categories. Same format as `parseBlockedAddresses` of @bestiaire/connectors,
 * repeated here because this module may only import types (see above).
 */
function blockedAddresses(detail: string): { ip: string; category: string }[] {
  const entries = detail.split('; ').map((entry) => entry.split(' '));
  // An address has dots (IPv4) or colons (IPv6), a category is a kebab-case code.
  const valid = ([ip, category]: string[]) =>
    /^[0-9a-f.:]+$/i.test(ip ?? '') && /[.:]/.test(ip) && /^[a-z-]+$/.test(category ?? '');
  return entries.every((parts) => parts.length === 2 && valid(parts))
    ? entries.map(([ip, category]) => ({ ip, category }))
    : [];
}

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
    // An EF model that cannot be read here (ADR 0018): the reason is a code, said in full.
    // Tests of a legacy .NET Framework project that cannot run here: the same.
    const reasons: Record<string, string> = {
      'ef-unsupported': 'efUnsupported',
      'tests-netfx': 'testsNetfx',
    };
    const reason =
      error.detail && reasons[error.code]
        ? translated(`errors.${reasons[error.code]}.${error.detail}`, {
            subject: error.subject ?? '',
          })
        : undefined;
    if (reason) return reason;
    if (!error.detail || error.detail === text) return text;
    // Refused addresses: each with what it is (a corporate proxy's range…), not the raw detail.
    const refused = error.code === 'blocked' ? blockedAddresses(error.detail) : [];
    if (refused.length) {
      const addresses = refused
        .map(({ ip, category }) => {
          const kind =
            translated(`errors.blockedCategory.${category}`) ??
            translated('errors.blockedCategory.reserved');
          return kind ? `${ip} (${kind})` : ip;
        })
        .join(', ');
      return t('errors.withDetail', {
        message: text,
        detail: t('errors.blockedAddresses', { addresses }),
      });
    }
    return t('errors.withDetail', { message: text, detail: error.detail });
  }
  if (error instanceof Error) return error.message;
  return String(error);
}
