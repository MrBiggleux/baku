// Compile check of .NET Framework projects outside Windows (issue #37): what the engine would
// compile-check for the workspace of each main tab (status bar badge), and for a build target.
// The engine decides (platform, projects); this store only remembers its answer.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { Diagnostic } from '../lib/diagnostics';
import type { CompileCheck } from '../lib/types';
import { useSettings } from './settings';
import { useWorkspace } from './workspace';

interface CompileCheckState {
  /** By tab: the check of its workspace, `null` when there is none (or it is turned off). */
  tabs: Record<string, CompileCheck | null>;
  /** Asks the engine again for the workspace of a tab (opening, setting changed, each build). */
  load(tabId: string, target: string): Promise<CompileCheck | null>;
}

export const useCompileCheck = create<CompileCheckState>()((set) => ({
  tabs: {},
  async load(tabId, target) {
    let check: CompileCheck | null = null;
    if (useSettings.getState().netfxCompileCheck) {
      // Only an informative answer: a failure leaves the usual build label.
      check = await backend.dotnetCompileCheck(target).catch(() => null);
    }
    // A closed tab is not brought back by a late answer.
    if (useWorkspace.getState().tabs.some((tab) => tab.id === tabId))
      set((s) => ({ tabs: { ...s.tabs, [tabId]: check } }));
    return check;
  },
}));

/**
 * The check of a build target of a tab: its workspace (remembered for the badge) or one of its
 * projects; `null` for the usual `dotnet build`.
 */
export function compileCheckFor(tabId: string, target: string, workspacePath: string) {
  if (target === workspacePath) return useCompileCheck.getState().load(tabId, target);
  if (!useSettings.getState().netfxCompileCheck) return Promise.resolve(null);
  return backend.dotnetCompileCheck(target).catch(() => null);
}

/** Codes of the notes of the check (`baku_core::dotnet::netfx`, inline tasks): translated. */
const NOTES = ['BAKU001', 'BAKU002', 'BAKU003', 'BAKU004', 'BAKU005'] as const;

/** A note of the check in the language of the UI (MSBuild prints it in English). */
export function localizeNote(diagnostic: Diagnostic | null): Diagnostic | null {
  const code = NOTES.find((c) => c === diagnostic?.code);
  return code && diagnostic ? { ...diagnostic, message: t(`netfx.codes.${code}`) } : diagnostic;
}

// A closed tab forgets its check.
useWorkspace.subscribe((state) => {
  const tabs = useCompileCheck.getState().tabs;
  const open = new Set(state.tabs.map((tab) => tab.id));
  if (Object.keys(tabs).every((id) => open.has(id))) return;
  useCompileCheck.setState({
    tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
  });
});
