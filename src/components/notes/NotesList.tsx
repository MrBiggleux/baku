// The notes list (store/notes.ts) of the start page and of a workspace's home: "New note", then
// each note with its first line, the most recent first; a click opens it in the current main
// tab, the bin deletes it.
import { Plus, StickyNote, Trash2 } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import type { NoteFile } from '../../lib/types';
import { noteTitle, useNotes } from '../../store/notes';
import { Keys } from '../ui';
import '../../styles/notes.css';

/** Notes shown before "Show all". */
const FIRST = 6;

export function NotesList({ tabId }: { tabId: string }) {
  const t = useT();
  const files = useNotes((s) => s.files);
  const [all, setAll] = useState(false);

  // React tip: the list is read when the page shows; the store keeps it for the next time.
  useEffect(() => {
    void useNotes.getState().refresh();
  }, []);

  const shown = all ? (files ?? []) : (files ?? []).slice(0, FIRST);
  return (
    <>
      <button
        type="button"
        className="start-action"
        onClick={() => useNotes.getState().create(tabId)}
      >
        <StickyNote size={18} />
        <span className="ellipsis">{t('notes.new')}</span>
        <span className="faint">
          <Keys id="newNote" />
        </span>
      </button>
      {files && files.length === 0 && <p className="faint">{t('notes.empty')}</p>}
      {shown.length > 0 && (
        <ul className="notes-list" aria-label={t('notes.group')}>
          {shown.map((file) => (
            <NoteItem key={file.id} tabId={tabId} file={file} />
          ))}
        </ul>
      )}
      {!all && files && files.length > FIRST && (
        <button type="button" className="btn ghost small notes-more" onClick={() => setAll(true)}>
          <Plus size={14} aria-hidden />
          {t('notes.showAll', { count: files.length })}
        </button>
      )}
    </>
  );
}

// React tip: `memo` with props that keep their identity (`file` comes from the store): typing
// in a note re-renders only its own row once the list is read again.
const NoteItem = memo(function NoteItem({ tabId, file }: { tabId: string; file: NoteFile }) {
  const t = useT();
  const locale = useLocale();
  const meta = useNotes((s) => s.meta[file.id]);
  const title = noteTitle(meta);
  const modified = new Date(file.modifiedMs);
  const today = modified.toDateString() === new Date().toDateString();
  const date = today
    ? modified.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : modified.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  return (
    <li className="notes-item">
      <button
        type="button"
        className="notes-open"
        onClick={() => useNotes.getState().open(tabId, file.id)}
      >
        <StickyNote size={16} className="notes-open-icon" aria-hidden />
        <span className="notes-open-text">
          <span className="notes-open-title">{title}</span>
          <span className="notes-open-preview faint ellipsis">
            {file.preview || t('notes.emptyNote')}
          </span>
        </span>
        <span className="faint notes-open-date">{date}</span>
      </button>
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('notes.deleteNamed', { title })}
        data-tip={t('notes.delete')}
        onClick={() => void useNotes.getState().remove(file.id)}
      >
        <Trash2 size={12} />
      </button>
    </li>
  );
});
