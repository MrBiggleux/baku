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
    if (/^(monaco|EditorArea|editor\.worker)-/.test(chunk)) {
      console.error(`check-bundle: the start-up chunk "${entry}" loads "${chunk}" statically.`);
      problems++;
    }
}
if (problems) process.exit(1);
console.log('check-bundle: engine split is correct, the editor is out of the start-up path');
