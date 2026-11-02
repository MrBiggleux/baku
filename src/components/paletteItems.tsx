// Rows of the palette for each kind of query (issue #41): commands (lib/commands.ts), files of
// the workspace (the engine's index, `backend.findFiles`), symbols of the active file (its
// language server, through the editor bridge) or of the workspace (`workspace/symbol`).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Translate } from '../i18n';
import { useThemeKind } from '../hooks/useTheme';
import { backend } from '../lib/backend';
import { rankCommands, textOf, useCommandRegistry } from '../lib/commands';
import { fileIconName, fileIconUrl } from '../lib/fileIcons';
import { goToFile } from '../lib/navigation';
import {
  matchPositions,
  rankSymbols,
  splitPathMatch,
  type QuickKind,
  type SymbolEntry,
} from '../lib/quickOpen';
import { shortcutText } from '../lib/shortcuts';
import { editorBridge, workspaceSymbols } from '../lib/symbols';
import type { FindFilesResult } from '../lib/types';
import { useEditors } from '../store/editors';
import { useLsp } from '../store/lsp';
import { useWorkspace } from '../store/workspace';
import { SymbolIcon } from './SymbolIcon';

/** One row of the palette. */
export interface PaletteItem {
  key: string;
  label: string;
  /** Characters of `label` to highlight. */
  labelMatches?: readonly number[];
  hint?: string;
  hintMatches?: readonly number[];
  icon?: ReactNode;
  /** Shortcut shown on the right (commands). */
  shortcut?: string;
  /** Section title (commands without a query). */
  group?: string;
  run: () => void | Promise<void>;
}

/**
 * What the palette is waiting for: `ready` (the rows are the answer), `loading`, `indexing`
 * (the files are still being indexed: more may come), `type` (a query is needed), `noWorkspace`,
 * `noEditor` (no active file for `@`), `noServer` (no language server for the symbols).
 */
export type QuickStatus =
  'ready' | 'loading' | 'indexing' | 'type' | 'noWorkspace' | 'noEditor' | 'noServer';

