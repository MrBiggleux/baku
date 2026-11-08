// Assembly explorer (ADR 0015, P2-M8): the assemblies opened (kept between sessions, like
// ILSpy's list), their types and members as the diagnostics host's decompiler reads them, and
// the decompiled documents it opens (C# or IL, read-only `decompiled:` locations). One list
// for Baku: an assembly belongs to no workspace. The tree's rows: lib/assemblies.ts.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { typeKey, type AssemblyEntry, type MembersEntry } from '../lib/assemblies';
import { backend } from '../lib/backend';
import { decompileAccepted } from '../lib/decompileNotice';
import { declarationOf, decompiledLocation } from '../lib/decompiled';
import { openLocation } from '../lib/navigation';
import { allProjects } from '../lib/solutionEdit';
import type {
  AssemblyMember,
  AssemblySearchHit,
  AssemblySymbols,
  AssemblyType,
  DecompileLanguage,
} from '../lib/types';
import { notify, useToasts } from './toasts';
import { useWorkspace } from './workspace';

interface AssembliesState {
  /** Paths of the assemblies of the list, in their order (persisted). */
  paths: string[];
  /** C# or IL for the documents opened (persisted). */
  language: DecompileLanguage;
  entries: Record<string, AssemblyEntry>;
  members: Record<string, MembersEntry>;
  expanded: string[];
  filter: string;
  /** Members the search found for the filter (types are filtered by the tree itself). */
  hits: AssemblySearchHit[];
  searching: boolean;
  /** Key of the selected row. */
  selected: string | null;
  setFilter(filter: string): void;
  setLanguage(language: DecompileLanguage): void;
  select(key: string | null): void;
  /** Loads the assemblies of the list not loaded yet (the panel is shown). */
  loadAll(): void;
  /** Adds assemblies (already there: selected), loads and expands them. */
  add(paths: string[]): Promise<void>;
  remove(path: string): void;
  /** Decompiles an assembly as a project into a folder the user picks, then offers to open it. */
  saveProject(path: string): Promise<void>;
  /**
   * Generates debugging symbols for an assembly without its own (ADR 0015): the debug sessions
   * started afterwards stop at breakpoints set in its decompiled code.
   */
  generateSymbols(path: string): Promise<void>;
  /** Removes the symbols generated for an assembly. */
  removeSymbols(path: string): Promise<void>;
  /** Reads an assembly again (rebuilt). */
  reload(path: string): Promise<void>;
  /** Asks for assemblies with the system dialog. */
  pick(): Promise<void>;
  /** Adds the newest build output of each project of the active workspace. */
  addOutputs(): Promise<void>;
  /** Expands or collapses a node; a type's members load on its first expansion. */
  toggle(key: string, type?: { path: string; type: AssemblyType }): void;
  /** Decompiles a type or one of its members into a read-only document of the active tab. */
  open(
    path: string,
    type: AssemblyType,
    member?: AssemblyMember,
    language?: DecompileLanguage,
  ): Promise<void>;
}

let searchTimer: ReturnType<typeof setTimeout> | null = null;
let searchGeneration = 0;

