// Workspace trust (ADR 0023): whether the code of the open folders may run. The decisions are the
// engine's (`baku_core::trust`), which refuses by itself what runs in an untrusted folder; this
// store asks the question when a workspace opens, says when a tab is restricted, and starts again
// what was refused once the user trusts a folder.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { TrustDecision, TrustStatus, Workspace } from '../lib/types';
import { useDotnet } from './dotnet';
import { useLsp } from './lsp';
import { useTasks } from './tasks';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

interface TrustState {
  /** Trust of the roots of the open workspaces, by folder; absent while the engine answers. */
  roots: Readonly<Record<string, TrustStatus>>;
  /** Tabs whose question was closed without an answer: restricted, not asked again. */
  later: readonly string[];
  /** Tab whose trust is reviewed (status bar, palette), whatever was decided. */
  reviewing: string | null;
  /** Shows the question again for the active tab. */
  review(): void;
  /** Closes the question without deciding: the folder stays restricted. */
  dismiss(tabId: string): void;
  /** Decides for the roots of a tab (`parent`: for the folder that holds the main one too). */
  decide(tabId: string, decision: TrustDecision, parent?: boolean): Promise<void>;
  /** Forgets a decision (Settings): asked again. */
  forget(path: string): Promise<void>;
}

const normal = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '');

/** The roots of a workspace: its own folder, then the attached ones. */
export const rootsToTrust = (workspace: Workspace) => [
  { root: workspace.root, opened: workspace.path },
  ...(workspace.attached ?? []).map((folder) => ({ root: folder.path, opened: folder.path })),
];

/**
 * The folder that holds a workspace, when trusting it whole makes sense: never a drive, the home
 * folder or the folder of the users.
 */
export function trustableParent(root: string): string | null {
  const parent = normal(root).split('/').slice(0, -1).join('/');
  if (!parent || /^[a-z]:$/i.test(parent)) return null;
  if (/^(\/(home|Users)|[a-z]:\/Users)(\/[^/]+)?$/i.test(parent) || parent === '/root') return null;
  // Written as the system does (`C:\source`), as in the rest of the dialog.
  return root.includes('\\') ? parent.replace(/\//g, '\\') : parent;
}

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

/** Trust of a workspace: the least trusted of its roots; `null` until the engine answered. */
export function trustOf(
  roots: Readonly<Record<string, TrustStatus>>,
  workspace: Workspace | null | undefined,
): TrustStatus | null {
  if (!workspace) return null;
  const found = rootsToTrust(workspace).map(({ root }) => roots[root]);
  if (found.includes('unknown')) return 'unknown';
  if (found.includes('restricted')) return 'restricted';
  return found.includes(undefined as never) ? null : 'trusted';
}

/** What the trust changed for a tab: refused work starts again, work now refused stops. */
function apply(tabId: string, workspace: Workspace) {
  // The servers that were refused start; TypeScript changes between its own and Baku's.
  for (const language of Object.keys(useLsp.getState().tabs[tabId] ?? {}))
    void backend.lspRestart(tabId, language).catch(() => {});
  // A host that runs is stopped, then started again if it may be.
  void backend
    .dotnetStop(tabId)
    .catch(() => {})
    .then(() => useDotnet.getState().evaluate(tabId, workspace, true));
  // The Cargo workspaces are read by cargo.
  if (useTasks.getState().tabs[tabId]) void useTasks.getState().load(tabId, true);
}

/** Folders being asked about. */
const asking = new Set<string>();

export const useTrust = create<TrustState>()((set, get) => {
  /** Reads again the trust of every open root, and applies what changed. */
  async function refresh() {
    const { tabs } = useWorkspace.getState();
    const before = get().roots;
    const roots: Record<string, TrustStatus> = {};
    for (const { workspace } of tabs)
      for (const { root, opened } of workspace ? rootsToTrust(workspace) : [])
        roots[root] ??= await backend.trustStatus(root, opened).catch(() => 'unknown' as const);
    set({ roots });
    for (const { id, workspace } of tabs)
      if (
        workspace &&
        (trustOf(before, workspace) === 'trusted') !== (trustOf(roots, workspace) === 'trusted')
      )
        apply(id, workspace);
  }

  return {
    roots: {},
    later: [],
    reviewing: null,
    review: () => set({ reviewing: useWorkspace.getState().activeId }),
    dismiss: (tabId) =>
      set((s) => ({
        reviewing: null,
        later: s.later.includes(tabId) ? s.later : [...s.later, tabId],
      })),
    async decide(tabId, decision, parent) {
      const workspace = workspaceOf(tabId);
      if (!workspace) return;
      const holder = parent && decision === 'trusted' ? trustableParent(workspace.root) : null;
      try {
        if (holder) await backend.setTrust(holder, decision);
        for (const { root, opened } of rootsToTrust(workspace)) {
          // Already so by the folder that holds it: one line in the settings, not two.
          if (holder && (await backend.trustStatus(root, opened)) === decision) continue;
          await backend.setTrust(root, decision);
        }
      } catch (error) {
        notify.error(t('trust.failed'), error);
        return;
      }
      set((s) => ({ reviewing: null, later: s.later.filter((id) => id !== tabId) }));
      await refresh();
    },
    async forget(path) {
      try {
        await backend.setTrust(path, null);
      } catch (error) {
        notify.error(t('trust.failed'), error);
        return;
      }
      await refresh();
    },
  };
});

/** Asks the engine about the roots of the open workspaces not known yet. */
function ask() {
  const { tabs } = useWorkspace.getState();
  for (const { workspace } of tabs)
    for (const { root, opened } of workspace ? rootsToTrust(workspace) : []) {
      if (useTrust.getState().roots[root] || asking.has(root)) continue;
      asking.add(root);
      void backend
        .trustStatus(root, opened)
        // Not known: the engine refuses anyway, the question is asked.
        .catch(() => 'unknown' as const)
        .then((status) => {
          asking.delete(root);
          useTrust.setState((s) => ({ roots: { ...s.roots, [root]: status } }));
        });
    }
}

useWorkspace.subscribe((state, previous) => {
  if (state.tabs !== previous.tabs) ask();
});
ask();
