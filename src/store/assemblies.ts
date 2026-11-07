// Assembly explorer (ADR 0015, P2-M8): the assemblies opened (kept between sessions, like
// ILSpy's list), their types and members as the diagnostics host's decompiler reads them, and
// the decompiled documents it opens (C# or IL, read-only `decompiled:` locations). One list
// for Baku: an assembly belongs to no workspace. The tree's rows: lib/assemblies.ts.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { typeKey, type AssemblyEntry, type MembersEntry } from '../lib/assemblies';
import { backend } from '../lib/backend';
import { askConfirm } from '../lib/confirm';
import { declarationOf, decompiledLocation } from '../lib/decompiled';
import { openLocation } from '../lib/navigation';
import { allProjects } from '../lib/solutionEdit';
import type { AssemblyMember, AssemblyType, DecompileLanguage } from '../lib/types';
import { useLanguages } from './languages';
import { notify } from './toasts';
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

/** The notice of the first decompilation (shared with Roslyn's decompiled sources). */
async function accepted(): Promise<boolean> {
  if (useLanguages.getState().decompileNoticeAccepted) return true;
  const ok = await askConfirm({
    title: t('decompiled.notice.title'),
    message: t('assemblies.notice'),
    confirmLabel: t('decompiled.notice.confirm'),
  });
  if (ok) useLanguages.getState().set({ decompileNoticeAccepted: true });
  return ok;
}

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
        selected: null,
        setFilter: (filter) => set({ filter }),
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
          if (!(await accepted())) return;
          try {
            const file = await backend.assemblyDecompile(
              path,
              type.fullName,
              language,
              member && { token: member.token, name: member.name },
            );
            const location = decompiledLocation(file);
            // The declaration of the type in C#; IL starts with it.
            if (language === 'csharp' && !member) {
              const document = await backend.decompiled.read(file);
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
