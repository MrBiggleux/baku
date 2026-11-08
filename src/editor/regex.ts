// Regular expressions in the code (C#, TypeScript / JavaScript, HTML): found by
// lib/regex/locate.ts, they get
// - a hover that explains them element by element, with their options and their faults;
// - their faults underlined as you type (Baku's parser of both flavours, and for C# .NET itself
//   through the workspace host, the reference for what `new Regex` refuses);
// - completion inside them (escapes after `\`, groups after `(?`, names, categories, common
//   patterns in an empty one, `$1` / `${name}` in a replacement), written with the literal's
//   escaping (`\\d` in a C# string);
// - quick actions: test it (the tester writes it back), convert a C# string to verbatim or raw,
//   restore the backslashes a JavaScript string drops.
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { registerCommands } from '../lib/commands';
import {
  regexCompletions,
  replacementCompletions,
  type RegexCompletion,
} from '../lib/regex/complete';
import { describeError, describeLine } from '../lib/regex/describe';
import { explainRegex } from '../lib/regex/explain';
import { encodeLiteral, literalOf } from '../lib/regex/literal';
import {
  findRegexes,
  patternOffset,
  regexAt,
  REGEX_LANGUAGES,
  type FoundRegex,
} from '../lib/regex/locate';
import { parseRegex, type ParsedRegex, type RegexError } from '../lib/regex/parse';
import type { RegexCheckResult } from '../lib/types';
import { useDevTools } from '../store/devTools';
import { useEditors } from '../store/editors';
import { useWorkspace } from '../store/workspace';
import { monaco } from './monaco';

const OWNER = 'baku-regex';
/** Longest file scanned (a minified bundle is skipped). */
const MAX_TEXT = 1_000_000;
const MAX_HOVER_LINES = 60;

interface Analysis {
  version: number;
  found: FoundRegex[];
  /** The parse of each pattern (`null` for a replacement). */
  parsed: (ParsedRegex | null)[];
}

const analyses = new WeakMap<monaco.editor.ITextModel, Analysis>();

/** The regular expressions of a model, parsed (kept until it changes). */
function analyse(model: monaco.editor.ITextModel): Analysis {
  const known = analyses.get(model);
  if (known && known.version === model.getVersionId()) return known;
  const text = model.getValue();
  const found = text.length > MAX_TEXT ? [] : findRegexes(text, model.getLanguageId());
  const parsed = found.map((f) =>
    f.role === 'pattern' ? parseRegex(f.pattern, f.flavour, f.options) : null,
  );
  const analysis = { version: model.getVersionId(), found, parsed };
  analyses.set(model, analysis);
  return analysis;
}

const tabOf = (model: monaco.editor.ITextModel) => ({
  tabId: model.uri.authority,
  path: model.uri.path.replace(/^\//, ''),
});

/** A range of the file from offsets. */
function rangeOf(model: monaco.editor.ITextModel, start: number, end: number) {
  const a = model.getPositionAt(start);
  const b = model.getPositionAt(Math.max(end, start));
  return new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column);
}

/** The file range of a piece of the pattern. */
function patternRange(model: monaco.editor.ITextModel, f: FoundRegex, start: number, end: number) {
  const from = f.map[Math.min(start, f.map.length - 1)];
  const to = f.map[Math.min(Math.max(end, start + 1), f.map.length - 1)];
  return rangeOf(model, from, Math.max(to, from + 1));
}

/* Markers. */

/** .NET's verdicts by `pattern\noptions`, for the C# files of a tab. */
const dotnetVerdicts = new Map<string, RegexCheckResult>();
const verdictKey = (f: FoundRegex) => `${f.pattern}\n${f.optionsText}`;
const optionNames = (f: FoundRegex) =>
  [...f.optionsText.matchAll(/RegexOptions\.(\w+)/g)].map((m) => m[1]);

