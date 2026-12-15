// Notes (a scratchpad, as Notepad++'s "new 1", lib/notes/documents.ts): untitled texts kept by
// Baku, global to the application (not to a workspace). The engine keeps their texts
// (`backend.notes`, written by the editor facade shortly after each change, editor/notes.ts);
// this store keeps what Baku knows besides (each note's number: "Note 3") and the list shown by
// the start page, the workspace home and the palette ("Notes: open …").
//
// A note stays until it is deleted: closing its tab keeps it (an empty note is deleted then),
// it comes back with the open editors at the next start, and a pinned tab stays first.
import { createElement } from 'react';
import { StickyNote } from 'lucide-react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { registerCommands, type Command } from '../lib/commands';
import { askConfirm } from '../lib/confirm';
import { newNoteId, nextNoteNumber, noteId, notePath } from '../lib/notes/documents';
import type { NoteFile } from '../lib/types';
import { useEditors } from './editors';
import { notify } from './toasts';

export interface NoteMeta {
  /** "Note 3". */
  number: number;
  /** Creation, in milliseconds since the Unix epoch. */
  createdMs: number;
}

interface NotesState {
  meta: Record<string, NoteMeta>;
  /** Notes on the disk, the most recent first (`null`: not listed yet). */
  files: NoteFile[] | null;
  /** Lists the notes again (start page, after a change). */
  refresh(): Promise<void>;
  /** A new note, opened in a main tab with the focus. */
  create(tabId: string): string;
  /** Opens a note in a main tab (closed first in the other main tabs: one model per note). */
  open(tabId: string, id: string): void;
  /** Deletes a note (asks first unless `confirmed`), closing its tabs. */
  remove(id: string, confirmed?: boolean): Promise<boolean>;
  /** A note was deleted by the editor (closed empty): forgotten. */
  forget(id: string): void;
}

/** "Note 3" (the number assigned at creation; `Note` alone when unknown). */
export function noteTitle(meta: NoteMeta | undefined): string {
  return meta ? t('notes.title', { number: meta.number }) : t('notes.untitled');
}

/** Title of a note's tab, by its path. */
export const noteTitleOf = (path: string) => {
  const id = noteId(path);
  return noteTitle(id ? useNotes.getState().meta[id] : undefined);
};

/** Main tabs showing a note. */
const tabsShowing = (path: string) =>
  Object.entries(useEditors.getState().tabs)
    .filter(([, state]) => state.docs.some((d) => d.path === path))
    .map(([tabId]) => tabId);

export const useNotes = create<NotesState>()(
  persist(
    (set, get) => ({
      meta: {},
      files: null,
      async refresh() {
        let files: NoteFile[];
        try {
          files = await backend.notes.list();
        } catch {
          return;
        }
        set((s) => {
          const meta = { ...s.meta };
          // A note found on the disk without its number (storage cleared): the next free one.
          for (const file of [...files].reverse())
            if (!meta[file.id])
              meta[file.id] = {
                number: nextNoteNumber(Object.values(meta).map((m) => m.number)),
                createdMs: file.modifiedMs,
              };
          // Numbers of notes gone (deleted elsewhere), unless open (a new note is written
          // only once typed in).
          const onDisk = new Set(files.map((f) => f.id));
          for (const id of Object.keys(meta))
            if (!onDisk.has(id) && !tabsShowing(notePath(id)).length) delete meta[id];
          return { files, meta };
        });
      },
      create(tabId) {
        const id = newNoteId();
        set((s) => ({
          meta: {
            ...s.meta,
            [id]: {
              number: nextNoteNumber(Object.values(s.meta).map((m) => m.number)),
              createdMs: Date.now(),
            },
          },
        }));
        useEditors.getState().open(tabId, notePath(id), { pin: true, focus: true });
        return id;
      },
      open(tabId, id) {
        const path = notePath(id);
        const editors = useEditors.getState();
        // Opened here first: the editor then sees it still shown and does not delete it.
        editors.open(tabId, path, { pin: true, focus: true });
        for (const other of tabsShowing(path)) if (other !== tabId) editors.close(other, [path]);
      },
      async remove(id, confirmed) {
        if (!confirmed) {
          const ok = await askConfirm({
            title: t('notes.confirmDelete.title', { title: noteTitle(get().meta[id]) }),
            message: t('notes.confirmDelete.message'),
            confirmLabel: t('notes.confirmDelete.confirm'),
            danger: true,
          });
          if (!ok) return false;
        }
        const path = notePath(id);
        for (const tabId of tabsShowing(path)) useEditors.getState().close(tabId, [path]);
        try {
          await backend.notes.remove(id);
        } catch (error) {
          notify.error(t('notes.deleteFailed'), error);
          return false;
        }
        get().forget(id);
        return true;
      },
      forget(id) {
        set((s) => {
          const { [id]: _gone, ...meta } = s.meta;
          return { meta, files: s.files?.filter((f) => f.id !== id) ?? null };
        });
      },
    }),
    {
      name: 'baku.notes',
      version: 1,
      partialize: (s) => ({ meta: s.meta }),
    },
  ),
);

/** Lists the notes again soon (after a write: the start page shows their first line). */
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
export function refreshNotesSoon(delay = 800) {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void useNotes.getState().refresh(), delay);
}

// ── Palette: "Notes: open …" for each note ─────────────────────────────────────────────────

let unregisterOpen: (() => void) | null = null;

/** One palette command per note on the disk (registered again when the list changes). */
function registerOpenCommands(files: readonly NoteFile[], activeTab: () => string) {
  unregisterOpen?.();
  const icon = createElement(StickyNote, { size: 15 });
  const commands: Command[] = files.map((file) => ({
    id: `notes.open.${file.id}`,
    label: (tr) =>
      tr('notes.commands.open', { title: noteTitle(useNotes.getState().meta[file.id]) }),
    group: (tr) => tr('notes.group'),
    hint: file.preview,
    icon,
    run: () => useNotes.getState().open(activeTab(), file.id),
  }));
  unregisterOpen = commands.length ? registerCommands(...commands) : null;
}

/**
 * The notes' palette commands, kept in step with the list (App.tsx). Returns the function that
 * stops.
 */
export function startNotes(activeTab: () => string): () => void {
  void useNotes.getState().refresh();
  const stop = useNotes.subscribe((state, previous) => {
    if (state.files !== previous.files || state.meta !== previous.meta)
      registerOpenCommands(state.files ?? [], activeTab);
  });
  return () => {
    stop();
    unregisterOpen?.();
    unregisterOpen = null;
  };
}

/** Whether a failed write was already reported (one toast until a write succeeds). */
let writeFailed = false;
export function reportNoteWrite(error: unknown | null) {
  if (error === null) {
    writeFailed = false;
    return;
  }
  if (writeFailed) return;
  writeFailed = true;
  notify.error(t('notes.writeFailed'), error);
}
