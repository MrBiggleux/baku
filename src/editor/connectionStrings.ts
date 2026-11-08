// Connection strings in C# literals, JSON files (appsettings) and web.config
// (`connectionString="…"`): explained key by key on hover (password masked), keys and values
// completed for the provider, and underlined what the provider refuses (an unknown key, a value
// it cannot read) or what should not be there (a password in clear text: user secrets or an
// environment variable instead). The provider comes from the call that takes the string
// (`UseNpgsql`, `new SqlConnection`), the `providerName` of web.config, or the keys.
import { t } from '../i18n';
import {
  checkConnectionString,
  CONNECTION_KEYS,
  connectionCompletionAt,
  guessProvider,
  keyOf,
  looksLikeConnectionString,
  normalizeKey,
  parseConnectionString,
  PROVIDER_NAMES,
  providerOfCall,
  shownValue,
  type ConnectionEntry,
  type DbProvider,
} from '../lib/assist/connection';
import { enclosingCall } from '../lib/regex/locate';
import {
  attributeString,
  code,
  codeStrings,
  followMarkers,
  indexIn,
  md,
  offsetIn,
  perVersion,
  rangeOf,
  stringAt,
  type CodeString,
} from './assistShared';
import { monaco } from './monaco';

const OWNER = 'baku-connection-strings';
const LANGUAGES = ['csharp', 'csharp-scratch', 'json', 'jsonc', 'xml'];

interface FoundConnection extends CodeString {
  provider: DbProvider;
  /** How the provider was known. */
  from: 'call' | 'config' | 'keys';
  entries: ConnectionEntry[];
}

const WEB_CONFIG_PROVIDERS: [RegExp, DbProvider][] = [
  [/SqlClient/i, 'sqlserver'],
  [/Npgsql/i, 'postgres'],
  [/MySql/i, 'mysql'],
  [/SQLite/i, 'sqlite'],
  [/Oracle/i, 'oracle'],
];

const connectionsOf = perVersion((model): FoundConnection[] => {
  const text = model.getValue();
  const language = model.getLanguageId();
  const out: FoundConnection[] = [];
  const add = (s: CodeString, provider: DbProvider | null, from: FoundConnection['from']) => {
    const entries = parseConnectionString(s.decoded.text);
    out.push({
      ...s,
      provider: provider ?? guessProvider(entries),
      from: provider ? from : 'keys',
      entries,
    });
  };
  if (language === 'xml') {
    for (const m of text.matchAll(/\bconnectionString\s*=\s*"([^"]*)"/g)) {
      const start = m.index! + m[0].indexOf('"') + 1;
      const s = attributeString(start, m[1]);
      if (!looksLikeConnectionString(s.decoded.text)) continue;
      // `providerName="…"` of the same element.
      const element = text.slice(text.lastIndexOf('<', m.index!), text.indexOf('>', m.index!));
      const name = /providerName\s*=\s*"([^"]*)"/.exec(element)?.[1] ?? '';
      add(s, WEB_CONFIG_PROVIDERS.find(([re]) => re.test(name))?.[1] ?? null, 'config');
    }
    return out;
  }
  for (const s of codeStrings(text, language)) {
    if (s.interpolated || !looksLikeConnectionString(s.decoded.text)) continue;
    const call = language.startsWith('csharp') ? enclosingCall(text, s.start) : null;
    add(s, call ? providerOfCall(call.name) : null, 'call');
  }
  return out;
});

