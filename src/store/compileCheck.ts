// .NET Framework projects (issues #37, #69): how the engine would build the workspace of each
// main tab (status bar badge: compile check or Visual Studio's MSBuild), and a build target.
// The engine decides (platform, projects, setting); this store only remembers its answer.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { Diagnostic } from '../lib/diagnostics';
import type { CompileCheck } from '../lib/types';
import { useSettings } from './settings';
import { useWorkspace } from './workspace';

interface CompileCheckState {
  /** By tab: the check of its workspace, `null` when there is none (or the usual build). */
  tabs: Record<string, CompileCheck | null>;
  /** Asks the engine again for the workspace of a tab (opening, setting changed, each build). */
  load(tabId: string, target: string): Promise<CompileCheck | null>;
}

/** The engine's answer for the current setting (informative: a failure is the usual build). */
const ask = (target: string) =>
  backend
    .dotnetCompileCheck(target, useSettings.getState().netfxBuild)
    .catch((): CompileCheck | null => null);

export const useCompileCheck = create<CompileCheckState>()((set) => ({
  tabs: {},
  async load(tabId, target) {
    const check = await ask(target);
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
  return ask(target);
}

/** Codes of the notes of the check (`baku_core::dotnet::netfx`, its targets): translated. */
const NOTES = [
  'BAKU001',
  'BAKU002',
  'BAKU003',
  'BAKU004',
  'BAKU005',
  'BAKU006',
  'BAKU007',
  'BAKU008',
] as const;

/** A note of the check in the language of the UI (MSBuild prints it in English). */
export function localizeNote(diagnostic: Diagnostic | null): Diagnostic | null {
  const code = NOTES.find((c) => c === diagnostic?.code);
  if (diagnostic?.code === 'MSB4236')
    // An SDK not found: MSBuild's message, then why it happens outside Visual Studio.
    return { ...diagnostic, message: `${diagnostic.message} — ${t('netfx.sdkNotFound')}` };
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
