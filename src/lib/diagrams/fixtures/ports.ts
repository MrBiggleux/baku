// Language-server ports of the tests of the diagrams (issue #54):
// - `demoPort`: the simulated C# server of the demo engine, which answers in Roslyn LS's shapes
//   (hierarchical document symbols, type and call hierarchy items) on Contoso.Shop — Roslyn
//   itself needs a .NET 10 runtime;
// - `replayPort`: answers recorded from typescript-language-server 6.0.2 by
//   crates/baku-core/tests/diagrams_typescript.rs (`BAKU_RECORD_DIAGRAMS`), replayed.
import { DEMO_CONTENTS } from '../../backend/demoFiles';
import { demoDocumentSymbols, demoHierarchy, maskCode } from '../../backend/demoDiagrams';
import type { LspPort, LspPosition } from '../lspPort';
import recordedText from './typescript.json?raw';

const recorded = JSON.parse(recordedText) as {
  files: Record<string, string>;
  capabilities: Record<string, unknown>;
  requests: unknown[];
};

const ROOT = '/demo/contoso-shop';

/** Every request a port got: `method path`. */
export type Log = string[];

export function demoPort(log: Log = []): LspPort {
  const files = DEMO_CONTENTS[ROOT];
  const sources = async () =>
    Object.entries(files)
      .filter(([path]) => path.endsWith('.cs'))
      .map(([path, text]) => ({ path, text }));
  return {
    serverOf: async (path) => (path.endsWith('.cs') ? 'csharp' : null),
    capabilities: async () => ({ typeHierarchyProvider: true, callHierarchyProvider: true }),
    async file<T>(path: string, method: string, params: object) {
      log.push(`${method} ${path}`);
      const text = files[path];
      if (text === undefined) return null;
      if (method === 'textDocument/documentSymbol') return demoDocumentSymbols(text) as T;
      if (method === 'textDocument/references') {
        // As the demo server: every occurrence of the word, declaration left out.
        const { position } = params as { position: LspPosition };
        const line = text.split('\n')[position.line];
        const word = /\w+/.exec(line.slice(line.slice(0, position.character).search(/\w*$/)))?.[0];
        if (!word) return [] as T;
        const out = [];
        for (const { path: file, text: content } of await sources()) {
          const code = maskCode(content);
          for (const m of code.matchAll(new RegExp(`\\b${word}\\b`, 'g'))) {
            const before = content.slice(0, m.index);
            const at = {
              line: before.split('\n').length - 1,
              character: m.index - before.lastIndexOf('\n') - 1,
            };
            if (file === path && at.line === position.line) continue;
            out.push({
              path: file,
              range: { start: at, end: { ...at, character: at.character + word.length } },
            });
          }
        }
        return out as T;
      }
      return ((await demoHierarchy(method, params, { root: ROOT, path, text, sources })) ??
        null) as T;
    },
    async item<T>(_server: string, method: string, params: object) {
      log.push(method);
      return ((await demoHierarchy(method, params, { root: ROOT, path: null, sources })) ??
        null) as T;
    },
    text: async (path) => files[path] ?? null,
  };
}

interface Recorded {
  file: string | null;
  method: string;
  params: { position?: LspPosition; item?: { name: string } };
  answer: unknown;
}

const samePosition = (a?: LspPosition, b?: LspPosition) =>
  a?.line === b?.line && a?.character === b?.character;

export function replayPort(log: Log = []): LspPort {
  const requests = recorded.requests as unknown as Recorded[];
  const files = recorded.files as Record<string, string>;
  return {
    serverOf: async (path) => (path in files ? 'typescript' : null),
    capabilities: async () => recorded.capabilities,
    async file<T>(path: string, method: string, params: object) {
      log.push(`${method} ${path}`);
      const position = (params as { position?: LspPosition }).position;
      const found = requests.find(
        (r) => r.file === path && r.method === method && samePosition(r.params.position, position),
      );
      return (found?.answer ?? null) as T;
    },
    async item<T>(_server: string, method: string, params: object) {
      log.push(method);
      const name = (params as { item?: { name: string } }).item?.name;
      const found = requests.find((r) => r.method === method && r.params.item?.name === name);
      return (found?.answer ?? null) as T;
    },
    text: async (path) => files[path] ?? null,
  };
}
