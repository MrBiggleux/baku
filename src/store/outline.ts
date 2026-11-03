// Outline of the active document of each main tab (ADR 0009: keyed by tab id), read by the
// Outline panel (issue #70). Published by the language server bridge (editor/lsp.ts), the
// Markdown preview (headings) and the structural outlines of JSON and XML (editor/outline.ts),
// never on the keystroke path (each producer debounces its refresh).
import { create } from 'zustand';
import { panelDocked } from '../lib/docking';
import { sameSymbols, type DocumentOutline } from '../lib/outline';
import { useLayout } from './layout';
import { useWorkspace } from './workspace';

export type { DocumentOutline } from '../lib/outline';

interface OutlineState {
  byTab: Record<string, DocumentOutline | undefined>;
  /**
   * Heading to show in the Markdown preview (a click in the outline while only the preview is
   * on screen); `seq` changes on each request.
   */
  anchor: { tabId: string; path: string; anchor: string; seq: number } | null;
  /** Publishes the outline of a document; nothing is written when it did not change. */
  publish(tabId: string, outline: DocumentOutline): void;
  /** Forgets the outline of a tab, if it is still the one of `path`. */
  clear(tabId: string, path: string): void;
  revealAnchor(tabId: string, path: string, anchor: string): void;
}

export const useOutline = create<OutlineState>()((set, get) => ({
  byTab: {},
  anchor: null,
  publish(tabId, outline) {
    const current = get().byTab[tabId];
    if (
      current?.path === outline.path &&
      current.source === outline.source &&
      !!current.truncated === !!outline.truncated &&
      sameSymbols(current.symbols, outline.symbols)
    )
      return;
    set((s) => ({ byTab: { ...s.byTab, [tabId]: outline } }));
  },
  clear(tabId, path) {
    if (get().byTab[tabId]?.path !== path) return;
    set((s) => ({ byTab: { ...s.byTab, [tabId]: undefined } }));
  },
  revealAnchor(tabId, path, anchor) {
    set((s) => ({ anchor: { tabId, path, anchor, seq: (s.anchor?.seq ?? 0) + 1 } }));
  },
}));

/**
 * The Outline panel is open (on screen, or waiting on its edge when unpinned): the producers
 * that cost something (a language server request, a parse) only run then.
 */
export const outlineWanted = () => panelDocked(useLayout.getState().docking, 'outline');

/** Calls `listener` when the Outline panel opens (the producers refresh the active documents). */
export function onOutlineWanted(listener: () => void): () => void {
  return useLayout.subscribe((state, previous) => {
    if (state.docking === previous.docking) return;
    if (panelDocked(state.docking, 'outline') && !panelDocked(previous.docking, 'outline'))
      listener();
  });
}

// A closed main tab forgets its outline.
useWorkspace.subscribe((state) => {
  const byTab = useOutline.getState().byTab;
  const open = new Set(state.tabs.map((t) => t.id));
  if (Object.keys(byTab).some((id) => !open.has(id)))
    useOutline.setState({
      byTab: Object.fromEntries(Object.entries(byTab).filter(([id]) => open.has(id))),
    });
});
