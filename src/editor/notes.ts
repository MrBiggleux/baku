// Notes in the editor facade (lib/notes/documents.ts): read and written through `backend.notes`
// (never the workspace), written shortly after each change (no "modified" state, nothing to
// save), their language detected from the text while it was not chosen by hand (status bar,
// palette), formatted or minified as JSON and XML as one undo step. A note closed empty is
// deleted; a note closed with text stays in the notes list.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { detectNoteLanguage, noteFormatOf } from '../lib/notes/detect';
import { noteId } from '../lib/notes/documents';
import { formatNote } from '../lib/notes/format';
import { useEditors } from '../store/editors';
import { languageOverride, useLanguageOverrides } from '../store/languageOverrides';
import { refreshNotesSoon, reportNoteWrite, useNotes } from '../store/notes';
import { notify } from '../store/toasts';
import { languageById, type LanguageDef } from './languages';
import { monaco } from './monaco';

/** Pause after the last keystroke before the note is written. */
const WRITE_DELAY_MS = 400;
/** Pause before the language is detected again (a paste, a few keystrokes). */
const DETECT_DELAY_MS = 250;

/** A loaded note, as the facade gives it. */
export interface NoteDocument {
  path: string;
  model: monaco.editor.ITextModel;
  /** Applies a language to the document (highlighting, rules). */
  setLanguage(language: LanguageDef): void;
  /** Its language now. */
  language(): LanguageDef;
}

/**
 * Language of each loaded note, by main tab and path (`<tab>\n<path>`): the note's toolbar
 * follows it (detected again while typing, or chosen by hand).
 */
export const useNoteLanguages = create<{ ids: Record<string, string> }>()(() => ({ ids: {} }));

/** Publishes (or, `null`, forgets) the language of a loaded note. */
export function publishNoteLanguage(tabId: string, path: string, id: string | null) {
  const key = `${tabId}\n${path}`;
  const { ids } = useNoteLanguages.getState();
  if (id === null) {
    if (!(key in ids)) return;
    const { [key]: _gone, ...rest } = ids;
    useNoteLanguages.setState({ ids: rest });
  } else if (ids[key] !== id) useNoteLanguages.setState({ ids: { ...ids, [key]: id } });
}

/** Writes waiting for the pause, by id: the text is read when the timer fires. */
const waiting = new Map<string, { timer: ReturnType<typeof setTimeout>; text: () => string }>();
/** Writes in progress, by id: a read of the same note waits for them. */
const writing = new Map<string, Promise<void>>();

function write(id: string, text: string): Promise<void> {
  const previous = writing.get(id) ?? Promise.resolve();
  const next = previous
    .catch(() => {})
    .then(() => backend.notes.write(id, text))
    .then(
      () => {
        reportNoteWrite(null);
        refreshNotesSoon();
      },
      (error: unknown) => reportNoteWrite(error),
    )
    .finally(() => {
      if (writing.get(id) === next) writing.delete(id);
    });
  writing.set(id, next);
  return next;
}

/** Writes a note now if a write is waiting. */
function flush(id: string): Promise<void> {
  const pending = waiting.get(id);
  if (!pending) return writing.get(id) ?? Promise.resolve();
  clearTimeout(pending.timer);
  waiting.delete(id);
  return write(id, pending.text());
}

/** The text of a note (after the writes of the same note still in progress). */
export async function readNote(path: string): Promise<string> {
  const id = noteId(path)!;
  await flush(id).catch(() => {});
  return backend.notes.read(id);
}

/** The language chosen by hand for a note (`undefined`: detected). */
const chosenLanguage = (path: string) => languageOverride(useLanguageOverrides.getState(), path);

/** The language of a note: chosen by hand, else detected from its text. */
export function noteLanguage(path: string, text: string): LanguageDef {
  return languageById(chosenLanguage(path) ?? detectNoteLanguage(text));
}

/**
 * Follows a loaded note: written after each pause, language detected again. Returns the
 * function that stops (the document is closed), writing what is left.
 */
export function watchNote(doc: NoteDocument): () => void {
  const id = noteId(doc.path)!;
  let detect: ReturnType<typeof setTimeout> | undefined;
  const subscription = doc.model.onDidChangeContent(() => {
    const pending = waiting.get(id);
    if (pending) clearTimeout(pending.timer);
    waiting.set(id, {
      timer: setTimeout(() => void flush(id), WRITE_DELAY_MS),
      text: () => doc.model.getValue(),
    });
    if (chosenLanguage(doc.path)) return;
    clearTimeout(detect);
    detect = setTimeout(() => {
      if (doc.model.isDisposed() || chosenLanguage(doc.path)) return;
      const detected = languageById(detectNoteLanguage(doc.model.getValue()));
      if (detected.id !== doc.language().id) doc.setLanguage(detected);
    }, DETECT_DELAY_MS);
  });
  return () => {
    subscription.dispose();
    clearTimeout(detect);
  };
}

/** Whether any main tab still shows a note. */
const shown = (path: string) =>
  Object.values(useEditors.getState().tabs).some((s) => s.docs.some((d) => d.path === path));

/**
 * A note's document is closed (its model about to be disposed): its last text written, or the
 * note deleted when it is empty and no other tab shows it.
 */
export function closeNote(path: string, text: string) {
  const id = noteId(path);
  if (!id) return;
  const pending = waiting.get(id);
  if (pending) {
    clearTimeout(pending.timer);
    waiting.delete(id);
  }
  if (!text.trim() && !shown(path)) {
    void (writing.get(id) ?? Promise.resolve())
      .catch(() => {})
      .then(() => backend.notes.remove(id))
      .then(
        () => useNotes.getState().forget(id),
        () => {},
      );
    return;
  }
  if (pending) void write(id, text);
}

/** Writes every waiting note at once (the window goes away). */
export function flushNotes() {
  for (const id of [...waiting.keys()]) void flush(id);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushNotes);
  window.addEventListener('beforeunload', flushNotes);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushNotes();
  });
}

/**
 * Formats (indents) or minifies a note in JSON or XML, as one undo step, with the indentation
 * of its model. A text that is not well-formed is left as it is: the place of the problem is
 * shown and selected.
 */
export function formatNoteModel(
  model: monaco.editor.ITextModel,
  language: string,
  minify: boolean,
  reveal: (line: number, column: number) => void,
): boolean {
  const format = noteFormatOf(language);
  if (!format) return false;
  const { insertSpaces, indentSize, tabSize } = model.getOptions();
  const result = formatNote(model.getValue(), format, minify, {
    indent: insertSpaces ? ' '.repeat(indentSize || tabSize) : '\t',
    eol: model.getEOL() === '\r\n' ? '\r\n' : '\n',
  });
  if (!result.ok) {
    notify.error(
      t('notes.formatFailed', {
        format: format.toUpperCase(),
        line: result.line,
        column: result.column,
      }),
    );
    reveal(result.line, result.column);
    return false;
  }
  if (result.text === model.getValue()) return true;
  model.pushStackElement();
  model.pushEditOperations(
    [],
    [{ range: model.getFullModelRange(), text: result.text }],
    () => null,
  );
  model.pushStackElement();
  return true;
}