/** Files and symbols shown at most. */
const LIMIT = 50;
/** Wait after the last key before asking the language servers (`workspace/symbol`). */
const SYMBOL_DEBOUNCE_MS = 200;
/** The symbols of a file whose server is still starting: asked again, at most this often. */
const SYMBOL_RETRIES = 6;
const SYMBOL_RETRY_MS = 700;
/** A root still being indexed: asked again after this time. */
const INDEXING_RETRY_MS = 400;

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** The rows of a query of the palette and what they wait for. */
export function useQuickItems(
  kind: QuickKind,
  text: string,
  t: Translate,
): { items: PaletteItem[]; status: QuickStatus } {
  const commands = useCommandRegistry((s) => s.commands);
  const activeId = useWorkspace((s) => s.activeId);
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === s.activeId)?.workspace);
  const docs = useEditors((s) => s.tabs[activeId]?.docs);
  const activeDoc = useEditors((s) => s.tabs[activeId]?.active ?? null);
  const light = useThemeKind() === 'light';

  // --- Files: the engine's index, asked again while a root is still being indexed.
  const [found, setFound] = useState<(FindFilesResult & { query: string }) | null>(null);
  useEffect(() => {
    if (kind !== 'files' || !workspace || !text) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const roots = [workspace.root, ...workspace.attached.map((f) => f.path)];
    const ask = () =>
      backend.findFiles(roots, text, LIMIT).then(
        (result) => {
          if (cancelled) return;
          setFound({ ...result, query: text });
          if (result.indexing) timer = setTimeout(ask, INDEXING_RETRY_MS);
        },
        () => !cancelled && setFound({ matches: [], indexing: false, query: text }),
      );
    void ask();
    // React tip: the cleanup runs before the next query's effect: an answer to an older query
    // that arrives late is ignored (`cancelled`).
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [kind, text, workspace]);

  // --- Symbols of the active file: asked once per opening of `@`, filtered here.
  const [fileSymbols, setFileSymbols] = useState<{
    path: string;
    symbols: SymbolEntry[] | null;
  } | null>(null);
  const wantsFileSymbols = kind === 'symbols' && !!activeDoc;
  useEffect(() => {
    if (!wantsFileSymbols || !activeDoc) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A server still starting answers nothing: asked again a few times.
    const ask = (attempt: number) =>
      void (editorBridge()?.documentSymbols(activeId, activeDoc) ?? Promise.resolve(null))
        .catch(() => null)
        .then((symbols) => {
          if (cancelled) return;
          if (!symbols && attempt < SYMBOL_RETRIES)
            timer = setTimeout(() => ask(attempt + 1), SYMBOL_RETRY_MS);
          else setFileSymbols({ path: activeDoc, symbols });
        });
    ask(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wantsFileSymbols, activeId, activeDoc]);

  // --- Symbols of the workspace: every server of the tab, after a pause in the typing.
  const [projectSymbols, setProjectSymbols] = useState<{
    query: string;
    symbols: SymbolEntry[];
  } | null>(null);
  useEffect(() => {
    if (kind !== 'workspaceSymbols' || !text) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void workspaceSymbols(activeId, text, abort.signal).then((symbols) => {
        if (!abort.signal.aborted) setProjectSymbols({ query: text, symbols });
      });
    }, SYMBOL_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [kind, text, activeId]);

  return useMemo(() => {
    const fileIcon = (path: string) => (
      <img src={fileIconUrl(fileIconName(fileName(path), false), light)} alt="" width={16} />
    );
    const symbolItem = (s: SymbolEntry & { matches?: number[] }, withPath: boolean) => {
      const where = withPath ? s.path : '';
      return {
        key: `${s.path}:${s.line}:${s.column}:${s.name}`,
        label: s.name,
        labelMatches: s.matches,
        hint: [s.container, where].filter(Boolean).join(' · '),
        icon: <SymbolIcon kind={s.kind} />,
        run: () => goToFile(activeId, s.path, { line: s.line, column: s.column }),
      } satisfies PaletteItem;
    };

    switch (kind) {
      case 'commands':
        return {
          items: rankCommands(commands, text, t).map((c): PaletteItem => ({
            key: c.id,
            label: textOf(c.label, t),
            labelMatches: text ? (matchPositions(text, textOf(c.label, t)) ?? undefined) : [],
            hint: textOf(c.hint, t),
            icon: c.icon,
            shortcut: c.shortcut ? shortcutText(c.shortcut, t) : '',
            group: textOf(c.group, t),
            run: c.run,
          })),
          status: 'ready',
        };
      case 'files': {
        if (!workspace) return { items: [], status: 'noWorkspace' };
        if (!text)
          // Without a query: the open documents of the tab, the active one first.
          return {
            items: [...(docs ?? [])]
              .sort((a, b) => Number(b.path === activeDoc) - Number(a.path === activeDoc))
              .map((d) => ({
                key: d.path,
                label: fileName(d.path),
                hint: d.path.includes('/') ? d.path.slice(0, d.path.lastIndexOf('/')) : '',
                icon: fileIcon(d.path),
                run: () => goToFile(activeId, d.path),
              })),
            status: 'ready',
          };
        const items = (found?.matches ?? []).map((m): PaletteItem => {
          const folder = workspace.attached.find((f) => f.path === m.root);
          const location = folder ? `@${folder.id}/${m.path}` : m.path;
          const { name, nameMatches, dir, dirMatches } = splitPathMatch(m.path, m.positions);
          // An attached folder's files show its name before their folder.
          const prefix = folder ? `${folder.name}${dir ? '/' : ''}` : '';
          return {
            key: location,
            label: name,
            labelMatches: nameMatches,
            hint: prefix + dir,
            hintMatches: dirMatches.map((p) => p + prefix.length),
            icon: fileIcon(m.path),
            run: () => goToFile(activeId, location),
          };
        });
        const status: QuickStatus = !found
          ? 'loading'
          : found.indexing
            ? 'indexing'
            : found.query !== text && !items.length
              ? 'loading'
              : 'ready';
        return { items, status };
      }
      case 'symbols': {
        if (!activeDoc) return { items: [], status: 'noEditor' };
        if (!fileSymbols || fileSymbols.path !== activeDoc) return { items: [], status: 'loading' };
        if (!fileSymbols.symbols) return { items: [], status: 'noServer' };
        return {
          items: rankSymbols(fileSymbols.symbols, text, 200).map((s) => symbolItem(s, false)),
          status: 'ready',
        };
      }
      case 'workspaceSymbols': {
        if (!text) return { items: [], status: 'type' };
        // Read when the rows are computed: the palette lives for a few seconds.
        if (!Object.keys(useLsp.getState().tabs[activeId] ?? {}).length)
          return { items: [], status: 'noServer' };
        if (!projectSymbols) return { items: [], status: 'loading' };
        const items = rankSymbols(projectSymbols.symbols, text, LIMIT).map((s) =>
          symbolItem(s, true),
        );
        return {
          items,
          status: projectSymbols.query !== text && !items.length ? 'loading' : 'ready',
        };
      }
    }
  }, [
    kind,
    text,
    t,
    commands,
    workspace,
    docs,
    activeDoc,
    activeId,
    found,
    fileSymbols,
    projectSymbols,
    light,
  ]);
}
