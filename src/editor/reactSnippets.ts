// React snippets in `.tsx` / `.jsx` (as the popular VS Code extensions offer them): `rfc` a
// function component named after its file, `us` useState, `ue` useEffect, `um` useMemo, `ucb`
// useCallback, `ur` useRef, `uctx` useContext; next to the language server's suggestions.
import { t } from '../i18n';
import { monaco } from './monaco';

/** Prefix, then the snippet (`${1:name}` placeholders; `$NAME`: the component of the file). */
type Prefix = 'rfc' | 'us' | 'ue' | 'um' | 'ucb' | 'ur' | 'uctx';
const SNIPPETS: [Prefix, string][] = [
  [
    'rfc',
    'export interface ${NAME}Props {\n\t$1\n}\n\nexport function ${NAME}({ $2 }: ${NAME}Props) {\n\treturn (\n\t\t<div>\n\t\t\t$0\n\t\t</div>\n\t);\n}\n',
  ],
  ['us', 'const [${1:value}, set${1/(.*)/${1:/capitalize}/}] = useState(${2:initial});'],
  ['ue', 'useEffect(() => {\n\t$1\n\treturn () => {\n\t\t$2\n\t};\n}, [${3}]);'],
  ['um', 'const ${1:value} = useMemo(() => ${2:compute()}, [${3}]);'],
  ['ucb', 'const ${1:handler} = useCallback((${2}) => {\n\t$0\n}, [${3}]);'],
  ['ur', 'const ${1:ref} = useRef<${2:HTMLDivElement}>(null);'],
  ['uctx', 'const ${1:value} = useContext(${2:SomeContext});'],
];

/** `order-list.tsx` → `OrderList`. */
const componentOf = (path: string) =>
  (path.split('/').pop() ?? 'Component')
    .replace(/\..*$/, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('') || 'Component';

for (const language of ['typescriptreact', 'javascriptreact'])
  monaco.languages.registerCompletionItemProvider(language, {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(
        position.lineNumber,
        word.startColumn,
        position.lineNumber,
        word.endColumn,
      );
      const name = componentOf(decodeURIComponent(model.uri.path));
      return {
        suggestions: SNIPPETS.filter(([prefix]) => prefix.startsWith(word.word)).map(
          ([prefix, body]) => {
            const text = body.replace(/\$\{NAME\}/g, name);
            return {
              label: prefix,
              kind: monaco.languages.CompletionItemKind.Snippet,
              detail: t(`editor.reactSnippets.${prefix}`),
              documentation: {
                value: `\`\`\`tsx\n${text.replace(/\$\{\d+:?([^}]*)\}|\$\d/g, '$1')}\n\`\`\``,
              },
              insertText: text,
              insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              range,
              sortText: `~${prefix}`,
            };
          },
        ),
      };
    },
  });
