// C# scratches (LINQPad-like, `.csx`) and the SQL console (`.sql`): one kernel per document,
// the scratch host (dotnet/Baku.Scratch, `baku_core::scratch`) kept running, alone or in the
// context of a project of the solution (built when its kernel starts), so a scratch sees the
// project's types, packages, configuration and DbContexts. Each run's dumps and console output
// come as events and fill the results (components/scratch/ScratchPanel.tsx). What each document
// runs in (project, context, connection) is remembered per workspace.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { askConfirm } from '../lib/confirm';
import type {
  DumpNode,
  ScratchCompletion,
  ScratchDiagnostic,
  ScratchEvent,
  ScratchInfo,
  ScratchRunResult,
  SqlRunResult,
  Workspace,
} from '../lib/types';
import { joinPath } from '../lib/tasks';
import { useBuild } from './build';
import { useEditors } from './editors';
import { useLayout } from './layout';
import { notify } from './toasts';
import { buildAndWait } from './debug';
import { projectAssembly } from './ef';
import { useWorkspace } from './workspace';

export type ScratchMode = 'csharp' | 'sql';

/** What a document runs in. `context` undefined: the only context, if there is one. */
export interface ScratchChoice {
  project: string | null;
  context?: string | null;
  /** SQL: a connection string name of the project's appsettings (else the context's). */
  connection?: string | null;
}

export type ScratchEntry =
  | { id: number; kind: 'dump'; title?: string; node: DumpNode }
  | { id: number; kind: 'console'; text: string; stderr: boolean };

export type ScratchStatus = 'idle' | 'building' | 'starting' | 'ready' | 'running';

export interface ScratchDoc {
  status: ScratchStatus;
  /** Project the kernel runs in (`null`: none), when it runs. */
  kernelProject: string | null | undefined;
  info: ScratchInfo | null;
  entries: ScratchEntry[];
  result: { kind: 'csharp'; value: ScratchRunResult } | { kind: 'sql'; value: SqlRunResult } | null;
  diagnostics: ScratchDiagnostic[];
  error: unknown;
  /** Start of the run in progress (ms). */
  startedAt: number | null;
}

const EMPTY: ScratchDoc = {
  status: 'idle',
  kernelProject: undefined,
  info: null,
  entries: [],
  result: null,
  diagnostics: [],
  error: null,
  startedAt: null,
};

/** React tip: one constant, so a selector reading it returns the same object each time. */
const NO_CHOICE: ScratchChoice = { project: null };

/** Entries kept per document (a loop dumping forever stays bounded). */
const MAX_ENTRIES = 2000;

/** `.sql` documents are SQL queries, everything else C#. */
export const scratchMode = (path: string): ScratchMode => (/\.sql$/i.test(path) ? 'sql' : 'csharp');

/** Is this document a scratch (`.csx`) or a query (`.sql`) the panel runs? */
export const isScratch = (path: string | null | undefined) => !!path && /\.(csx|sql)$/i.test(path);

const keyOf = (tabId: string, path: string) => `${tabId}|${path}`;
const workspaceOf = (tabId: string): Workspace | null =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;
const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '');

/** The context a document uses: the chosen one, or the only one of its application. */
export function contextOf(choice: ScratchChoice | undefined, info: ScratchInfo | null) {
  if (choice?.context !== undefined) return choice.context;
  return info?.contexts.length === 1 ? info.contexts[0].fullName : null;
}

