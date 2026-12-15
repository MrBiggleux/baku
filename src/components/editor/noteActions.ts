// Actions on notes in the editor area (lib/notes/documents.ts): "Save as", Format / Minify, the
// items of a note's tab menu and its palette commands. Kept apart from the toolbar component
// (NoteTools.tsx) so that Fast Refresh can reload the component alone.
import type { MutableRefObject } from 'react';
import { documentText, formatNoteDocument, useNoteLanguages, type EditorView } from '../../editor';
import { t as translate } from '../../i18n';
import type { Command } from '../../lib/commands';
import type { MenuItem } from '../../lib/contextMenu';
import { backend } from '../../lib/backend';
import { noteFormatOf } from '../../lib/notes/detect';
import { isNote, noteExtension, noteId } from '../../lib/notes/documents';
import { joinPath } from '../../lib/tasks';
import { toLocation } from '../../lib/wf3/documents';
import { useEditors } from '../../store/editors';
import { useLanguagePicker } from '../../store/languageOverrides';
import { noteTitleOf, useNotes } from '../../store/notes';
import { notify } from '../../store/toasts';

/** Key of a note's language in `useNoteLanguages`. */
export const noteLanguageKey = (tabId: string, path: string) => `${tabId}\n${path}`;

/** Language of a loaded note (`plaintext` until loaded). */
const noteLanguageOf = (tabId: string, path: string) =>
  useNoteLanguages.getState().ids[noteLanguageKey(tabId, path)] ?? 'plaintext';

/**
 * "Save as" of a note: written where the user chooses ("Note 3.json" proposed in the workspace).
 * Saved inside the workspace, the file replaces the note (opened in its place, the note
 * deleted); elsewhere, the note stays and the copy is reported.
 */
export async function saveNoteAs(tabId: string, root: string, path: string): Promise<void> {
  const id = noteId(path);
  const text = documentText(tabId, path);
  if (!id || text === undefined) return;
  const name = `${noteTitleOf(path)}.${noteExtension(noteLanguageOf(tabId, path))}`;
  let saved: string | null;
  try {
    saved = await backend.saveTextAs(root ? joinPath(root, name) : name, text);
  } catch (error) {
    notify.error(translate('notes.saveFailed'), error);
    return;
  }
  if (!saved) return;
  const location = root ? toLocation(root, saved) : saved;
  const inside = !!root && !/^(\/|[a-z]:\/)/i.test(location);
  if (!inside) {
    notify.success(translate('notes.savedCopy', { path: saved }));
    return;
  }
  useEditors.getState().open(tabId, location, { pin: true, focus: true });
  await useNotes.getState().remove(id, true);
  notify.success(translate('notes.saved', { path: location }));
}

/** Formats or minifies a note, selecting the place of a problem. */
export function formatNote(
  tabId: string,
  path: string,
  minify: boolean,
  view: MutableRefObject<EditorView | null>,
) {
  formatNoteDocument(tabId, path, minify, (line, column) => {
    view.current?.reveal(line, column);
    view.current?.focus();
  });
}

/** The items of a note's tab menu (instead of the file items: history, paths). */
export function noteMenuItems(tabId: string, root: string, path: string): MenuItem[] {
  const id = noteId(path);
  return [
    { label: translate('notes.saveAs'), onClick: () => void saveNoteAs(tabId, root, path) },
    {
      label: translate('notes.language'),
      onClick: () => useLanguagePicker.getState().show(tabId, path),
    },
    {
      label: translate('notes.delete'),
      danger: true,
      onClick: () => id && void useNotes.getState().remove(id),
    },
  ];
}

/**
 * Palette commands on the active note of a main tab: Format, Minify (JSON, XML), Save as,
 * Delete. `active` gives the active document while the tab is the active one.
 */
export function noteCommands(
  tabId: string,
  root: string,
  active: () => string | null,
  view: () => EditorView | undefined,
): Command[] {
  const group = (tr: typeof translate) => tr('notes.group');
  const note = () => {
    const path = active();
    return path && isNote(path) ? path : null;
  };
  const formatOf = () => {
    const path = note();
    return path ? noteFormatOf(noteLanguageOf(tabId, path)) : null;
  };
  const run = (minify: boolean) => () => {
    const path = note();
    if (path) formatNote(tabId, path, minify, { current: view() ?? null });
  };
  return [
    {
      id: 'notes.format',
      label: (tr) => tr('notes.commands.format', { format: formatOf()?.toUpperCase() ?? '' }),
      group,
      enabled: () => !!formatOf(),
      run: run(false),
    },
    {
      id: 'notes.minify',
      label: (tr) => tr('notes.commands.minify', { format: formatOf()?.toUpperCase() ?? '' }),
      group,
      enabled: () => !!formatOf(),
      run: run(true),
    },
    {
      id: 'notes.saveAs',
      label: (tr) => tr('notes.commands.saveAs'),
      group,
      enabled: () => !!note(),
      run: () => {
        const path = note();
        if (path) return saveNoteAs(tabId, root, path);
      },
    },
    {
      id: 'notes.delete',
      label: (tr) => tr('notes.commands.delete'),
      group,
      enabled: () => !!note(),
      run: () => {
        const id = noteId(note() ?? '');
        if (id) void useNotes.getState().remove(id);
      },
    },
  ];
}
