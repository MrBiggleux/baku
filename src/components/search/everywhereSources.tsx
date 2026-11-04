// Rows of search everywhere (issue #50), per tab, from the existing sources of the palette and
// the Search panel: the engine's file index (`findFiles`, asked at each key: its answer is
// the first to come, well under 100 ms), `workspace/symbol` of every language server of the
// tab (after a pause in the typing, each server's symbols shown as soon as it answers), the
// registered commands, and the text search engine (#19, streamed in batches). Ordering:
// lib/everywhere.ts (recent items first).
import { FileText, Settings, TextSearch, Zap } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Translate } from '../../i18n';
import { useThemeKind } from '../../hooks/useTheme';
import { backend } from '../../lib/backend';
import { rankCommands, runCommand, textOf, useCommandRegistry } from '../../lib/commands';
import {
  ALL_SECTIONS,
  isType,
  mergeSymbols,
  recentFirst,
  recentMatches,
  TAB_KINDS,
  textRows,
  type Candidate,
} from '../../lib/everywhere';
import { fileIconName, fileIconUrl } from '../../lib/fileIcons';
import { searchRoots } from '../../lib/locations';
import { goToFile } from '../../lib/navigation';
import { matchPositions, rankSymbols, splitPathMatch, type SymbolEntry } from '../../lib/quickOpen';
import { mergeFiles } from '../../lib/searchResults';
import { revealSetting, searchSettings } from '../../lib/settingsIndex';
import { shortcutText } from '../../lib/shortcuts';
import { workspaceSymbols } from '../../lib/symbols';
import type { FileMatches, FindFilesResult } from '../../lib/types';
import type { EverywhereTab, RecentItem } from '../../store/searchEverywhere';
import { useEverywhere } from '../../store/searchEverywhere';
import { useSettingsDialog, type SettingsSection } from '../../store/settingsDialog';
import { useWorkspace } from '../../store/workspace';
import { SymbolIcon } from '../SymbolIcon';

/** A row of a result list: something to open or run. */
export interface EverywhereItem extends Candidate {
  icon: ReactNode;
  shortcut?: string;
  /** What the item is remembered as once chosen. */
  recent: RecentItem;
  run(): void;
}

export type EverywhereRow =
  | { type: 'header'; key: string; tab: EverywhereTab }
  | { type: 'item'; key: string; item: EverywhereItem };

/** What is still on its way. */
export interface EverywherePending {
  files: boolean;
  symbols: boolean;
  text: boolean;
}

