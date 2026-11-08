// Developer toolbox: which tool the window shows and what it was opened with (a selection, a
// file), and the file chosen for "Compare with selected" in the explorer. The window's chunk is
// loaded on its first opening (DevToolsHost, `React.lazy`). Inputs stay in memory only: a JWT or
// a secret pasted in a tool is never written to a file (CLAUDE.md "Secrets").
import { create } from 'zustand';
import type { LiteralEncoding } from '../lib/regex/literal';
import { loadedEditorPort } from '../lib/ai/editorPort';
import { useWorkspace } from './workspace';

export const DEV_TOOLS = [
  'json',
  'xml',
  'compare',
  'hash',
  'guid',
  'color',
  'encode',
  'jwt',
  'time',
  'regex',
  'case',
  'bases',
] as const;
export type DevToolId = (typeof DEV_TOOLS)[number];

/** What a tool is opened with. */
export interface DevToolInput {
  /** A text (the editor's selection, a file's content). */
  text?: string;
  /** Compare: the two sides, with the names shown above them. */
  left?: { text: string; name: string };
  right?: { text: string; name: string };
  /** Hash: a file to hash (absolute path). */
  file?: string;
  /** Regex: a pattern of the code, and where to write it back. */
  regex?: RegexInput;
}

/** A regular expression opened from the editor (the tester can write it back). */
export interface RegexInput {
  pattern: string;
  flavour: 'dotnet' | 'js';
  /** `i`, `m`, `s`, `u` from the code's options. */
  flags: string;
  /** As written in the code (`RegexOptions.IgnoreCase`). */
  optionsText: string;
  target?: RegexTarget;
}

/** The literal's content in a document, as it was when the tester opened. */
export interface RegexTarget {
  tabId: string;
  /** Relative to the workspace root. */
  path: string;
  root: string;
  /** 0-based line and character of the content's start and end. */
  start: { line: number; character: number };
  end: { line: number; character: number };
  /** The content as written then (checked before writing back). */
  original: string;
  encoding: LiteralEncoding;
}

interface DevToolsState {
  open: boolean;
  /** Opened once: the chunk is loaded and stays mounted (closing animation). */
  loaded: boolean;
  tool: DevToolId;
  /** The last input given to each tool, with the opening that gave it (taken once). */
  inputs: Partial<Record<DevToolId, { input: DevToolInput; opening: number }>>;
  /** The explorer's "Select for compare": the first file of a comparison. */
  compareFirst: { tabId: string; path: string } | null;
  show(tool?: DevToolId, input?: DevToolInput): void;
  select(tool: DevToolId): void;
  close(): void;
  selectForCompare(tabId: string, path: string): void;
}

let openings = 0;

export const useDevTools = create<DevToolsState>()((set) => ({
  open: false,
  loaded: false,
  tool: 'json',
  inputs: {},
  compareFirst: null,
  show: (tool, input) =>
    set((s) => ({
      open: true,
      loaded: true,
      tool: tool ?? s.tool,
      inputs: tool && input ? { ...s.inputs, [tool]: { input, opening: ++openings } } : s.inputs,
    })),
  select: (tool) => set({ tool }),
  close: () => set({ open: false }),
  selectForCompare: (tabId, path) => set({ compareFirst: { tabId, path } }),
}));

/** The selection of the active editor (only when the editor is already loaded). */
export function editorSelection(): string | undefined {
  const tabId = useWorkspace.getState().activeId;
  return (tabId && loadedEditorPort()?.selection(tabId)?.text) || undefined;
}

/** Opens a tool with the editor's selection, if any. */
export function openTool(tool: DevToolId) {
  const text = editorSelection();
  useDevTools.getState().show(tool, text ? { text } : undefined);
}
