/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Version shown in "About": the one of package.json (also Tauri's).
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Bestiaire kit (git submodule `vendor/bestiaire`, ADR 0004): `@bestiaire/*` packages read from
// their sources (no build step).
const kit = fileURLToPath(new URL('./vendor/bestiaire/packages', import.meta.url));

// Tauri expects a fixed port; TAURI_DEV_HOST is for development over the network.
const host = process.env.TAURI_DEV_HOST;

// Modules the backend engines (`tauri.ts`, `demo.ts`) depend on. They must stay out of the
// common "app" chunk: `lib/backend/index.ts` loads the engines through an `await import`;
// if an engine depended on the chunk waiting for it, both would wait for each other and the
// UI would never start (checked by scripts/check-bundle.mjs).
const ENGINE_DEPENDENCIES =
  /[\\/]src[\\/](lib[\\/](backend[\\/](?!index\.ts)|types\.ts|fileOps\.ts|globs\.ts|devtools[\\/]hash\.ts)|i18n[\\/]errors\.ts)/;

// Modules shared by lazy views that import a lazy library (xterm.js, markdown-it, Mermaid): out
// of the "app" chunk, which takes the dependencies of what it captures, else the terminal, the
// Markdown preview and Mermaid's core were loaded at start-up (performance audit 2026-11-07).
const LAZY_LIBRARY_USERS =
  /[\\/]src[\\/](components[\\/]terminal[\\/](sessions|xtermTheme)|markdown[\\/](render|rules|diagramTheme|mermaid\w*)|plugins[\\/]ui[\\/]markdownHtml)\.ts/;

// Modules shared by two lazy views only (the WF3 panel and its workflow document): kept in a
// lazy chunk of their own instead of the "app" chunk, which took them to start-up (≈ 40 KB of
// source). `lib/wf3/documents.ts` stays: the editor area and the session read it at start-up.
// The developer toolbox's logic (`lib/devtools/`, `lib/regex/`) too: used by its window and the
// editor (both lazy) and by the demo engine (file hashes), never at start-up. The notes too (store,
// list, detection, formatting): loaded after start-up; `lib/notes/documents.ts` stays, read by the
// editor session. The Serial Monitor and the USB devices (E-M2) too: their store and lines are
// loaded with their panels or by "open the board's port"; `lib/serial/release.ts` stays (the
// boards store asks it at an upload). The Library manager of the boards (E-M3) too: its store
// and logic are loaded with its panel.
const LAZY_VIEW_MODULES =
  /[\\/]src[\\/](store[\\/](wf3|serial|libraries)\.ts|lib[\\/]boards[\\/]libraries\.ts|lib[\\/]serial[\\/](?!release\.ts)|components[\\/]serial[\\/]|lib[\\/]wf3[\\/](?!documents\.ts)|components[\\/]wf3[\\/]|lib[\\/](devtools|regex)[\\/]|store[\\/]profiler\.ts|lib[\\/](profiler|requests)\.ts|store[\\/]notes\.ts|lib[\\/]notes[\\/](?!documents\.ts)|components[\\/]notes[\\/](?!LazyNotesList))/;

/**
 * Directories of the installed packages `names` and of all their dependencies (as resolved in
 * node_modules, nested copies included), `/` separators.
 */
function packageDirs(names: string[]): Set<string> {
  const root = dirname(fileURLToPath(import.meta.url));
  const dirs = new Set<string>();
  const visit = (name: string, from: string) => {
    for (let dir = from; ; dir = dirname(dir)) {
      const manifest = join(dir, 'node_modules', name, 'package.json');
      if (existsSync(manifest)) {
        const pkg = dirname(manifest);
        const key = pkg.replace(/\\/g, '/');
        if (dirs.has(key)) return;
        dirs.add(key);
        const { dependencies = {} } = JSON.parse(readFileSync(manifest, 'utf8'));
        for (const dependency of Object.keys(dependencies)) visit(dependency, pkg);
        return;
      }
      if (dirname(dir) === dir || !dir.startsWith(root)) return;
    }
  };
  for (const name of names) visit(name, root);
  return dirs;
}
const inside = (dirs: Set<string>) => (id: string) => {
  const path = id.replace(/\\/g, '/');
  for (const dir of dirs) if (path.startsWith(`${dir}/`)) return true;
  return false;
};

// Markdown preview (issue #18): markdown-it and its plugins go with the preview chunk, Mermaid
// and its dependencies in the chunks of its own dynamic imports (one per kind of diagram).
// DOMPurify, shared with Monaco, stays in the editor chunk.
const MONACO =
  /node_modules[\\/](monaco-editor|vscode-textmate|vscode-oniguruma|marked|dompurify)[\\/]/;
const isMarkdown = inside(
  packageDirs(['markdown-it', 'markdown-it-footnote', 'markdown-it-emoji']),
);
const isMermaid = inside(
  new Set([...packageDirs(['mermaid'])].filter((dir) => !/\/node_modules\/dompurify$/.test(dir))),
);
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      // Mermaid's ELK layout (elkjs, EPL-2.0) is not shipped: a stub that fails cleanly (the
      // preview then shows the source of a diagram asking for `layout: elk`), docs/licenses.md.
      {
        find: /^elkjs\/lib\/elk\.bundled\.js$/,
        replacement: fileURLToPath(new URL('./src/markdown/elkStub.ts', import.meta.url)),
      },
      // markdownlint runs in a worker (issue #74): the version of this micromark dependency
      // without `document` (its `worker` export, which Vite does not pick for workers).
      {
        find: /^decode-named-character-reference$/,
        replacement: fileURLToPath(
          new URL('./node_modules/decode-named-character-reference/index.js', import.meta.url),
        ),
      },
      { find: /^@bestiaire\/([^/]+)$/, replacement: `${kit}/$1/src/index.ts` },
      // Plugin API (ADR 0010): its sources, published from packages/plugin-api.
      {
        find: /^@baku\/plugin-api$/,
        replacement: fileURLToPath(new URL('./packages/plugin-api/src/index.ts', import.meta.url)),
      },
    ],
    // One copy of React, the application's (the kit only has peer dependencies).
    dedupe: ['react', 'react-dom'],
  },
  define: { __APP_VERSION__: JSON.stringify(version) },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**', '**/target/**', '**/vendor/bestiaire/target/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  // The TextMate worker (src/editor/tokenizer/textmate.worker.ts, issue #41) loads each grammar
  // with an `import()`: an ES module worker, so that it can be split into chunks.
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    // Monaco is one lazy chunk of about 3.5 MB (loaded with the first file opened, from the
    // disk in the desktop app): larger than Vite's default warning threshold, on purpose.
    chunkSizeWarningLimit: 4000,
    rolldownOptions: {
      output: {
        // Lazy views (`React.lazy`): without grouping, every icon or shared module becomes a
        // small file and start-up loads dozens of them.
        codeSplitting: {
          groups: [
            // Types and constants of the contract, shared by the engines and the views, with the
            // name rules of the file operations (lib/fileOps.ts, also applied by the demo engine).
            {
              name: 'contract',
              test: /[\\/]src[\\/]lib[\\/](types|fileOps|globs)\.ts/,
              priority: 3,
            },
            // Vite's preload helper of the `import()` calls: on its own, otherwise the bundler
            // may place it in a lazy chunk (Monaco) that start-up would then load.
            { name: 'preload', test: /vite[\\/]preload-helper/, priority: 5 },
            // The editor (ADR 0001): Monaco, TextMate and their dependencies in one lazy chunk,
            // loaded with the editor area, never at start-up. Monaco's language packs stay out:
            // only the one of the UI language is loaded, before it (src/editor/nls, issue #44).
            {
              name: 'monaco',
              test: (id: string) =>
                MONACO.test(id) && !isMermaid(id) && !/[\\/]nls[\\/]lang[\\/]/.test(id),
              priority: 4,
            },
            // Everything else from node_modules, except the editor, the TextMate grammars,
            // xterm.js (one lazy chunk each, src/editor/grammars.ts), Markdown and Mermaid.
            {
              name: 'vendor',
              test: (id: string) =>
                /node_modules[\\/](?!(monaco-editor|vscode-textmate|vscode-oniguruma|marked|dompurify|tm-grammars|@xterm)[\\/])/.test(
                  id,
                ) &&
                !isMarkdown(id) &&
                !isMermaid(id),
              priority: 2,
            },
            {
              name: 'app',
              test: (id: string) =>
                /[\\/]src[\\/]/.test(id) &&
                !ENGINE_DEPENDENCIES.test(id) &&
                !LAZY_LIBRARY_USERS.test(id) &&
                !LAZY_VIEW_MODULES.test(id),
              minShareCount: 2,
              priority: 1,
            },
          ],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs', 'packages/*/src/**/*.test.ts'],
    setupFiles: ['src/test-setup.ts'],
    // Palettes read by lib/themes.test.ts (contrast) and token colours of the Markdown preview
    // (markdown/markdown.test.ts); other styles are ignored.
    css: { include: /(themes|markdown)\.css/ },
  },
});
