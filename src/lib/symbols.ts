// Symbols for "go to symbol" of the palette (issue #41): the symbols of a file come from the
// editor's language server bridge (src/editor/lsp.ts, registered in `editorBridge` when the
// editor loads); the symbols of the workspace from `workspace/symbol` of every server of the
// tab, asked here directly (no document needed).
import { backend } from './backend';
import { fromServerKeyPath } from './locations';
import type { SymbolEntry } from './quickOpen';
import { useLsp } from '../store/lsp';

/** What the editor offers to the rest of the UI without loading Monaco (lib → editor). */
export interface EditorBridge {
  /** Symbols of a loaded document (`textDocument/documentSymbol`), flattened in file order. */
  documentSymbols(tabId: string, path: string): Promise<SymbolEntry[] | null>;
}

let bridge: EditorBridge | null = null;

/** Called by the editor facade when it loads. */
export function setEditorBridge(next: EditorBridge) {
  bridge = next;
}

/** The editor bridge, `null` until an editor was shown. */
export const editorBridge = () => bridge;

interface LspSymbolInformation {
  name: string;
  kind: number;
  containerName?: string;
  location?: {
    path?: string;
    range?: { start: { line: number; character: number } };
  };
}

let nextRequest = 1_000_000_000;

/** The symbols of a server's answer that can be opened, as entries. */
function entriesOf(key: string, symbols: LspSymbolInformation[]): SymbolEntry[] {
  const out: SymbolEntry[] = [];
  for (const s of symbols) {
    const path = s.location?.path && fromServerKeyPath(key, s.location.path);
    // A symbol outside the workspace (a library's, an absolute path) cannot be opened.
    if (!path || /^(\/|[a-z]:)/i.test(path)) continue;
    const start = s.location?.range?.start;
    out.push({
      name: s.name,
      kind: s.kind,
      container: s.containerName ?? '',
      path,
      line: (start?.line ?? 0) + 1,
      column: (start?.character ?? 0) + 1,
    });
  }
  return out;
}

/**
 * Symbols of the workspace matching `query`, from every running server of the tab (C#,
 * TypeScript and the TypeScript servers of attached folders). A signal that aborts cancels the
 * requests (`$/cancelRequest`). `onServer` gets the symbols of each server as soon as it
 * answers (search everywhere streams them, issue #50).
 */
export async function workspaceSymbols(
  tabId: string,
  query: string,
  signal?: AbortSignal,
  onServer?: (symbols: SymbolEntry[]) => void,
): Promise<SymbolEntry[]> {
  const servers = Object.entries(useLsp.getState().tabs[tabId] ?? {})
    .filter(([, status]) => status.state === 'ready' || status.state === 'loading')
    .map(([key]) => key);
  const answers = await Promise.all(
    servers.map(async (key) => {
      const id = nextRequest++;
      const cancel = () => void backend.lspCancel(id);
      signal?.addEventListener('abort', cancel);
      try {
        const answer = await backend.lspRequest(
          tabId,
          key,
          null,
          null,
          'workspace/symbol',
          { query },
          id,
        );
        const symbols = Array.isArray(answer) ? (answer as LspSymbolInformation[]) : [];
        const entries = entriesOf(key, symbols);
        if (!signal?.aborted) onServer?.(entries);
        return entries;
      } catch {
        return [];
      } finally {
        signal?.removeEventListener('abort', cancel);
      }
    }),
  );
  return answers.flat();
}
