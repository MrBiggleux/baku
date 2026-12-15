// Toolbar of a note's group in the editor area (lib/notes/documents.ts): its language, detected or
// chosen; Format and Minify for JSON and XML; Save as; Delete. Actions in noteActions.ts. Part of
// the editor chunk.
import { Braces, FileDown, Minimize2, StickyNote, Trash2 } from 'lucide-react';
import type { MutableRefObject } from 'react';
import { useNoteLanguages, type EditorView } from '../../editor';
import { languageById } from '../../editor/languages';
import { useT } from '../../i18n';
import { noteFormatOf } from '../../lib/notes/detect';
import { noteId } from '../../lib/notes/documents';
import { useLanguageOverrides, useLanguagePicker } from '../../store/languageOverrides';
import { useNotes } from '../../store/notes';
import { formatNote, noteLanguageKey, saveNoteAs } from './noteActions';
import '../../styles/notes.css';

/** Toolbar of a note: language (detected or chosen), Format, Minify, Save as, Delete. */
export function NoteTools({
  tabId,
  root,
  path,
  view,
}: {
  tabId: string;
  root: string;
  path: string;
  view: MutableRefObject<EditorView | null>;
}) {
  const t = useT();
  // React tip: narrow selectors (a string, a boolean): typing re-renders the toolbar only when
  // the detected language changes.
  const languageId = useNoteLanguages((s) => s.ids[noteLanguageKey(tabId, path)]);
  const chosen = useLanguageOverrides((s) => !!s.files[path]);
  if (!languageId) return null;
  const language = languageById(languageId);
  const name = language.name || t('groups.language.plainText');
  const format = noteFormatOf(languageId);
  const id = noteId(path);
  return (
    <div className="editor-tools note-tools" role="toolbar" aria-label={t('notes.toolbar')}>
      <StickyNote size={14} className="note-tools-icon" aria-hidden />
      <button
        type="button"
        className="note-language"
        data-tip={t('notes.changeLanguage')}
        onClick={() => useLanguagePicker.getState().show(tabId, path)}
      >
        {chosen ? name : t('notes.detected', { name })}
      </button>
      {format && (
        <>
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('notes.format', { format: format.toUpperCase() })}
            data-tip={t('notes.format', { format: format.toUpperCase() })}
            onClick={() => formatNote(tabId, path, false, view)}
          >
            <Braces size={14} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('notes.minify', { format: format.toUpperCase() })}
            data-tip={t('notes.minify', { format: format.toUpperCase() })}
            onClick={() => formatNote(tabId, path, true, view)}
          >
            <Minimize2 size={14} />
          </button>
        </>
      )}
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('notes.saveAs')}
        data-tip={t('notes.saveAs')}
        onClick={() => void saveNoteAs(tabId, root, path)}
      >
        <FileDown size={14} />
      </button>
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('notes.delete')}
        data-tip={t('notes.delete')}
        onClick={() => id && void useNotes.getState().remove(id)}
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}