function markersOf(model: monaco.editor.ITextModel): monaco.editor.IMarkerData[] {
  const { found, parsed } = analyse(model);
  const markers: monaco.editor.IMarkerData[] = [];
  found.forEach((f, k) => {
    const p = parsed[k];
    for (const lost of f.lost)
      markers.push({
        severity: monaco.MarkerSeverity.Warning,
        message: t('regex.errors.lost-backslash', { detail: lost.char }),
        source: t('regex.editor.source'),
        ...rangeOf(model, lost.offset, lost.offset + 2),
      });
    if (!p) return;
    for (const error of p.errors)
      markers.push({
        severity:
          error.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        message: describeError(error, t),
        source: t('regex.editor.source'),
        code: error.code,
        ...patternRange(model, f, error.start, error.end),
      });
    // .NET's own verdict, when Baku's parser saw nothing.
    const verdict =
      f.flavour === 'dotnet' && !p.errors.some((e) => e.severity === 'error')
        ? dotnetVerdicts.get(verdictKey(f))
        : undefined;
    if (verdict && !verdict.ok) {
      const at = Math.max(0, Math.min((verdict.offset ?? 1) - 1, f.pattern.length - 1));
      markers.push({
        severity: monaco.MarkerSeverity.Error,
        message: t('regex.errors.dotnet', { detail: verdict.message ?? verdict.error ?? '' }),
        source: '.NET',
        code: verdict.error,
        ...patternRange(model, f, at, at + 1),
      });
    }
  });
  return markers;
}

const pending = new WeakMap<monaco.editor.ITextModel, number>();

/** Asks .NET about the C# patterns it has not judged yet; the markers follow. */
async function checkWithDotnet(model: monaco.editor.ITextModel) {
  const { tabId } = tabOf(model);
  const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  if (!workspace || !/\.(sln|slnx|csproj)$/i.test(workspace.path)) return;
  const asked = analyse(model).found.filter(
    (f) => f.flavour === 'dotnet' && f.role === 'pattern' && !dotnetVerdicts.has(verdictKey(f)),
  );
  if (!asked.length) return;
  try {
    const results = await backend.checkRegexes(
      tabId,
      workspace.path,
      asked.map((f) => ({ pattern: f.pattern, options: optionNames(f) })),
    );
    asked.forEach((f, k) => results[k] && dotnetVerdicts.set(verdictKey(f), results[k]));
    if (!model.isDisposed()) monaco.editor.setModelMarkers(model, OWNER, markersOf(model));
  } catch {
    // No .NET host (no SDK, a folder): Baku's parser alone.
  }
}

function scheduleMarkers(model: monaco.editor.ITextModel) {
  window.clearTimeout(pending.get(model));
  pending.set(
    model,
    window.setTimeout(() => {
      if (model.isDisposed()) return;
      monaco.editor.setModelMarkers(model, OWNER, markersOf(model));
      if (model.getLanguageId().startsWith('csharp')) void checkWithDotnet(model);
    }, 350),
  );
}

function follow(model: monaco.editor.ITextModel) {
  const update = () => {
    if (REGEX_LANGUAGES.includes(model.getLanguageId())) scheduleMarkers(model);
    else monaco.editor.setModelMarkers(model, OWNER, []);
  };
  update();
  model.onDidChangeContent(update);
  model.onDidChangeLanguage(update);
}
monaco.editor.getModels().forEach(follow);
monaco.editor.onDidCreateModel(follow);

/* Hover. */

