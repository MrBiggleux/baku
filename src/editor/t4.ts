// T4 text templates in the editor (lib/t4.ts): completion of the directives, their attributes
// and values with their documentation, snippets of the blocks, hover on a directive or an
// attribute, and the problems found while typing (markers, owner `t4`). The transformation
// errors of dotnet-t4 come as markers too (owner `t4-transform`, store/t4.ts).
import { t } from '../i18n';
import {
  contextAt,
  directivesOf,
  problemsOf,
  T4_DIRECTIVE_NAMES,
  T4_DIRECTIVES,
  type T4Directive,
  type T4Error,
} from '../lib/t4';
import { onT4Errors } from '../lib/t4Errors';
import { monaco } from './monaco';

const LANGUAGE = 't4';
const { CompletionItemKind: Kind, CompletionItemInsertTextRule: Rule } = monaco.languages;

type SnippetKey = 'header' | 'block' | 'expression' | 'feature' | 'foreach';
const SNIPPETS: [SnippetKey, string, string][] = [
  [
    'header',
    'tt',
    '<#@ template language="C#" hostspecific="${1|false,true|}" #>\n<#@ output extension="${2:.cs}" #>\n<#@ import namespace="System.Linq" #>\n$0',
  ],
  ['block', '<#', '<# $0 #>'],
  ['expression', '<#=', '<#= $0 #>'],
  ['feature', '<#+', '<#+\n\t$0\n#>'],
  ['foreach', 'foreach', '<# foreach (var ${1:item} in ${2:items}) { #>\n$0\n<# } #>'],
];

/** Attributes with a documentation (`t4.attributes.*`). */
const ATTRIBUTES = [
  'language',
  'hostspecific',
  'debug',
  'inherits',
  'extension',
  'encoding',
  'name',
  'namespace',
  'file',
  'once',
  'type',
  'visibility',
  'linePragmas',
  'culture',
  'compilerOptions',
] as const;
type AttributeKey = (typeof ATTRIBUTES)[number];

const directiveDoc = (name: string) =>
  name in T4_DIRECTIVES ? t(`t4.directives.${name as T4Directive}`) : undefined;
const attributeDoc = (name: string) =>
  (ATTRIBUTES as readonly string[]).includes(name)
    ? t(`t4.attributes.${name as AttributeKey}`)
    : undefined;

