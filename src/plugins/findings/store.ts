// Findings of the plugins, by workspace root: the collections each plugin published
// (`findings.set` of the API), and the findings dismissed locally with a reason
// (`.baku/analysis.json`, read once per root, written on every change).
import { create } from 'zustand';
import type { FindingsBatch } from '@baku/plugin-api';
import { backend } from '../../lib/backend';
import type { Dismissal, DismissReason } from '../types';
import type { Collection, Item } from './model';

interface RootFindings {
  collections: Record<string, Collection>;
  dismissed: Dismissal[];
  /** Dismissals read from the workspace. */
  loaded: boolean;
}

const EMPTY: RootFindings = { collections: {}, dismissed: [], loaded: false };

interface FindingsState {
  roots: Record<string, RootFindings>;
  /** Item selected in the panel, by root. */
  selected: Record<string, string | null>;
  set(root: string, key: string, pluginId: string, label: string, batch: FindingsBatch): void;
  clear(root: string, key: string): void;
  /** Removes a plugin's collections everywhere (disabled, uninstalled). */
  clearPlugin(pluginId: string): void;
  loadDismissals(root: string): Promise<void>;
  dismiss(
    root: string,
    items: readonly Item[],
    reason: DismissReason,
    comment?: string,
  ): Promise<void>;
  restore(root: string, items: readonly Item[]): Promise<void>;
  select(root: string, key: string | null): void;
}

export const useFindings = create<FindingsState>()((set, get) => {
  const change = (root: string, patch: (r: RootFindings) => Partial<RootFindings>) =>
    set((s) => {
      const current = s.roots[root] ?? EMPTY;
      return { roots: { ...s.roots, [root]: { ...current, ...patch(current) } } };
    });
  const save = (root: string) =>
    backend.plugins.dismissalsWrite(root, get().roots[root]?.dismissed ?? []);
  return {
    roots: {},
    selected: {},
    set(root, key, pluginId, label, batch) {
      change(root, (r) => ({
        collections: {
          ...r.collections,
          [key]: { key, pluginId, label, rules: batch.rules, findings: batch.findings },
        },
      }));
      if (!get().roots[root]?.loaded) void get().loadDismissals(root);
    },
    clear(root, key) {
      change(root, (r) => {
        const collections = { ...r.collections };
        delete collections[key];
        return { collections };
      });
    },
    clearPlugin(pluginId) {
      for (const root of Object.keys(get().roots))
        change(root, (r) => ({
          collections: Object.fromEntries(
            Object.entries(r.collections).filter(([, c]) => c.pluginId !== pluginId),
          ),
        }));
    },
    async loadDismissals(root) {
      change(root, () => ({ loaded: true }));
      try {
        const dismissed = await backend.plugins.dismissalsRead(root);
        change(root, () => ({ dismissed }));
      } catch {
        // Unreadable file: nothing dismissed (it is not overwritten until the next dismissal).
      }
    },
    async dismiss(root, items, reason, comment) {
      const date = new Date().toISOString().slice(0, 10);
      const added: Dismissal[] = items.map((i) => ({
        fingerprint: i.fingerprint,
        collection: i.collection,
        ruleId: i.finding.ruleId,
        path: i.path,
        reason,
        ...(comment ? { comment } : {}),
        date,
      }));
      const keys = new Set(added.map((d) => `${d.collection}\n${d.fingerprint}`));
      change(root, (r) => ({
        dismissed: [
          ...r.dismissed.filter((d) => !keys.has(`${d.collection}\n${d.fingerprint}`)),
          ...added,
        ],
      }));
      await save(root);
    },
    async restore(root, items) {
      const keys = new Set(items.map((i) => `${i.collection}\n${i.fingerprint}`));
      change(root, (r) => ({
        dismissed: r.dismissed.filter((d) => !keys.has(`${d.collection}\n${d.fingerprint}`)),
      }));
      await save(root);
    },
    select: (root, key) => set((s) => ({ selected: { ...s.selected, [root]: key } })),
  };
});

/** Findings of a root (React tip: a narrow selector with a stable empty value). */
export const useRootFindings = (root: string | null | undefined) =>
  useFindings((s) => (root ? (s.roots[root] ?? EMPTY) : EMPTY));