/** Markdown text, its specials escaped. */
const md = (s: string) => s.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, '\\$&');
/** A code span that holds any backtick. */
const code = (s: string) => {
  const ticks = '`'.repeat(Math.max(1, ...[...s.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${ticks}${s.startsWith('`') ? ' ' : ''}${s}${s.endsWith('`') ? ' ' : ''}${ticks}`;
};

function hoverFor(model: monaco.editor.ITextModel, offset: number): monaco.languages.Hover | null {
  const analysis = analyse(model);
  const f = regexAt(analysis.found, offset);
  if (!f) return null;
  const index = analysis.found.indexOf(f);
  const range = rangeOf(model, f.contentStart, f.contentEnd);
  const flavour = t(`regex.editor.flavours.${f.flavour}`);
  const parts: string[] = [];
  if (f.role === 'replacement') {
    const pattern = analysis.parsed[f.patternIndex ?? -1];
    const groups = (pattern?.groups ?? []).map((g) =>
      code(g.name ? (f.flavour === 'dotnet' ? `\${${g.name}}` : `$<${g.name}>`) : `$${g.index}`),
    );
    parts.push(`**${md(t('regex.editor.replacement'))}** · ${md(flavour)}`);
    parts.push(
      groups.length
        ? md(t('regex.editor.groups', { list: '' })) + groups.join(', ')
        : md(t('regex.editor.noGroups')),
    );
    return { range, contents: [{ value: parts.join('\n\n') }] };
  }
  const parsed = analysis.parsed[index]!;
  const header = [`**${md(t('regex.editor.title'))}**`, md(flavour)];
  if (f.optionsText) header.push(code(f.optionsText));
  if (f.anchored) header.push(md(t('regex.editor.anchored')));
  parts.push(header.join(' · '));
  const lines = explainRegex(parsed, f.options);
  const shown = lines
    .slice(0, MAX_HOVER_LINES)
    .map(
      (line) =>
        `${'  '.repeat(line.depth)}- ${code(line.source || '∅')} ${md(describeLine(line, t))}`,
    );
  if (lines.length > MAX_HOVER_LINES)
    shown.push(`- ${md(t('regex.editor.more', { count: lines.length - MAX_HOVER_LINES }))}`);
  parts.push(shown.join('\n'));
  const faults: string[] = parsed.errors.map((e: RegexError) => `- ⚠ ${md(describeError(e, t))}`);
  for (const lost of f.lost)
    faults.push(`- ⚠ ${md(t('regex.errors.lost-backslash', { detail: lost.char }))}`);
  if (faults.length) parts.push(faults.join('\n'));
  const args = encodeURIComponent(JSON.stringify([model.uri.toString(), offset]));
  parts.push(`[${md(t('regex.editor.test'))}](command:baku.regex.test?${args})`);
  return {
    range,
    contents: [{ value: parts.join('\n\n'), isTrusted: { enabledCommands: ['baku.regex.test'] } }],
  };
}

/* The tester. */

/** Opens the regular expression at an offset in the tester, which can write it back. */
function openInTester(model: monaco.editor.ITextModel, offset: number) {
  const f = regexAt(analyse(model).found, offset);
  if (!f || f.role !== 'pattern') return;
  const { tabId, path } = tabOf(model);
  const root = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root ?? '';
  const start = model.getPositionAt(f.contentStart);
  const end = model.getPositionAt(f.contentEnd);
  const flags = [
    f.options.ignoreCase && 'i',
    f.options.multiline && 'm',
    f.options.singleline && 's',
    f.options.unicode && 'u',
  ]
    .filter(Boolean)
    .join('');
  useDevTools.getState().show('regex', {
    regex: {
      pattern: f.pattern,
      flavour: f.flavour,
      flags,
      optionsText: f.optionsText,
      target: {
        tabId,
        path,
        root,
        start: { line: start.lineNumber - 1, character: start.column - 1 },
        end: { line: end.lineNumber - 1, character: end.column - 1 },
        original: model.getValue().slice(f.contentStart, f.contentEnd),
        encoding: f.encoding,
      },
    },
  });
}

monaco.editor.registerCommand('baku.regex.test', (_accessor, uri: string, offset: number) => {
  const model = monaco.editor.getModel(monaco.Uri.parse(uri));
  if (model) openInTester(model, offset);
});

/* Completion. */

/** Snippet text: Monaco reads `$`, `}` and `\` in it. */
const snippet = (s: string) => s.replace(/[\\$}]/g, '\\$&');

function completionItem(
  model: monaco.editor.ITextModel,
  f: FoundRegex,
  item: RegexCompletion,
  position: monaco.Position,
  order: number,
): monaco.languages.CompletionItem {
  const encode = (s: string) => encodeLiteral(s, f.encoding);
  const { insert, placeholder } = item;
  const caret = item.caret ?? insert.length;
  let text: string;
  if (placeholder) {
    text =
      snippet(encode(insert.slice(0, placeholder.start))) +
      `\${1:${snippet(encode(insert.slice(placeholder.start, placeholder.end)))}}` +
      snippet(encode(insert.slice(placeholder.end, caret))) +
      '$0' +
      snippet(encode(insert.slice(caret)));
  } else
    text = snippet(encode(insert.slice(0, caret))) + '$0' + snippet(encode(insert.slice(caret)));
  const from = model.getPositionAt(f.map[item.from]);
  const describe =
    item.kind === 'library'
      ? t(`regex.library.${item.key}` as never)
      : item.kind === 'category'
        ? (t as unknown as (k: string) => string)(`regex.categories.${item.key}`)
        : item.kind === 'replacement'
          ? t(`regex.complete.replacement.${item.key}` as never)
          : t(`regex.complete.${item.key}` as never);
  const detail = describe.startsWith('regex.') ? item.key : describe;
  return {
    label: { label: item.label, description: detail },
    kind:
      item.kind === 'library'
        ? monaco.languages.CompletionItemKind.Snippet
        : item.kind === 'group'
          ? monaco.languages.CompletionItemKind.Struct
          : item.kind === 'name' || item.kind === 'replacement'
            ? monaco.languages.CompletionItemKind.Reference
            : monaco.languages.CompletionItemKind.Operator,
    detail,
    documentation:
      item.kind === 'library'
        ? { value: `\`\`\`regex\n${item.insert}\n\`\`\`` }
        : item.needsUnicode
          ? t('regex.complete.needsUnicode')
          : undefined,
    insertText: text,
    insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
    // What was typed is written as in the literal (`\\` in a C# string): filter on that.
    filterText: item.kind === 'library' ? item.label : encode(item.insert),
    range: new monaco.Range(from.lineNumber, from.column, position.lineNumber, position.column),
    sortText: `!${String(order).padStart(3, '0')}`,
  };
}