/** A value written as a placeholder, not a password (`{password}`, `${DB_PASSWORD}`, `***`). */
const isPlaceholder = (value: string) =>
  /^(\{.*\}|\$\{.*\}|\$\(.*\)|%.*%|__.*__|<.*>|\*+|#\{.*\}#?)$/.test(value.trim());

function markersOf(model: monaco.editor.ITextModel): monaco.editor.IMarkerData[] {
  const markers: monaco.editor.IMarkerData[] = [];
  const source = t('assist.connection.source');
  for (const c of connectionsOf(model)) {
    const range = (start: number, end: number) =>
      rangeOf(model, offsetIn(c, start), offsetIn(c, Math.max(end, start + 1)));
    for (const p of checkConnectionString(c.entries, c.provider)) {
      const e = p.entry;
      if (p.code === 'unknown-key')
        markers.push({
          severity: monaco.MarkerSeverity.Warning,
          message: t('assist.connection.unknownKey', {
            key: e.key,
            provider: PROVIDER_NAMES[c.provider],
          }),
          source,
          code: 'unknown-key',
          ...range(e.keyStart, e.keyEnd),
        });
      else if (p.code === 'bad-value')
        markers.push({
          severity: monaco.MarkerSeverity.Warning,
          message: t(`assist.connection.badValue.${p.expected}`, {
            key: e.key,
            values: (p.values ?? []).join(', '),
          }),
          source,
          code: 'bad-value',
          ...range(e.valueStart, e.valueEnd),
        });
      else if (p.code === 'duplicate')
        markers.push({
          severity: monaco.MarkerSeverity.Info,
          message: t('assist.connection.duplicate', { key: e.key }),
          source,
          ...range(e.keyStart, e.keyEnd),
        });
    }
    for (const e of c.entries) {
      const k = keyOf(c.provider, e.key);
      if (k?.kind === 'secret' && e.value && !isPlaceholder(e.value))
        markers.push({
          severity: monaco.MarkerSeverity.Info,
          message: t('assist.connection.clearPassword'),
          source,
          code: 'clear-password',
          ...range(e.valueStart, e.valueEnd),
        });
    }
  }
  return markers;
}

followMarkers(OWNER, LANGUAGES, markersOf);

/* Hover. */

const explain = (provider: DbProvider, key: string) => {
  const k = keyOf(provider, key);
  return k ? t(`assist.connection.keys.${k.id}` as never) : t('assist.connection.notSupported');
};

function hoverFor(model: monaco.editor.ITextModel, offset: number): monaco.languages.Hover | null {
  const c = stringAt(connectionsOf(model), offset);
  if (!c) return null;
  const at = indexIn(c, offset);
  const header = `**${md(t('assist.connection.title'))}** · ${md(PROVIDER_NAMES[c.provider])}`;
  const how = md(t(`assist.connection.from.${c.from}`));
  const rows = c.entries
    .filter((e) => e.key)
    .map((e) => {
      const here = at >= e.start && at <= e.end;
      const name = here ? `**${md(e.key)}**` : md(e.key);
      const value = e.value ? code(shownValue(c.provider, e)) : '';
      return `| ${name} | ${value} | ${md(explain(c.provider, e.key))} |`;
    });
  const table = [
    `| ${md(t('assist.connection.key'))} | ${md(t('assist.connection.value'))} | ${md(t('assist.connection.meaning'))} |`,
    '|---|---|---|',
    ...rows,
  ].join('\n');
  return {
    range: rangeOf(model, c.contentStart, c.contentEnd),
    contents: [{ value: [header, `*${how}*`, table].join('\n\n') }],
  };
}

/* Completion. */

const completions: monaco.languages.CompletionItemProvider = {
  triggerCharacters: [';', '=', '"'],
  provideCompletionItems(model, position) {
    const offset = model.getOffsetAt(position);
    const c = stringAt(connectionsOf(model), offset);
    if (!c) return { suggestions: [] };
    const at = connectionCompletionAt(c.decoded.text, indexIn(c, offset));
    if (!at) return { suggestions: [] };
    const range = rangeOf(model, offsetIn(c, at.from), offsetIn(c, at.to));
    if (at.part === 'key')
      return {
        suggestions: CONNECTION_KEYS[c.provider]
          .filter(
            (k) =>
              !at.present.includes(normalizeKey(k.name)) &&
              !k.synonyms.some((s) => at.present.includes(normalizeKey(s))),
          )
          .map((k, n) => ({
            label: { label: k.name, description: k.synonyms.join(', ') || undefined },
            kind: monaco.languages.CompletionItemKind.Property,
            detail: PROVIDER_NAMES[c.provider],
            documentation: t(`assist.connection.keys.${k.id}` as never),
            insertText: `${k.name}=`,
            command:
              k.kind === 'bool' || k.kind === 'enum'
                ? { id: 'editor.action.triggerSuggest', title: '' }
                : undefined,
            range,
            sortText: `!${String(n).padStart(3, '0')}`,
          })),
      };
    const k = keyOf(c.provider, at.key);
    const values = k?.kind === 'bool' ? ['true', 'false'] : (k?.values ?? []);
    return {
      suggestions: values.map((v, n) => ({
        label: v,
        kind: monaco.languages.CompletionItemKind.EnumMember,
        detail: k?.name,
        insertText: v,
        range,
        sortText: `!${String(n).padStart(3, '0')}`,
      })),
    };
  },
};

for (const language of LANGUAGES) {
  monaco.languages.registerHoverProvider(language, {
    provideHover: (model, position) => hoverFor(model, model.getOffsetAt(position)),
  });
  monaco.languages.registerCompletionItemProvider(language, completions);
}