interface ScratchState {
  docs: Record<string, ScratchDoc>;
  /** By workspace path, then document path (saved). */
  choices: Record<string, Record<string, ScratchChoice>>;
  doc(tabId: string, path: string): ScratchDoc;
  choice(tabId: string, path: string): ScratchChoice;
  /** Changes what the document runs in; another project stops its kernel. */
  setChoice(tabId: string, path: string, change: Partial<ScratchChoice>): void;
  /**
   * Starts the document's kernel if it does not run (or runs another project, or a build
   * happened since): the project built first when `build`.
   */
  ensureKernel(tabId: string, path: string, build: boolean): Promise<boolean>;
  /** Runs the code (the selection or the whole document). */
  run(tabId: string, path: string, code: string): Promise<void>;
  /** Stops the run (the kernel ends with it). */
  stop(tabId: string, path: string): void;
  /** Builds the project again and restarts the kernel. */
  restart(tabId: string, path: string): Promise<void>;
  clear(tabId: string, path: string): void;
  /** Editor services of `.csx` documents (editor/scratch.ts); `null` when no kernel answers. */
  complete(
    tabId: string,
    path: string,
    code: string,
    position: number,
  ): Promise<ScratchCompletion[] | null>;
  hover(
    tabId: string,
    path: string,
    code: string,
    position: number,
  ): Promise<{ text: string; documentation?: string } | null>;
  diagnose(tabId: string, path: string, code: string): Promise<ScratchDiagnostic[] | null>;
  /** Forgets a closed tab's documents (their kernels stop). */
  forgetTab(tabId: string): void;
}

/** Build result seen when each kernel started: another one means new assemblies. */
const builtWith = new Map<string, unknown>();
/** Starts in progress, by document. */
const starting = new Map<string, Promise<boolean>>();
let listening = false;

