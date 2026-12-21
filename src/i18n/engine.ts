// From Inkoi d5ddf2a `src/bestiaire/i18n/index.ts` (itself from Gitsune `src/i18n/index.ts` and
// `languages.ts`); differences: English comments, lives in `src/i18n/` until the shared
// Bestiaire packages exist (ADR 0004). Texts, flags and the language setting stay in the app.
// Every language may be loaded on demand, the reference too (its type still defines the keys):
// the fallback is the last texts loaded, and `extendLanguage` completes a language's texts.
import { useCallback, useSyncExternalStore, type ComponentType } from 'react';

/**
 * Typed translations: the type of the reference language (English for Baku) defines the keys.
 *
 * - A value is a text with `{name}` variables, or an object `{ one, few?, other }` for plurals,
 *   chosen from `count` with the rules of the language (`few`: Serbian, "2 fajla").
 * - Every other language must provide all the keys of the reference (type `Widen<typeof ref>`),
 *   otherwise TypeScript refuses to compile; an unknown key passed to `t` does not compile either.
 * - Numbers passed as variables are formatted for the language.
 */

export type Plural = { one: string; few?: string; other: string };
export type Leaf = string | Plural;

/** Same shape as the reference, with any texts (and `few` optional). */
export type Widen<T> = {
  [K in keyof T]: T[K] extends string ? string : T[K] extends Plural ? Plural : Widen<T[K]>;
};

/** Every possible key: 'settings.language', 'errors.not-found'… (auto-completed). */
export type Paths<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends Leaf ? `${P}${K}` : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];

export type Params = Record<string, string | number>;

export interface LanguageInfo<M = unknown> {
  code: string;
  /** Name of the language in that language. */
  name: string;
  /** Locale for numbers and dates (`Intl`). */
  locale: string;
  /**
   * SVG flag: identical on Windows, macOS and Linux (emoji flags are not drawn on Windows,
   * which shows two letters instead).
   */
  flag: ComponentType<{ title?: string; className?: string }>;
  /** Its texts: given (the reference), or loaded by `load` on first use. */
  messages?: M;
  /** Loads the texts of a language that is not bundled at start-up (`import()`). */
  load?: () => Promise<M>;
}

/** `Ref`: the type of the reference texts (English), which defines the keys. */
export interface I18nOptions<Ref, Code extends string> {
  /** The first one is used for an unknown code. */
  languages: readonly (LanguageInfo<Widen<Ref>> & { code: Code })[];
  /** Current language, outside components (stores, actions). */
  getLanguage: () => string;
  /** Current language in a component: a hook subscribed to it. */
  useLanguage: () => string;
}

function lookup(messages: unknown, key: string): Leaf | undefined {
  let node = messages;
  for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
  return typeof node === 'string' || (typeof node === 'object' && node !== null && 'other' in node)
    ? (node as Leaf)
    : undefined;
}

/** System language among `codes` if it is there, otherwise `fallback`. */
export function systemLanguage<Code extends string>(codes: readonly Code[], fallback: Code): Code {
  const preferred =
    typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  for (const tag of preferred) {
    const match = codes.find((code) => tag.toLowerCase().startsWith(code));
    if (match) return match;
  }
  return fallback;
}

export function createI18n<Ref, Code extends string>(options: I18nOptions<Ref, Code>) {
  type Key = Paths<Ref>;
  type Translate = (key: Key, params?: Params) => string;
  type Messages = Widen<Ref>;
  const { languages, getLanguage, useLanguage } = options;
  const pluralRules = new Map<string, Intl.PluralRules>();

  const languageInfo = (code: string) => languages.find((l) => l.code === code) ?? languages[0];
  // Texts loaded on demand (`load`), and a version for the components to re-render then.
  const loaded = new Map<string, unknown>();
  let version = 0;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const messagesOf = (info: (typeof languages)[number]) => info.messages ?? loaded.get(info.code);
  /**
   * Texts shown for a language not loaded yet (the one just picked): the last ones loaded, at
   * first those given with the languages.
   */
  let fallback: unknown = languages.find((l) => l.messages)?.messages;
  /** Completions of languages not loaded yet (`extendLanguage`), applied when they load. */
  const extensions = new Map<string, ((messages: Messages) => void)[]>();

  /**
   * Loads the texts of a language (before the first render, and when the user picks another):
   * until then the reference's texts are shown.
   */
  async function loadLanguage(code: string): Promise<void> {
    const info = languageInfo(code);
    if (messagesOf(info) || !info.load) return;
    const messages = await info.load();
    for (const extend of extensions.get(info.code) ?? []) extend(messages);
    extensions.delete(info.code);
    loaded.set(info.code, messages);
    fallback = messages;
    version++;
    listeners.forEach((listener) => listener());
  }

  /**
   * Completes the texts of a language (texts only a lazy part of the app uses, kept out of the
   * language's own chunk): now if they are loaded, otherwise when they are.
   */
  function extendLanguage(code: Code, extend: (messages: Messages) => void) {
    const messages = messagesOf(languageInfo(code));
    if (messages) extend(messages as Messages);
    else extensions.set(code, [...(extensions.get(code) ?? []), extend]);
  }

  function translate(language: string, key: Key, params?: Params): string {
    const info = languageInfo(language);
    const messages = messagesOf(info);
    let value =
      (messages ? lookup(messages, key) : undefined) ??
      (fallback === undefined ? undefined : lookup(fallback, key));
    if (value === undefined) return key;
    if (typeof value !== 'string') {
      let rules = pluralRules.get(info.locale);
      if (!rules) pluralRules.set(info.locale, (rules = new Intl.PluralRules(info.locale)));
      const category = rules.select(Number(params?.count ?? 0));
      value =
        category === 'one' ? value.one : category === 'few' && value.few ? value.few : value.other;
    }
    if (!params) return value;
    return value.replace(/\{(\w+)\}/g, (match, name: string) => {
      const param = params[name];
      if (param === undefined) return match;
      return typeof param === 'number' ? param.toLocaleString(info.locale) : param;
    });
  }

  /** Translation outside components (stores, actions): current language, no subscription. */
  const t: Translate = (key, params) => translate(getLanguage(), key, params);

  /** Current locale, for `toLocaleString` and `Intl` outside components. */
  const currentLocale = () => languageInfo(getLanguage()).locale;

  /**
   * React tip: a hook subscribed to the language; the component re-renders when it changes.
   * `useCallback` keeps the same function while the language does not change (like a "pure"
   * Angular pipe, only re-evaluated when its input changes), so memoised children that receive
   * `t` as a prop are not re-rendered for nothing.
   */
  function useT(): Translate {
    const language = useLanguage();
    // React tip: `useSyncExternalStore` subscribes to a value outside React (the loaded texts).
    const loadedVersion = useSyncExternalStore(subscribe, () => version);
    return useCallback(
      (key, params) => translate(language, key, params),
      // A new function once the texts are loaded: memoised children translate again.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [language, loadedVersion],
    );
  }

  /** Current locale in a component (dates, numbers), re-rendered when the language changes. */
  function useLocale(): string {
    return languageInfo(useLanguage()).locale;
  }

  return {
    translate,
    t,
    useT,
    useLocale,
    currentLocale,
    languageInfo,
    loadLanguage,
    extendLanguage,
  };
}
