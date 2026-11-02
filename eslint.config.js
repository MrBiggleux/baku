import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // `vendor`: the Bestiaire kit (git submodule), checked in its own repository.
  { ignores: ['dist', 'src-tauri', 'target', 'node_modules', '.claude', 'vendor'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      // An effect only returns a cleanup function: `useEffect(() => el.scrollTo())` returns a
      // promise in recent Chromium, which React then calls ("l is not a function" crash).
      // Body between braces, or `() => void call()`.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.name=/^use(Layout|Insertion)?Effect$/] > ArrowFunctionExpression.arguments:first-child[expression=true][body.type!='UnaryExpression']",
          message: 'An effect must only return a cleanup function: put the body between braces.',
        },
        // Native drop-down lists: their open list is drawn by the OS (WebView), outside the
        // theme of the application.
        {
          selector: "JSXOpeningElement[name.name='select']",
          message:
            'No native <select> (list drawn by the OS, outside the theme): use <Select> from src/components/Select.tsx.',
        },
        {
          selector: "JSXOpeningElement[name.name='datalist']",
          message:
            'No native <datalist> (suggestions drawn by the OS, outside the theme): use <Combobox> from src/components/Select.tsx.',
        },
        {
          selector: "JSXOpeningElement[name.name='input'] > JSXAttribute[name.name='list']",
          message:
            'No `list` attribute (native <datalist> suggestions, outside the theme): use <Combobox> from src/components/Select.tsx.',
        },
      ],
      // Tauri is only reached through the backend engine (src/lib/backend/tauri.ts).
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@tauri-apps/api/core'],
              message: 'Call Tauri only from src/lib/backend/tauri.ts (the backend contract).',
            },
          ],
        },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  {
    files: ['src/lib/backend/tauri.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
);
