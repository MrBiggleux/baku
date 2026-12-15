// Checks the build split: the engines (`tauri`, `demo`) are loaded by an `await import`
// from lib/backend/index.ts. If one of them imported (even indirectly) the chunk waiting for
// it, both would wait for each other and the UI would never start: blank page, no error,
// in the desktop app or in the browser. (From Gitsune.)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist/assets';
const chunks = new Map(
  readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => [f, readFileSync(join(dir, f), 'utf8')]),
);
// Static imports of a chunk (`import … from "./x.js"`, `import "./x.js"`).
const staticImports = (code) =>
  [...code.matchAll(/(?:from|import)\s*["'`]\.\/([\w.-]+\.js)["'`]/g)].map((m) => m[1]);
const reachable = (start) => {
  const seen = new Set();
  const stack = [start];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f) || !chunks.has(f)) continue;
    seen.add(f);
    stack.push(...staticImports(chunks.get(f)));
  }
  return seen;
};

let problems = 0;
for (const engine of ['tauri', 'demo']) {
  const file = [...chunks.keys()].find((f) => f.startsWith(`${engine}-`));
  if (!file) {
    console.error(`check-bundle: chunk "${engine}" not found in ${dir}`);
    problems++;
    continue;
  }
  // Chunks that load it dynamically must not be reachable from it.
  const loaders = [...chunks].filter(([, code]) =>
    new RegExp(`import\\(\\s*["'\`]\\./${file.replace(/[.$]/g, '\\$&')}["'\`]`).test(code),
  );
  const deps = reachable(file);
  for (const [loader] of loaders) {
    if (deps.has(loader)) {
      console.error(
        `check-bundle: "${file}" depends on "${loader}", which loads it through an await import (deadlock at start-up).`,
      );
      problems++;
    }
  }
}
// Monaco, TextMate and the grammars are never on the start-up path (ADR 0001): nothing the
// entry chunk loads statically may be one of their chunks.
const entry = /src="\/assets\/([\w.-]+\.js)"/.exec(readFileSync('dist/index.html', 'utf8'))?.[1];
if (!entry) {
  console.error('check-bundle: entry chunk not found in dist/index.html');
  problems++;
} else {
  for (const chunk of reachable(entry))
    if (
      /^(monaco|EditorArea|editor\.worker|textmate\.worker|MarkdownPreview|mermaid)[-.]/.test(chunk)
    ) {
      console.error(`check-bundle: the start-up chunk "${entry}" loads "${chunk}" statically.`);
      problems++;
    }
}
// The Markdown preview (markdown-it) is loaded with the first Markdown document, and Mermaid
// with the first diagram (issue #18): the editor area loads neither of them statically.
const editorArea = [...chunks.keys()].find((f) => f.startsWith('EditorArea-'));
const preview = [...chunks.keys()].find((f) => f.startsWith('MarkdownPreview-'));
const markdownIt = (file) => chunks.get(file).includes('footnote_block_open');
if (!editorArea || !preview) {
  console.error('check-bundle: chunk "EditorArea" or "MarkdownPreview" not found');
  problems++;
} else {
  for (const chunk of reachable(editorArea))
    if (chunk === preview || /^mermaid[-.]/.test(chunk) || markdownIt(chunk)) {
      console.error(`check-bundle: the editor area loads "${chunk}" statically.`);
      problems++;
    }
  for (const chunk of reachable(preview))
    if (/^mermaid[-.]/.test(chunk) || chunks.get(chunk).includes('securityLevel')) {
      console.error(`check-bundle: the Markdown preview loads Mermaid ("${chunk}") statically.`);
      problems++;
    }
}
// TextMate tokenises in its worker (issue #41): vscode-textmate and Oniguruma are in no chunk of
// the page (the worker's own chunks, its grammars, are only imported by it).
for (const [chunk, code] of chunks)
  if (!chunk.startsWith('textmate.worker') && code.includes('Grammar pushed the same rule')) {
    console.error(`check-bundle: "${chunk}" contains vscode-textmate (it belongs to the worker).`);
    problems++;
  }
// Monaco's texts (issue #44): each language table is a chunk of its own, loaded before the
// editor in that language only; neither the editor nor start-up holds one statically.
const startup = entry ? reachable(entry) : new Set();
for (const [chunk, code] of chunks)
  if (
    /_VSCODE_NLS_MESSAGES\s*=\s*\[|Pregledajte ovo u pristupačnom prikazu/.test(code) &&
    (startup.has(chunk) || /^(monaco|EditorArea)[-.]/.test(chunk))
  ) {
    console.error(`check-bundle: "${chunk}" holds a Monaco language table (lazy chunk expected).`);
    problems++;
  }
// Start-up budget (performance audit 2026-11-07): the JavaScript the entry chunk loads
// statically. 1.53 MB then (2.21 MB before the audit: the terminal, the Markdown preview,
// Mermaid's core and two unused languages had slipped into it); a feature that grows it past
// the budget belongs in a lazy chunk. 1.70 → 1.71 MB with the notes (2026-12): their code is a lazy
// chunk (LAZY_VIEW_MODULES in vite.config.ts), only their French texts (≈ 2.5 KB) are at start-up.
// 1.71 → 1.47 MB used (2026-12): the French texts (≈ 240 KB) are loaded on demand like English
// and Serbian (i18n/languages.ts, before the first render); the budget is kept, room for features.
const STARTUP_BUDGET = 1_710_000;
const startupBytes = [...startup].reduce((n, chunk) => n + Buffer.byteLength(chunks.get(chunk)), 0);
if (startupBytes > STARTUP_BUDGET) {
  console.error(
    `check-bundle: start-up loads ${(startupBytes / 1e6).toFixed(2)} MB of JavaScript (budget ${(STARTUP_BUDGET / 1e6).toFixed(2)} MB): ${[...startup].join(', ')}`,
  );
  problems++;
}
if (problems) process.exit(1);
console.log(
  `check-bundle: engine split is correct, the editor, the Markdown preview and Mermaid are out of the start-up path, TextMate only in its worker; start-up ${(startupBytes / 1e6).toFixed(2)} MB of ${(STARTUP_BUDGET / 1e6).toFixed(2)} MB`,
);
