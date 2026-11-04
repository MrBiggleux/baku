// xterm.js instances of the terminals, outside React: a terminal keeps its screen and its
// scrollback when its view unmounts (panel closed, other sub-tab, other main tab) and its
// element is moved into the next view. Loaded with the first terminal (lazy TerminalView), so
// xterm.js is never on the start-up path. The list of the terminals is in store/terminal.ts.
// Issue #73: find in the buffer (`@xterm/addon-search`, MIT) and file paths as links
// (lib/terminalLinks.ts), opened in the editor relative to the terminal's folder.
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon, type ISearchOptions } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { t } from '../../i18n';
import { backend } from '../../lib/backend';
import { commandForKey } from '../../lib/commands';
import { toWorkspacePath } from '../../lib/diagnostics';
import { openLocation } from '../../lib/navigation';
import { matches } from '../../lib/shortcuts';
import { findFileLinks, type FileLink } from '../../lib/terminalLinks';
import type { TerminalEvent } from '../../lib/types';
import { CODE_FONTS, useSettings } from '../../store/settings';
import { splitTerminal, useTerminals, type TerminalEntry } from '../../store/terminal';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { terminalTheme } from './xtermTheme';

export interface Session {
  key: string;
  term: Terminal;
  fit: FitAddon;
  search: SearchAddon;
  /** Element xterm.js draws in, moved from view to view. */
  host: HTMLDivElement;
  opened: boolean;
  engineId: string | null;
}

const sessions = new Map<string, Session>();
/** Sessions by engine id, for the events. */
const byEngineId = new Map<string, Session>();
/** Events of a terminal that arrived before `spawnTerminal` returned its id. */
const early = new Map<string, TerminalEvent[]>();

const platform = await backend.appInfo().then(
  (info) => info.platform,
  () => 'web' as const,
);

function onEvent(event: TerminalEvent) {
  const session = byEngineId.get(event.id);
  if (!session) {
    const list = early.get(event.id) ?? [];
    list.push(event);
    early.set(event.id, list);
    return;
  }
  if (event.kind === 'data') {
    session.term.write(event.data);
    return;
  }
  byEngineId.delete(event.id);
  // Dim line under the last output, like VS Code; the screen stays readable.
  const text =
    event.code === null ? t('terminal.exitedNoCode') : t('terminal.exited', { code: event.code });
  session.term.write(`\r\n\x1b[2m[${text}]\x1b[0m\r\n`);
  useTerminals.getState().patch(session.key, { exited: { code: event.code } });
}
backend.onTerminalEvent(onEvent);

/** Blinking cursor, unless animations are off ("reduce motion", hooks/useTheme.ts). */
const blinks = () => document.documentElement.dataset.motion !== 'off';

/** Font of the terminal: the code font and size of the settings. */
function fontOptions() {
  const { codeFont, codeSize } = useSettings.getState();
  return { fontFamily: CODE_FONTS[codeFont] ?? CODE_FONTS.system, fontSize: codeSize };
}

async function copySelection(term: Terminal) {
  const text = term.getSelection();
  if (text) await navigator.clipboard?.writeText(text).catch(() => {});
}

export async function paste(term: Terminal) {
  const text = await navigator.clipboard?.readText().catch(() => '');
  if (text) term.paste(text);
}

export function copy(term: Terminal) {
  void copySelection(term);
}

/** Keys of the terminal: copy / paste (Ctrl+Shift+C / V, ⌘C / ⌘V), app shortcuts left to the app. */
function keyHandler(term: Terminal) {
  return (e: KeyboardEvent): boolean => {
    if (e.type !== 'keydown') return true;
    if (matches(e, 'terminalCopy')) {
      void copySelection(term);
      e.preventDefault();
      return false;
    }
    if (matches(e, 'terminalPaste')) {
      void paste(term);
      e.preventDefault();
      return false;
    }
    if (matches(e, 'terminalFind')) {
      useTerminals.getState().setFinding(true);
      e.preventDefault();
      return false;
    }
    if (matches(e, 'terminalSplit')) {
      void splitTerminal();
      e.preventDefault();
      return false;
    }
    // Shortcuts of the application (palette, panels, tabs…) go to the window; Ctrl+W stays
    // the shell's "delete the previous word".
    const command = commandForKey(e);
    if (command && !matches(e, 'closeTab')) return false;
    return true;
  };
}