export const useAssemblies = create<AssembliesState>()(
  persist(
    (set, get) => {
      async function load(path: string) {
        set((s) => ({ entries: { ...s.entries, [path]: { path, state: 'loading' } } }));
        try {
          const info = await backend.assemblyLoad(path);
          if (!get().paths.includes(path)) return;
          set((s) => ({ entries: { ...s.entries, [path]: { path, state: 'loaded', info } } }));
        } catch (error) {
          set((s) => ({ entries: { ...s.entries, [path]: { path, state: 'failed', error } } }));
        }
      }

      async function loadMembers(path: string, type: AssemblyType) {
        const key = typeKey(path, type.fullName);
        set((s) => ({ members: { ...s.members, [key]: { state: 'loading' } } }));
        try {
          const members = await backend.assemblyMembers(path, type.fullName);
          set((s) => ({ members: { ...s.members, [key]: { state: 'loaded', members } } }));
        } catch (error) {
          set((s) => ({ members: { ...s.members, [key]: { state: 'failed', error } } }));
        }
      }

      async function search(query: string) {
        const generation = ++searchGeneration;
        const paths = get().paths.filter((p) => get().entries[p]?.state === 'loaded');
        if (!paths.length) return;
        set({ searching: true });
        try {
          const hits = await backend.assemblySearch(paths, query);
          if (generation === searchGeneration) set({ hits, searching: false });
        } catch {
          if (generation === searchGeneration) set({ hits: [], searching: false });
        }
      }

      /** The symbols of a loaded assembly changed (generated or removed). */
      function setSymbols(path: string, symbols: AssemblySymbols | undefined) {
        set((s) => {
          const entry = s.entries[path];
          if (entry?.state !== 'loaded') return {};
          const info = { ...entry.info, symbols };
          if (!symbols) delete info.symbols;
          return { entries: { ...s.entries, [path]: { ...entry, info } } };
        });
      }

      /** Forgets what was read of an assembly (its types' members, expanded nodes). */
      const forget = (path: string) =>
        set((s) => {
          const prefix = `${path}\u0000`;
          const members = Object.fromEntries(
            Object.entries(s.members).filter(([key]) => !key.startsWith(prefix)),
          );
          return { members, expanded: s.expanded.filter((key) => !key.startsWith(prefix)) };
        });

      return {
        paths: [],
        language: 'csharp',
        entries: {},
        members: {},
        expanded: [],
        filter: '',
        hits: [],
        searching: false,
        selected: null,
        setFilter(filter) {
          set({ filter });
          // The members too, once typing pauses (the host reads every loaded assembly).
          if (searchTimer) clearTimeout(searchTimer);
          const query = filter.trim();
          if (query.length < 2) {
            searchGeneration++;
            set({ hits: [], searching: false });
            return;
          }
          searchTimer = setTimeout(() => void search(query), 300);
        },
        setLanguage: (language) => set({ language }),
        select: (selected) => set({ selected }),

        loadAll() {
          for (const path of get().paths) if (!get().entries[path]) void load(path);
        },

        async add(paths) {
          const fresh = paths.filter((p) => !get().paths.includes(p));
          if (fresh.length)
            set((s) => ({
              paths: [...s.paths, ...fresh],
              expanded: [...s.expanded, ...fresh.filter((p) => !s.expanded.includes(p))],
            }));
          set({ selected: paths[0] ?? get().selected });
          await Promise.all(fresh.map(load));
        },

        remove(path) {
          forget(path);
          set((s) => {
            const entries = { ...s.entries };
            delete entries[path];
            return {
              paths: s.paths.filter((p) => p !== path),
              entries,
              selected: s.selected?.startsWith(path) ? null : s.selected,
            };
          });
        },

        async saveProject(path) {
          const directory = await backend.pickWorkspace('folder');
          if (!directory) return;
          if (!(await decompileAccepted('assemblies.notice'))) return;
          const name = path.split(/[\\/]/).pop() ?? path;
          const progress = notify.info(t('assemblies.saving', { name }));
          try {
            const project = await backend.assemblySaveProject(path, directory);
            useToasts.getState().dismiss(progress);
            notify.action(t('assemblies.saved', { name }), project, {
              label: t('assemblies.openProject'),
              run: () => void useWorkspace.getState().open(project),
            });
          } catch (error) {
            useToasts.getState().dismiss(progress);
            const coded = error as { subject?: string; detail?: string } | null;
            if (coded?.subject === 'folderNotEmpty')
              notify.warning(
                t('assemblies.saveFailed', { name }),
                t('assemblies.errors.folderNotEmpty', { detail: coded.detail ?? directory }),
              );
            else notify.error(t('assemblies.saveFailed', { name }), error);
          }
        },

        async generateSymbols(path) {
          if (!(await decompileAccepted('assemblies.notice'))) return;
          const name = path.split(/[\\/]/).pop() ?? path;
          const progress = notify.info(t('assemblies.symbols.generating', { name }));
          try {
            const symbols = await backend.assemblySymbols(path);
            useToasts.getState().dismiss(progress);
            setSymbols(path, symbols);
            notify.success(
              t('assemblies.symbols.generated', { name, count: String(symbols.documents) }),
              t('assemblies.symbols.generatedDetail', { pdb: symbols.pdb }),
            );
          } catch (error) {
            useToasts.getState().dismiss(progress);
            const coded = error as { subject?: string; detail?: string } | null;
            const subject = coded?.subject ?? '';
            if (['noDebugDirectory', 'symbolsExist', 'notWritable'].includes(subject))
              notify.warning(
                t('assemblies.symbols.failed', { name }),
                t(`assemblies.symbols.errors.${subject as 'notWritable'}`, {
                  detail: coded?.detail ?? name,
                }),
              );
            else notify.error(t('assemblies.symbols.failed', { name }), error);
          }
        },

        async removeSymbols(path) {
          const name = path.split(/[\\/]/).pop() ?? path;
          try {
            await backend.assemblySymbolsRemove(path);
            setSymbols(path, undefined);
            notify.info(t('assemblies.symbols.removed', { name }));
          } catch (error) {
            notify.error(t('assemblies.symbols.removeFailed', { name }), error);
          }
        },

        async reload(path) {
          forget(path);
          set((s) => ({ expanded: [...s.expanded, path] }));
          await load(path);
        },

        async pick() {
          const root = useWorkspace
            .getState()
            .tabs.find((tab) => tab.id === useWorkspace.getState().activeId)?.workspace?.root;
          const picked = await backend.pickFiles(root ?? '', 'assembly');
          if (picked?.length) await get().add(picked);
        },

        async addOutputs() {
          const workspace = useWorkspace
            .getState()
            .tabs.find((tab) => tab.id === useWorkspace.getState().activeId)?.workspace;
          if (!workspace) return;
          const projects = allProjects(workspace.solution.nodes).map((p) => p.path);
          try {
            const outputs = await backend.assemblyOutputs(workspace.root, projects);
            if (outputs.length) await get().add(outputs);
            else notify.info(t('assemblies.noOutputs'));
          } catch (error) {
            notify.error(t('assemblies.loadFailed'), error);
          }
        },

        toggle(key, type) {
          const open = get().expanded.includes(key);
          set((s) => ({
            expanded: open ? s.expanded.filter((k) => k !== key) : [...s.expanded, key],
          }));
          if (!open && type && !get().members[key]) void loadMembers(type.path, type.type);
        },

        async open(path, type, member, language = get().language) {
          const tabId = useWorkspace.getState().activeId;
          if (!(await decompileAccepted('assemblies.notice'))) return;
          try {
            const file = await backend.assemblyDecompile(
              path,
              type.fullName,
              language,
              member && { token: member.token, name: member.name },
            );
            const location = decompiledLocation(file.path);
            // The member's line in the sources of generated symbols; else the declaration of
            // the type in C# (a member decompiled alone starts with it), IL from its start.
            if (file.line) openLocation(tabId, location, file.line, 1);
            else if (language === 'csharp') {
              const document = await backend.decompiled.read(file.path);
              const at = declarationOf(document.text, type.fullName.split('+').pop());
              openLocation(tabId, location, at.line, at.column);
            } else openLocation(tabId, location, 1, 1);
          } catch (error) {
            notify.error(t('assemblies.decompileFailed'), error);
          }
        },
      };
    },
    {
      name: 'baku-assemblies',
      version: 1,
      partialize: (s) => ({ paths: s.paths, language: s.language }),
    },
  ),
);