export const useScratch = create<ScratchState>()(
  persist(
    (set, get) => {
      const update = (key: string, change: (d: ScratchDoc) => Partial<ScratchDoc>) =>
        set((s) => {
          const current = s.docs[key] ?? EMPTY;
          return { docs: { ...s.docs, [key]: { ...current, ...change(current) } } };
        });

      function listen() {
        if (listening) return;
        listening = true;
        backend.onScratchEvent((event: ScratchEvent) => {
          const key = event.kernel;
          if (!get().docs[key]) return;
          if (event.event === 'exit') {
            builtWith.delete(key);
            update(key, (d) => ({
              status: 'idle',
              kernelProject: undefined,
              startedAt: null,
              info: d.info,
            }));
            return;
          }
          update(key, (d) => {
            const id = (d.entries.at(-1)?.id ?? 0) + 1;
            const last = d.entries.at(-1);
            // Console output of one stream stays one block.
            if (
              event.event === 'console' &&
              last?.kind === 'console' &&
              last.stderr === event.stderr
            ) {
              const merged = { ...last, text: last.text + event.text };
              return { entries: [...d.entries.slice(0, -1), merged] };
            }
            const entry: ScratchEntry =
              event.event === 'dump'
                ? { id, kind: 'dump', title: event.title, node: event.node }
                : { id, kind: 'console', text: event.text, stderr: event.stderr };
            return { entries: [...d.entries, entry].slice(-MAX_ENTRIES) };
          });
        });
      }

      async function startKernel(tabId: string, path: string, build: boolean): Promise<boolean> {
        const key = keyOf(tabId, path);
        const workspace = workspaceOf(tabId);
        if (!workspace) return false;
        const { project } = get().choice(tabId, path);
        update(key, () => ({ error: null }));
        if (project && build) {
          update(key, () => ({ status: 'building' }));
          const outcome = await buildAndWait(tabId, project);
          // As F5: a failed build may still run the last built version.
          const anyway =
            outcome === 'failed' &&
            (await askConfirm({
              title: t('debug.buildFailed.title'),
              message: t('debug.buildFailed.message'),
              confirmLabel: t('debug.buildFailed.confirm'),
            }));
          if (outcome !== 'succeeded' && !anyway) {
            update(key, () => ({
              status: 'idle',
              error: { code: 'ef-not-built', subject: project.split('/').pop() },
            }));
            return false;
          }
        }
        update(key, () => ({ status: 'starting' }));
        try {
          const app = project ? await projectAssembly(tabId, project) : null;
          const info = await backend.scratchStart(key, {
            app,
            workingDir: project ? folderOf(joinPath(workspace.root, project)) : workspace.root,
          });
          builtWith.set(key, useBuild.getState().tabs[tabId]?.result ?? null);
          update(key, () => ({ status: 'ready', info, kernelProject: project }));
          return true;
        } catch (error) {
          update(key, () => ({ status: 'idle', error, kernelProject: undefined }));
          return false;
        }
      }

      /** The kernel answers for this document's project, with the assemblies of the last build. */
      const current = (tabId: string, path: string) => {
        const key = keyOf(tabId, path);
        const doc = get().docs[key];
        if (!doc || doc.kernelProject === undefined) return false;
        if (doc.kernelProject !== get().choice(tabId, path).project) return false;
        return (
          !doc.kernelProject ||
          builtWith.get(key) === (useBuild.getState().tabs[tabId]?.result ?? null)
        );
      };

      return {
        docs: {},
        choices: {},
        doc: (tabId, path) => get().docs[keyOf(tabId, path)] ?? EMPTY,
        choice(tabId, path) {
          const workspace = workspaceOf(tabId)?.path ?? '';
          return get().choices[workspace]?.[path] ?? NO_CHOICE;
        },
        setChoice(tabId, path, change) {
          const workspace = workspaceOf(tabId)?.path ?? '';
          const before = get().choice(tabId, path);
          const next = { ...before, ...change };
          // Another project: its contexts and connections are another application's.
          if ('project' in change && change.project !== before.project) {
            next.context = undefined;
            next.connection = undefined;
          }
          set((s) => ({
            choices: { ...s.choices, [workspace]: { ...s.choices[workspace], [path]: next } },
          }));
          if (next.project !== before.project) {
            void backend.scratchStop(keyOf(tabId, path)).catch(() => {});
            update(keyOf(tabId, path), () => ({
              status: 'idle',
              kernelProject: undefined,
              info: null,
            }));
          }
        },

        async ensureKernel(tabId, path, build) {
          listen();
          const key = keyOf(tabId, path);
          if (current(tabId, path)) return true;
          const pending = starting.get(key);
          if (pending) return pending;
          // A build since the kernel started: new assemblies, no need to build again.
          const rebuilt = get().docs[key]?.kernelProject !== undefined;
          const started = startKernel(tabId, path, build && !rebuilt).finally(() =>
            starting.delete(key),
          );
          starting.set(key, started);
          return started;
        },

        async run(tabId, path, code) {
          const key = keyOf(tabId, path);
          const doc = get().doc(tabId, path);
          if (doc.status === 'running' || doc.status === 'building' || doc.status === 'starting')
            return;
          if (!(await get().ensureKernel(tabId, path, true))) return;
          // The build may have brought the Error List forward: the results come back.
          useLayout.getState().show('scratch');
          const choice = get().choice(tabId, path);
          const info = get().doc(tabId, path).info;
          update(key, () => ({
            status: 'running',
            entries: [],
            result: null,
            diagnostics: [],
            error: null,
            startedAt: Date.now(),
          }));
          try {
            if (scratchMode(path) === 'sql') {
              const connection = choice.connection ?? null;
              const value = await backend.scratchRequest<SqlRunResult>(key, 'sql', {
                query: code,
                ...(connection
                  ? { connectionName: connection }
                  : { context: contextOf(choice, info) }),
              });
              update(key, () => ({ result: { kind: 'sql', value } }));
            } else {
              const value = await backend.scratchRequest<ScratchRunResult>(key, 'run', {
                code,
                context: contextOf(choice, info),
              });
              update(key, () => ({
                result: { kind: 'csharp', value },
                diagnostics: value.diagnostics ?? [],
              }));
            }
          } catch (error) {
            update(key, () => ({ error }));
          } finally {
            update(key, (d) => ({
              status: d.status === 'running' ? 'ready' : d.status,
              startedAt: null,
            }));
          }
        },

        stop(tabId, path) {
          const key = keyOf(tabId, path);
          builtWith.delete(key);
          void backend.scratchStop(key).catch(() => {});
          update(key, () => ({ status: 'idle', kernelProject: undefined, startedAt: null }));
        },

        async restart(tabId, path) {
          get().stop(tabId, path);
          await startKernel(tabId, path, true);
        },

        clear: (tabId, path) =>
          update(keyOf(tabId, path), () => ({
            entries: [],
            result: null,
            error: null,
            diagnostics: [],
          })),

        async complete(tabId, path, code, position) {
          if (!(await get().ensureKernel(tabId, path, false))) return null;
          const choice = get().choice(tabId, path);
          return backend
            .scratchRequest<ScratchCompletion[]>(keyOf(tabId, path), 'complete', {
              code,
              position,
              context: contextOf(choice, get().doc(tabId, path).info),
            })
            .catch(() => null);
        },

        async hover(tabId, path, code, position) {
          if (!current(tabId, path)) return null;
          const choice = get().choice(tabId, path);
          return backend
            .scratchRequest<{ text: string; documentation?: string } | null>(
              keyOf(tabId, path),
              'hover',
              { code, position, context: contextOf(choice, get().doc(tabId, path).info) },
            )
            .catch(() => null);
        },

        async diagnose(tabId, path, code) {
          if (!current(tabId, path)) return null;
          const choice = get().choice(tabId, path);
          return backend
            .scratchRequest<ScratchDiagnostic[]>(keyOf(tabId, path), 'diagnose', {
              code,
              context: contextOf(choice, get().doc(tabId, path).info),
            })
            .catch(() => null);
        },

        forgetTab(tabId) {
          const docs = { ...get().docs };
          for (const key of Object.keys(docs))
            if (key.startsWith(`${tabId}|`)) {
              void backend.scratchStop(key).catch(() => {});
              builtWith.delete(key);
              delete docs[key];
            }
          set({ docs });
        },
      };
    },
    {
      name: 'baku.scratch',
      version: 1,
      partialize: (s) => ({ choices: s.choices }),
    },
  ),
);

