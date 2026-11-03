// Confluence panel (issue #49, ADR 0006: read-only in v1): search, favourites, and the selected
// page read in Baku's Markdown preview when the engine gives its body.
import { create } from 'zustand';
import type { ConfluencePage } from '@bestiaire/connectors';
import { backend } from '../lib/backend';
import { useConnectors } from './integrations';

const SEARCH_DELAY = 300;

interface ConfluenceState {
  siteId: string | null;
  query: string;
  pages: ConfluencePage[];
  loading: boolean;
  error: unknown;
  selected: string | null;
  body: string | null;
  bodyLoading: boolean;
  bodyError: unknown;
  setSite: (siteId: string | null) => void;
  setQuery: (query: string) => void;
  refresh: () => Promise<void>;
  select: (id: string | null) => Promise<void>;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let generation = 0;

export const useConfluence = create<ConfluenceState>()((set, get) => {
  const site = () => (get().siteId ? { siteId: get().siteId! } : {});
  return {
    siteId: null,
    query: '',
    pages: [],
    loading: false,
    error: null,
    selected: null,
    body: null,
    bodyLoading: false,
    bodyError: null,
    setSite(siteId) {
      set({ siteId, selected: null, body: null });
      void get().refresh();
    },
    setQuery(query) {
      set({ query });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void get().refresh(), SEARCH_DELAY);
    },
    async refresh() {
      const id = ++generation;
      set({ loading: true, error: null });
      try {
        const query = get().query;
        const list = await backend.connectors.confluenceSearch({ ...site(), query, limit: 30 });
        if (id === generation) set({ pages: list.pages, loading: false });
      } catch (error) {
        if (id === generation) set({ pages: [], loading: false, error });
      }
    },
    async select(selected) {
      set({ selected, body: null, bodyError: null });
      if (!selected) return;
      const state = await useConnectors.getState().loadState();
      if (!state.confluenceBodies) return;
      set({ bodyLoading: true });
      try {
        const body = await backend.connectors.confluenceBody({ ...site(), id: selected });
        if (get().selected === selected) set({ body, bodyLoading: false });
      } catch (bodyError) {
        if (get().selected === selected) set({ bodyLoading: false, bodyError });
      }
    },
  };
});
