// Live templates of the design patterns in the editor (issue #55): `singleton`, `strategy`…
// typed at the start of a line of C# or TypeScript offer the pattern's snippet (data in
// src/templates/snippets.ts), next to the language server's suggestions.
import { t } from '../i18n';
import { PATTERN_SNIPPETS } from '../templates/snippets';
import { monaco } from './monaco';

const languages = [...new Set(PATTERN_SNIPPETS.flatMap((s) => s.languages))];

for (const language of languages)
  monaco.languages.registerCompletionItemProvider(language, {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      // Only as the first word of a line: never in the middle of an expression.
      const before = model.getLineContent(position.lineNumber).slice(0, word.startColumn - 1);
      if (before.trim()) return { suggestions: [] };
      const range = new monaco.Range(
        position.lineNumber,
        word.startColumn,
        position.lineNumber,
        word.endColumn,
      );
      return {
        suggestions: PATTERN_SNIPPETS.filter((s) => s.languages.includes(language)).map((s) => ({
          label: s.prefix,
          kind: monaco.languages.CompletionItemKind.Snippet,
          detail: t('patterns.snippet', { name: t(`patterns.snippets.${s.prefix}`) }),
          documentation: {
            value: `\`\`\`${language === 'csharp' ? 'csharp' : 'ts'}\n${s.body}\n\`\`\``,
          },
          insertText: s.body,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          range,
          sortText: `~${s.prefix}`,
        })),
      };
    },
  });
