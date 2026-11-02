// Outline of the active document of each main tab (ADR 0009: keyed by tab id). Published by the
// Markdown preview for now (headings, issue #18); read by the future Outline panel (M3), which
// will also receive the symbols of the language servers.
import { create } from 'zustand';
import { useWorkspace } from './workspace';

/** An entry of the outline: a Markdown heading for now. */
export interface OutlineItem {
  /** Depth, from 1 (`#`) to 6. */
  level: number;
  text: string;
  /** First line, 0-based. */
  line: number;
  /** Anchor in the preview (`getting-started`). */
  anchor: string;
}

export interface DocumentOutline {
  /** Document, relative to the workspace root. */
  path: string;
  items: readonly OutlineItem[];
}

interface OutlineState {
  byTab: Record<string, DocumentOutline | undefined>;
  /** Publishes the outline of a document; nothing is written when it did not change. */
  publish(tabId: string, outline: DocumentOutline): void;
  /** Forgets the outline of a tab, if it is still the one of `path`. */
  clear(tabId: string, path: string): void;
}

const sameItems = (a: readonly OutlineItem[], b: readonly OutlineItem[]) =>
  a.length === b.length &&
  a.every(
    (x, i) =>
      x.level === b[i].level &&
      x.text === b[i].text &&
      x.line === b[i].line &&
      x.anchor === b[i].anchor,
  );

export const useOutline = create<OutlineState>()((set, get) => ({
  byTab: {},
  publish(tabId, outline) {
    const current = get().byTab[tabId];
    if (current?.path === outline.path && sameItems(current.items, outline.items)) return;
    set((s) => ({ byTab: { ...s.byTab, [tabId]: outline } }));
  },
  clear(tabId, path) {
    if (get().byTab[tabId]?.path !== path) return;
    set((s) => ({ byTab: { ...s.byTab, [tabId]: undefined } }));
  },
}));

// A closed main tab forgets its outline.
useWorkspace.subscribe((state) => {
  const byTab = useOutline.getState().byTab;
  const open = new Set(state.tabs.map((t) => t.id));
  if (Object.keys(byTab).some((id) => !open.has(id)))
    useOutline.setState({
      byTab: Object.fromEntries(Object.entries(byTab).filter(([id]) => open.has(id))),
    });
});
