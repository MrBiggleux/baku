// Registry of the commands of Baku (new); fuzzy scoring from Gitsune ae9906a
// `src/components/CommandPalette.tsx` (`fuzzyScore`); differences: English comments, accents
// ignored (`fold`), word starts after camelCase humps.
import type { ReactNode } from 'react';
import { create } from 'zustand';
import type { Translate } from '../i18n';
import { fold } from './listbox';
import { chordStep, comboOf, type KeyEventLike, type ShortcutId } from './shortcuts';

/**
 * Commands: the actions offered by the command palette (components/CommandPalette.tsx) and run by
 * their keyboard shortcut (`commandForKey`). A feature registers its commands when it is mounted
 * and unregisters them when it is unmounted:
 *
 * ```ts
 * useEffect(() => {
 *   return registerCommands({ id: 'file.save', label: (t) => t('…'), shortcut: 'save', run });
 * }, []);
 * ```
 */

/** A text, or a function of the translation (re-evaluated when the language changes). */
export type CommandText = string | ((t: Translate) => string);

export interface Command {
  /** Unique id, by domain: `view.toggleSidebar`, `file.save`… */
  id: string;
  label: CommandText;
  /** Group shown as a title in the palette ("View", "File"…). */
  group?: CommandText;
  /** Discreet text after the label (path, current value…). */
  hint?: CommandText;
  icon?: ReactNode;
  /** Named shortcut that runs the command (shown in the palette and the menus). */
  shortcut?: ShortcutId;
  /** Hidden from the palette, and its shortcut inactive, while it returns false. */
  enabled?: () => boolean;
  run: () => void | Promise<void>;
}

export const textOf = (text: CommandText | undefined, t: Translate) =>
  typeof text === 'function' ? text(t) : (text ?? '');

interface RegistryState {
  /** Registered commands, in registration order (the palette keeps it without a query). */
  commands: readonly Command[];
}

/** Registered commands (React tip: a store, so the palette follows the registrations). */
export const useCommandRegistry = create<RegistryState>()(() => ({ commands: [] }));

/**
 * Registers commands (a command with the same id is replaced). Returns the function that
 * unregisters them, to return from an effect.
 */
export function registerCommands(...commands: Command[]): () => void {
  const ids = new Set(commands.map((c) => c.id));
  useCommandRegistry.setState((s) => ({
    commands: [...s.commands.filter((c) => !ids.has(c.id)), ...commands],
  }));
  return () =>
    // Only these objects: a newer registration of the same id stays.
    useCommandRegistry.setState((s) => ({
      commands: s.commands.filter((c) => !commands.includes(c)),
    }));
}

export function unregisterCommand(id: string) {
  useCommandRegistry.setState((s) => ({ commands: s.commands.filter((c) => c.id !== id) }));
}

const isEnabled = (c: Command) => c.enabled?.() ?? true;

/** Runs a registered command; false when it does not exist or is disabled. */
export function runCommand(id: string): boolean {
  const command = useCommandRegistry.getState().commands.find((c) => c.id === id);
  if (!command || !isEnabled(command)) return false;
  void command.run();
  return true;
}

/**
 * What a key press does to the registered commands: the enabled command whose shortcut it
 * completes (the latest registered wins), or `prefix` when it starts a chord (Ctrl+K of
 * Ctrl+K Ctrl+C). `pending`: the first stroke of a chord, pressed just before.
 */
export function resolveKey(
  e: KeyEventLike,
  pending: KeyEventLike | null = null,
  commands: readonly Command[] = useCommandRegistry.getState().commands,
  mac?: boolean,
): Command | 'prefix' | undefined {
  let prefix = false;
  for (let i = commands.length - 1; i >= 0; i--) {
    const c = commands[i];
    if (!c.shortcut) continue;
    const combo = comboOf(c.shortcut, mac);
    const step = combo && chordStep(e, combo, pending, mac);
    if (!step || !isEnabled(c)) continue;
    if (step === 'match') return c;
    prefix = true;
  }
  return prefix ? 'prefix' : undefined;
}

/** Enabled command bound to a modifier tapped twice (`Shift`; `double` shortcuts, issue #50). */
export function commandForDoubleTap(
  key: string,
  commands: readonly Command[] = useCommandRegistry.getState().commands,
  mac?: boolean,
): Command | undefined {
  for (let i = commands.length - 1; i >= 0; i--) {
    const c = commands[i];
    const combo = c.shortcut && comboOf(c.shortcut, mac);
    if (combo && combo.double && combo.key === key && isEnabled(c)) return c;
  }
  return undefined;
}

/** Enabled command whose single-stroke shortcut matches the keyboard event. */
export function commandForKey(
  e: KeyEventLike,
  commands: readonly Command[] = useCommandRegistry.getState().commands,
  mac?: boolean,
): Command | undefined {
  const found = resolveKey(e, null, commands, mac);
  return found === 'prefix' ? undefined : found;
}

/**
 * Fuzzy matching score: the letters of the query must appear in order; contiguous runs and word
 * starts (after a space, `/`, `_`, `.`, `-`, `:` or a lower-case → upper-case hump) count more; a
 * direct substring wins, all the more when it is at the start. Case and accents are ignored.
 * `-1`: no match.
 */
export function fuzzyScore(query: string, text: string): number {
  if (!query) return 0;
  const q = fold(query);
  const t = fold(text);
  const direct = t.indexOf(q);
  if (direct >= 0) return 1000 - direct + (direct === 0 ? 200 : 0);
  let score = 0;
  let last = -2;
  let from = 0;
  for (const ch of q) {
    if (ch === ' ') continue;
    const index = t.indexOf(ch, from);
    if (index < 0) return -1;
    score += index === last + 1 ? 12 : 1;
    const before = text[index - 1];
    const hump = !!before && /[a-z]/.test(before) && /[A-Z]/.test(text[index]);
    if (index === 0 || /[\s/_.:-]/.test(t[index - 1]) || hump) score += 8;
    last = index;
    from = index + 1;
  }
  return score;
}

/**
 * Commands shown by the palette for a query: without a query, the enabled commands grouped by
 * group (in the order of their first registration); with a query, the matching ones by score
 * (label first, then group and hint), at most `limit`.
 */
export function rankCommands(
  commands: readonly Command[],
  query: string,
  t: Translate,
  limit = 60,
): Command[] {
  const enabled = commands.filter(isEnabled);
  const q = query.trim();
  if (!q) {
    const groups = new Map<string, Command[]>();
    for (const c of enabled) {
      const group = textOf(c.group, t);
      groups.set(group, [...(groups.get(group) ?? []), c]);
    }
    return [...groups.values()].flat();
  }
  return enabled
    .map((c) => {
      const label = fuzzyScore(q, textOf(c.label, t));
      const other = fuzzyScore(q, `${textOf(c.group, t)} ${textOf(c.hint, t)}`);
      // The label counts more than the group or the hint.
      return { c, score: Math.max(label >= 0 ? label + 50 : -1, other) };
    })
    .filter((r) => r.score >= 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.c);
}

interface PaletteState {
  open: boolean;
  /**
   * Text the palette opens with: `>` for the commands, `''` for "Go to file", `@` / `#` for
   * the symbols (lib/quickOpen.ts, issue #41).
   */
  initial: string;
  /** Opens the palette on the commands (`>`), or with `initial`. */
  show: (initial?: string) => void;
  hide: () => void;
}

/** Open state of the command palette. */
export const usePalette = create<PaletteState>()((set) => ({
  open: false,
  initial: '>',
  show: (initial = '>') => set({ open: true, initial }),
  hide: () => set({ open: false }),
}));