const FILE_LIMIT = 50;
const SYMBOL_LIMIT = 100;
const TEXT_LIMIT = 200;
/** Pause in the typing before asking the language servers. */
const SYMBOL_DEBOUNCE_MS = 150;
/** Pause in the typing before searching the text of the files. */
const TEXT_DEBOUNCE_MS = 250;
/** A root still being indexed: asked again after this time. */
const INDEXING_RETRY_MS = 400;
const NO_RECENT: RecentItem[] = [];

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** The rows of a tab for a query, what is still pending, and the time of the file index. */
export function useEverywhereRows(
  tab: EverywhereTab,
  query: string,
  t: Translate,
): { rows: EverywhereRow[]; pending: EverywherePending; filesMs: number | null } {
  const activeId = useWorkspace((s) => s.activeId);
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === s.activeId)?.workspace);
  const commands = useCommandRegistry((s) => s.commands);
  const recent =
    useEverywhere((s) => (workspace ? s.recent[workspace.root] : undefined)) ?? NO_RECENT;
  const light = useThemeKind() === 'light';
  const text = query.trim();
  const wantsFiles = (tab === 'all' || tab === 'files') && !!text && !!workspace;
  const wantsSymbols = (tab === 'all' || tab === 'types' || tab === 'symbols') && !!text;
  const wantsText = tab === 'text' && !!text && !!workspace;

  // --- Files: the engine's index, at each key.
  const [files, setFiles] = useState<(FindFilesResult & { query: string; ms: number }) | null>(
    null,
  );
  useEffect(() => {
    if (!wantsFiles || !workspace) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = performance.now();
    const roots = [workspace.root, ...workspace.attached.map((f) => f.path)];
    const ask = () =>
      backend.findFiles(roots, text, FILE_LIMIT).then(
        (result) => {
          if (cancelled) return;
          setFiles({ ...result, query: text, ms: performance.now() - started });
          if (result.indexing) timer = setTimeout(ask, INDEXING_RETRY_MS);
        },
        () => !cancelled && setFiles({ matches: [], indexing: false, query: text, ms: 0 }),
      );
    void ask();
    // React tip: the cleanup runs before the effect of the next key: a late answer to an older
    // query is dropped (`cancelled`).
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wantsFiles, text, workspace]);

  // --- Symbols of every server, streamed: the previous ones stay until the first answer.
  const [symbols, setSymbols] = useState<{
    query: string;
    lists: SymbolEntry[][];
    done: boolean;
  } | null>(null);
  useEffect(() => {
    if (!wantsSymbols) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void workspaceSymbols(activeId, text, abort.signal, (entries) =>
        setSymbols((s) => ({
          query: text,
          lists: s?.query === text ? [...s.lists, entries] : [entries],
          done: false,
        })),
      ).then(() => {
        if (abort.signal.aborted) return;
        setSymbols((s) =>
          s?.query === text ? { ...s, done: true } : { query: text, lists: [], done: true },
        );
      });
    }, SYMBOL_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [wantsSymbols, text, activeId]);

  // --- Text of the files: the search engine of the Search panel, each root's batches merged.
  const [found, setFound] = useState<{ query: string; files: FileMatches[]; done: boolean } | null>(
    null,
  );
  useEffect(() => {
    if (!wantsText || !workspace) return;
    let cancelled = false;
    let stops: (() => void)[] = [];
    const timer = setTimeout(async () => {
      const roots = searchRoots(workspace, [], []);
      let left = roots.length;
      setFound({ query: text, files: [], done: !left });
      const started = await Promise.allSettled(
        roots.map((r) =>
          backend.startSearch(
            r.root,
            {
              query: text,
              regex: false,
              caseSensitive: false,
              wholeWord: false,
              include: r.include,
              exclude: r.exclude,
              includeIgnored: false,
              maxResults: TEXT_LIMIT,
            },
            (u) => {
              if (cancelled) return;
              if ('files' in u) {
                const batch = r.prefix
                  ? u.files.map((f) => ({ ...f, path: r.prefix + f.path }))
                  : u.files;
                setFound((s) => s && { ...s, files: mergeFiles(s.files, batch) });
              } else if (--left === 0) setFound((s) => s && { ...s, done: true });
            },
          ),
        ),
      );
      stops = started.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
      if (cancelled) stops.forEach((stop) => stop());
    }, TEXT_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stops.forEach((stop) => stop());
    };
  }, [wantsText, text, workspace]);

  return useMemo(() => {
    const fileIcon = (path: string) => (
      <img src={fileIconUrl(fileIconName(fileName(path), false), light)} alt="" width={16} />
    );
    const open = (path: string, line?: number, column?: number) => () =>
      goToFile(activeId, path, line ? { line, column: column ?? 1 } : undefined);
    // A setting: its section of the Settings window, the setting scrolled to (issue #71).
    const openSetting = (section: string, label: string) => () => {
      useSettingsDialog.getState().show(section as SettingsSection);
      revealSetting(label);
    };

    const fromRecent = (r: RecentItem & { labelMatches?: number[] }): EverywhereItem => ({
      ...r,
      icon:
        r.kind === 'file' ? (
          fileIcon(r.path ?? r.key)
        ) : r.kind === 'symbol' ? (
          <SymbolIcon kind={r.symbolKind ?? 13} />
        ) : r.kind === 'text' ? (
          <TextSearch size={15} />
        ) : r.kind === 'setting' ? (
          <Settings size={15} />
        ) : (
          <Zap size={15} />
        ),
      recent: r,
      run:
        r.kind === 'action'
          ? () => void runCommand(r.key)
          : r.kind === 'setting'
            ? openSetting(r.path ?? 'general', r.label)
            : open(r.path ?? r.key, r.line, r.column),
    });

    const fileItems = (): EverywhereItem[] => {
      if (!workspace || !files) return [];
      return recentFirst(
        files.matches.map((m): EverywhereItem => {
          const folder = workspace.attached.find((f) => f.path === m.root);
          const location = folder ? `@${folder.id}/${m.path}` : m.path;
          const { name, nameMatches, dir, dirMatches } = splitPathMatch(m.path, m.positions);
          const prefix = folder ? `${folder.name}${dir ? '/' : ''}` : '';
          const hint = prefix + dir;
          return {
            kind: 'file',
            key: location,
            label: name,
            labelMatches: nameMatches,
            hint,
            hintMatches: dirMatches.map((p) => p + prefix.length),
            icon: fileIcon(m.path),
            recent: { kind: 'file', key: location, label: name, hint, path: location },
            run: open(location),
          };
        }),
        recent,
      );
    };

    const symbolItems = (filter: (s: SymbolEntry) => boolean): EverywhereItem[] => {
      if (!symbols) return [];
      const merged = mergeSymbols(symbols.lists).filter(filter);
      return recentFirst(
        rankSymbols(merged, text, SYMBOL_LIMIT).map((s): EverywhereItem => {
          const key = `${s.path}:${s.line}:${s.column}:${s.name}`;
          const hint = [s.container, s.path].filter(Boolean).join(' · ');
          return {
            kind: 'symbol',
            key,
            label: s.name,
            labelMatches: s.matches,
            hint,
            icon: <SymbolIcon kind={s.kind} />,
            recent: {
              kind: 'symbol',
              key,
              label: s.name,
              hint,
              path: s.path,
              line: s.line,
              column: s.column,
              symbolKind: s.kind,
            },
            run: open(s.path, s.line, s.column),
          };
        }),
        recent,
      );
    };

    const actionItems = (): EverywhereItem[] =>
      recentFirst(
        rankCommands(commands, text, t).map((c): EverywhereItem => {
          const label = textOf(c.label, t);
          const hint = textOf(c.group, t);
          return {
            kind: 'action',
            key: c.id,
            label,
            labelMatches: matchPositions(text, label) ?? undefined,
            hint,
            icon: c.icon ?? <Zap size={15} />,
            shortcut: c.shortcut ? shortcutText(c.shortcut, t) : '',
            recent: { kind: 'action', key: c.id, label, hint },
            run: () => void c.run(),
          };
        }),
        recent,
      );

    const settingItems = (): EverywhereItem[] =>
      recentFirst(
        searchSettings(text, t).map(({ entry, label, hint, labelMatches }): EverywhereItem => ({
          kind: 'setting',
          key: entry.title,
          label,
          labelMatches,
          hint,
          icon: <Settings size={15} />,
          recent: { kind: 'setting', key: entry.title, label, hint, path: entry.section },
          run: openSetting(entry.section, label),
        })),
        recent,
      );

    const textItems = (): EverywhereItem[] =>
      textRows(found?.files ?? [], TEXT_LIMIT).map((r): EverywhereItem => {
        const key = `${r.path}:${r.line}:${r.column}`;
        const label = r.text.trim();
        const shift = r.text.length - r.text.trimStart().length;
        const hint = `${r.path}:${r.line}`;
        return {
          kind: 'text',
          key,
          label,
          labelMatches: Array.from({ length: r.length }, (_, i) => r.start - shift + i),
          hint,
          icon: <FileText size={15} />,
          recent: { kind: 'text', key, label, hint, path: r.path, line: r.line, column: r.column },
          run: open(r.path, r.line, r.column),
        };
      });

    const pending: EverywherePending = {
      files: wantsFiles && (!files || files.query !== text || files.indexing),
      symbols: wantsSymbols && (!symbols || symbols.query !== text || !symbols.done),
      text: wantsText && (!found || found.query !== text || !found.done),
    };
    const items = (list: EverywhereItem[]): EverywhereRow[] =>
      list.map((item) => ({ type: 'item', key: `${item.kind}:${item.key}`, item }));

    let rows: EverywhereRow[];
    if (!text)
      // Nothing typed: the recent items of the tab.
      rows = items(recentMatches(recent, '', TAB_KINDS[tab]).map(fromRecent));
    else if (tab === 'all') {
      const lists: Record<(typeof ALL_SECTIONS)[number]['tab'], () => EverywhereItem[]> = {
        types: () => symbolItems(isType),
        files: fileItems,
        symbols: () => symbolItems((s) => !isType(s)),
        actions: actionItems,
        settings: settingItems,
      };
      rows = ALL_SECTIONS.flatMap(({ tab: section, limit }) => {
        const list = lists[section]().slice(0, limit);
        return list.length
          ? [{ type: 'header' as const, key: `header:${section}`, tab: section }, ...items(list)]
          : [];
      });
    } else
      rows = items(
        tab === 'files'
          ? fileItems()
          : tab === 'types'
            ? symbolItems(isType)
            : tab === 'symbols'
              ? symbolItems(() => true)
              : tab === 'actions'
                ? actionItems()
                : tab === 'settings'
                  ? settingItems()
                  : textItems(),
      );
    return { rows, pending, filesMs: files && files.query === text ? files.ms : null };
  }, [
    tab,
    text,
    t,
    commands,
    workspace,
    activeId,
    recent,
    files,
    symbols,
    found,
    light,
    wantsFiles,
    wantsSymbols,
    wantsText,
  ]);
}