// A closed main tab stops its kernels.
useWorkspace.subscribe((state, previous) => {
  for (const tab of previous.tabs)
    if (!state.tabs.some((t) => t.id === tab.id)) useScratch.getState().forgetTab(tab.id);
});

/** Template of a new C# scratch. */
export const SCRATCH_TEMPLATE = `// C# scratch: top-level statements, await, and .Dump() to show a value.
// The last expression without a semicolon is shown too. Ctrl+Enter runs (the selection only, if any).
var now = DateTime.Now;
now.Dump("Now");

Enumerable.Range(1, 5).Select(i => new { Number = i, Square = i * i })
`;

/** Template of a new SQL query. */
export const SQL_TEMPLATE = `-- SQL console: runs on the connection of the project's DbContext, or of a connection string
-- of its appsettings, through the project's own provider. Ctrl+Enter runs (the selection only, if any).
SELECT 1 AS Value;
`;

/** Creates `.baku/scratch/<Name><n>.<ext>` and opens it. */
export async function newScratch(tabId: string, root: string, kind: 'csharp' | 'sql') {
  const [base, ext, text] =
    kind === 'csharp' ? ['Scratch', 'csx', SCRATCH_TEMPLATE] : ['Query', 'sql', SQL_TEMPLATE];
  for (let n = 1; n < 1000; n++) {
    const path = `.baku/scratch/${base}${n}.${ext}`;
    try {
      await backend.createFile(root, path, text);
      useEditors.getState().open(tabId, path, { pin: true });
      return path;
    } catch (error) {
      if ((error as { code?: string })?.code !== 'already-exists') {
        notify.error(path, error);
        return null;
      }
    }
  }
  return null;
}