const completions: monaco.languages.CompletionItemProvider = {
  triggerCharacters: ['\\', '?', '<', '{', '$', "'"],
  provideCompletionItems(model, position) {
    const offset = model.getOffsetAt(position);
    const analysis = analyse(model);
    const f = regexAt(analysis.found, offset);
    if (!f || offset < f.contentStart) return { suggestions: [] };
    const at = patternOffset(f, offset);
    let items: RegexCompletion[];
    if (f.role === 'replacement') {
      const groups = analysis.parsed[f.patternIndex ?? -1]?.groups ?? [];
      items = replacementCompletions(f.pattern, at, f.flavour, groups);
    } else {
      const groups = analysis.parsed[analysis.found.indexOf(f)]?.groups ?? [];
      items = regexCompletions(f.pattern, at, f.flavour, f.options, groups);
    }
    return { suggestions: items.map((item, k) => completionItem(model, f, item, position, k)) };
  },
};

/* Quick actions. */

const actions: monaco.languages.CodeActionProvider = {
  provideCodeActions(model, range) {
    const offset = model.getOffsetAt(range.getStartPosition());
    const f = regexAt(analyse(model).found, offset);
    if (!f || f.role !== 'pattern') return { actions: [], dispose: () => {} };
    const list: monaco.languages.CodeAction[] = [
      {
        title: t('regex.editor.testAction'),
        kind: 'refactor',
        command: {
          id: 'baku.regex.test',
          title: t('regex.editor.testAction'),
          arguments: [model.uri.toString(), offset],
        },
      },
    ];
    const replace = (title: string, text: string): monaco.languages.CodeAction => ({
      title,
      kind: 'refactor.rewrite',
      edit: {
        edits: [
          {
            resource: model.uri,
            versionId: model.getVersionId(),
            textEdit: { range: rangeOf(model, f.start, f.end), text },
          },
        ],
      },
    });
    if (f.encoding === 'cs-regular')
      list.push(replace(t('regex.editor.toVerbatim'), literalOf(f.pattern, 'cs-verbatim')));
    if (
      (f.encoding === 'cs-regular' || f.encoding === 'cs-verbatim') &&
      !/^"|"$|\n/.test(f.pattern)
    )
      list.push(replace(t('regex.editor.toRaw'), literalOf(f.pattern, 'cs-raw')));
    if (f.lost.length)
      list.push({
        title: t('regex.editor.fixBackslashes'),
        kind: 'quickfix',
        isPreferred: true,
        edit: {
          edits: f.lost.map((lost) => ({
            resource: model.uri,
            versionId: model.getVersionId(),
            textEdit: { range: rangeOf(model, lost.offset, lost.offset), text: '\\' },
          })),
        },
      });
    return { actions: list, dispose: () => {} };
  },
};

for (const language of REGEX_LANGUAGES) {
  monaco.languages.registerHoverProvider(language, {
    provideHover: (model, position) => hoverFor(model, model.getOffsetAt(position)),
  });
  monaco.languages.registerCompletionItemProvider(language, completions);
  monaco.languages.registerCodeActionProvider(language, actions, {
    providedCodeActionKinds: ['refactor', 'refactor.rewrite', 'quickfix'],
  });
}

/* Palette. */

function cursorRegex(): { model: monaco.editor.ITextModel; offset: number } | null {
  const tabId = useWorkspace.getState().activeId;
  const path = tabId ? useEditors.getState().of(tabId).active : null;
  if (!tabId || !path) return null;
  const editor = monaco.editor
    .getEditors()
    .find((e) => e.getModel()?.uri.authority === tabId && e.getModel()?.uri.path === `/${path}`);
  const model = editor?.getModel();
  const position = editor?.getPosition();
  if (!model || !position) return null;
  const offset = model.getOffsetAt(position);
  return regexAt(analyse(model).found, offset) ? { model, offset } : null;
}

registerCommands({
  id: 'editor.testRegex',
  label: (tr) => tr('regex.editor.testCommand'),
  group: (tr) => tr('devtools.group'),
  enabled: () => !!cursorRegex(),
  run: () => {
    const at = cursorRegex();
    if (at) openInTester(at.model, at.offset);
  },
});