monaco.languages.registerCompletionItemProvider(LANGUAGE, {
  triggerCharacters: ['@', ' ', '"', '#'],
  provideCompletionItems(model, position) {
    const text = model.getValue();
    const context = contextAt(text, model.getOffsetAt(position));
    const word = model.getWordUntilPosition(position);
    const range = new monaco.Range(
      position.lineNumber,
      word.startColumn,
      position.lineNumber,
      word.endColumn,
    );
    switch (context.kind) {
      case 'directive':
        return {
          suggestions: T4_DIRECTIVE_NAMES.map((name) => ({
            label: name,
            kind: Kind.Keyword,
            documentation: directiveDoc(name),
            insertText: name,
            range,
          })),
        };
      case 'attribute': {
        const known = T4_DIRECTIVES[context.directive as T4Directive] ?? {};
        return {
          suggestions: Object.keys(known)
            .filter((a) => !context.present.includes(a))
            .map((attribute) => ({
              label: attribute,
              kind: Kind.Property,
              documentation: attributeDoc(attribute),
              insertText: `${attribute}="$1"`,
              insertTextRules: Rule.InsertAsSnippet,
              range,
              command: { id: 'editor.action.triggerSuggest', title: '' },
            })),
        };
      }
      case 'value': {
        const values = T4_DIRECTIVES[context.directive as T4Directive]?.[context.attribute] ?? [];
        return {
          suggestions: values.map((value) => ({
            label: value,
            kind: Kind.Value,
            insertText: value,
            range,
          })),
        };
      }
      case 'code':
        return { suggestions: [] };
      default: {
        // In the text: the snippets of the blocks.
        const line = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
        const typed = /(<#[@=+]?|\w+)$/.exec(line)?.[0] ?? '';
        const snippetRange = new monaco.Range(
          position.lineNumber,
          position.column - typed.length,
          position.lineNumber,
          position.column,
        );
        return {
          suggestions: SNIPPETS.map(([key, prefix, body]) => ({
            label: prefix,
            kind: Kind.Snippet,
            detail: t(`t4.snippets.${key}`),
            documentation: {
              value: `\`\`\`\n${body.replace(/\$\{\d+[:|]?([^}|]*)[^}]*\}|\$\d/g, '$1')}\n\`\`\``,
            },
            insertText: body,
            insertTextRules: Rule.InsertAsSnippet,
            range: snippetRange,
          })),
        };
      }
    }
  },
});

monaco.languages.registerHoverProvider(LANGUAGE, {
  provideHover(model, position) {
    const offset = model.getOffsetAt(position);
    for (const directive of directivesOf(model.getValue())) {
      if (offset < directive.block.start || offset > directive.block.end) continue;
      const at = (start: number, length: number) =>
        offset >= start && offset <= start + length
          ? new monaco.Range(
              model.getPositionAt(start).lineNumber,
              model.getPositionAt(start).column,
              model.getPositionAt(start + length).lineNumber,
              model.getPositionAt(start + length).column,
            )
          : null;
      const nameRange = at(directive.nameStart, directive.name.length);
      if (nameRange) {
        const doc = directiveDoc(directive.name);
        return doc
          ? { range: nameRange, contents: [{ value: `**${directive.name}** — ${doc}` }] }
          : null;
      }
      for (const [attribute, start] of Object.entries(directive.attributeStarts)) {
        const range = at(start, attribute.length);
        const doc = range && attributeDoc(attribute);
        if (range && doc) return { range, contents: [{ value: `**${attribute}** — ${doc}` }] };
      }
    }
    return null;
  },
});

/** Problems of a template, as markers (after each change, a little later). */
function check(model: monaco.editor.ITextModel) {
  const markers = problemsOf(model.getValue()).map((problem) => {
    const start = model.getPositionAt(problem.start);
    const end = model.getPositionAt(problem.end);
    return {
      severity:
        problem.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      message: t(`t4.problems.${problem.code}`, { subject: problem.subject ?? '' }),
      source: 'T4',
      startLineNumber: start.lineNumber,
      startColumn: start.column,
      endLineNumber: end.lineNumber,
      endColumn: end.column,
    };
  });
  monaco.editor.setModelMarkers(model, 't4', markers);
}

function watch(model: monaco.editor.ITextModel) {
  if (model.getLanguageId() !== LANGUAGE) return;
  check(model);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const changes = model.onDidChangeContent(() => {
    clearTimeout(timer);
    timer = setTimeout(() => !model.isDisposed() && check(model), 250);
  });
  model.onWillDispose(() => {
    clearTimeout(timer);
    changes.dispose();
  });
}
monaco.editor.onDidCreateModel(watch);
monaco.editor.onDidChangeModelLanguage(({ model }) => watch(model));
monaco.editor.getModels().forEach(watch);

/** The errors of the last transformation of a template (none: cleared), as markers. */
function showTransformErrors(tabId: string, path: string, errors: readonly T4Error[]) {
  const model = monaco.editor.getModel(
    monaco.Uri.from({ scheme: 'baku', authority: tabId, path: `/${path}` }),
  );
  if (!model) return;
  monaco.editor.setModelMarkers(
    model,
    't4-transform',
    errors.map((e) => ({
      severity:
        e.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      message: e.message,
      source: 'dotnet-t4',
      startLineNumber: e.line,
      startColumn: e.column,
      endLineNumber: e.line,
      endColumn: model.getLineMaxColumn(Math.min(e.line, model.getLineCount())),
    })),
  );
}
onT4Errors(showTransformErrors);