function create(entry: TerminalEntry): Session {
  const term = new Terminal({
    ...fontOptions(),
    allowProposedApi: false,
    cursorBlink: blinks(),
    scrollback: 5000,
    // Contrast kept by xterm.js for coloured output on any palette (WCAG AA).
    minimumContrastRatio: 4.5,
    windowsPty: platform === 'windows' ? { backend: 'conpty' } : undefined,
    macOptionIsMeta: false,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const search = new SearchAddon();
  term.loadAddon(search);
  // `path:line:col`, `File.cs(12,5)`… open in the editor (issue #73).
  term.registerLinkProvider({
    provideLinks(y, callback) {
      const text = term.buffer.active.getLine(y - 1)?.translateToString(true) ?? '';
      const links = findFileLinks(text).map((link) => ({
        range: { start: { x: link.start + 1, y }, end: { x: link.end, y } },
        text: text.slice(link.start, link.end),
        decorations: { underline: true, pointerCursor: true },
        activate: () => openFileLink(entry.key, link),
      }));
      callback(links.length ? links : undefined);
    },
  });
  // Links open in the system browser (opener plugin in the app, a new tab in the browser).
  term.loadAddon(new WebLinksAddon((_event, uri) => void backend.openUrl(uri)));
  const host = document.createElement('div');
  host.className = 'terminal-host';
  const session: Session = {
    key: entry.key,
    term,
    fit,
    search,
    host,
    opened: false,
    engineId: null,
  };
  term.attachCustomKeyEventHandler(keyHandler(term));
  // Copy on selection, as in most terminals.
  term.onSelectionChange(() => {
    if (term.hasSelection()) void copySelection(term);
  });
  term.onData((data) => {
    if (session.engineId) void backend.writeTerminal(session.engineId, data);
  });
  term.onResize(({ cols, rows }) => {
    if (session.engineId) void backend.resizeTerminal(session.engineId, cols, rows);
  });
  sessions.set(entry.key, session);
  return session;
}

/** Starts the shell of a session, once its size is known. */
async function start(session: Session, entry: TerminalEntry) {
  const { cols, rows } = session.term;
  let engineId: string;
  try {
    engineId = await backend.spawnTerminal(entry.tabId, entry.shellId, entry.cwd, cols, rows);
  } catch (error) {
    const detail = (error as { detail?: string })?.detail ?? '';
    session.term.write(`\x1b[31m${t('terminal.failed')}\x1b[0m\r\n${detail}\r\n`);
    useTerminals.getState().patch(entry.key, { exited: { code: null } });
    return;
  }
  // Closed while starting (sub-tab or main tab): the shell goes at once.
  if (!sessions.has(entry.key)) {
    void backend.killTerminal(engineId);
    return;
  }
  session.engineId = engineId;
  byEngineId.set(engineId, session);
  useTerminals.getState().patch(entry.key, { engineId });
  for (const event of early.get(engineId) ?? []) onEvent(event);
  early.delete(engineId);
}

/**
 * Shows the terminal of `entry` in `container` (created on first use, shell started once xterm.js
 * knows its size). Returns the function that takes it out of the container.
 */
export function attach(entry: TerminalEntry, container: HTMLElement): () => void {
  const session = sessions.get(entry.key) ?? create(entry);
  container.appendChild(session.host);
  // The theme may have changed while the terminal was not shown.
  session.term.options.theme = terminalTheme(container);
  if (!session.opened) {
    session.opened = true;
    session.term.open(session.host);
    fit(session);
    if (!entry.exited) void start(session, entry);
  } else fit(session);
  return () => session.host.remove();
}

export const sessionOf = (key: string) => sessions.get(key);

/** Opens a file link of a terminal: relative to its folder, in the workspace of its tab. */
function openFileLink(key: string, link: FileLink) {
  const entry = Object.values(useTerminals.getState().tabs)
    .flatMap((tab) => tab.list)
    .find((e) => e.key === key);
  const workspace = entry
    ? useWorkspace.getState().tabs.find((tab) => tab.id === entry.tabId)?.workspace
    : null;
  if (!entry || !workspace) return;
  const location = toWorkspacePath(
    workspace.root,
    entry.cwd || workspace.root,
    link.path,
    workspace.attached,
  );
  if (!location) notify.info(t('terminal.linkOutside', { path: link.path }));
  else openLocation(entry.tabId, location, link.line ?? 1, link.column ?? 1);
}

/** Finds a text in a terminal's buffer, from the selection (the match is selected and shown). */
export function findIn(key: string, text: string, options: ISearchOptions, backwards = false) {
  const session = sessions.get(key);
  if (!session || !text) return false;
  return backwards
    ? session.search.findPrevious(text, options)
    : session.search.findNext(text, options);
}

/** Leaves the search of a terminal (its selection cleared). */
export function endFind(key: string) {
  const session = sessions.get(key);
  session?.search.clearDecorations();
  session?.term.clearSelection();
  session?.term.focus();
}

/** Fits the terminal to its view (columns and rows), when it is visible. */
export function fit(session: Session) {
  if (!session.host.isConnected || !session.host.offsetParent) return;
  try {
    session.fit.fit();
  } catch {
    // Not measurable yet (hidden pane): fitted again by the next resize.
  }
}

// Removed from the store (sub-tab or main tab closed): the xterm.js instance goes too (the
// engine terminal is killed by the store).
useTerminals.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const alive = new Set(Object.values(state.tabs).flatMap((tab) => tab.list.map((e) => e.key)));
  for (const [key, session] of sessions)
    if (!alive.has(key)) {
      sessions.delete(key);
      if (session.engineId) byEngineId.delete(session.engineId);
      session.host.remove();
      session.term.dispose();
    }
});

// Theme (palette, accent, forced colours) or motion changed on <html>: every terminal follows.
new MutationObserver(() => {
  for (const session of sessions.values()) {
    session.term.options.cursorBlink = blinks();
    if (session.opened && session.host.isConnected)
      session.term.options.theme = terminalTheme(session.host);
  }
}).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-palette', 'data-kind', 'data-forced', 'data-motion', 'style'],
});

// Code font or size changed: every terminal follows, and is fitted again.
useSettings.subscribe((state, previous) => {
  if (state.codeFont === previous.codeFont && state.codeSize === previous.codeSize) return;
  const options = fontOptions();
  for (const session of sessions.values()) {
    session.term.options.fontFamily = options.fontFamily;
    session.term.options.fontSize = options.fontSize;
    fit(session);
  }
});
