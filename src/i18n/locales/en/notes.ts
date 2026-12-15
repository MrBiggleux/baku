import type { Messages } from '../../index';

/** Notes: untitled texts kept by Baku, a Notepad++-like scratchpad (store/notes.ts). */
export const notes: Messages['notes'] = {
  title: 'Note {number}',
  untitled: 'Note',
  group: 'Notes',
  commands: {
    new: 'Notes: new note',
    open: 'Notes: open “{title}”',
    format: 'Notes: format the {format}',
    minify: 'Notes: minify the {format}',
    saveAs: 'Notes: save as…',
    delete: 'Notes: delete the note',
  },
  new: 'New note',
  empty:
    'A note keeps a text without a file: saved automatically, back at the next start. Paste JSON or XML in it: it is recognised and formatted.',
  emptyNote: '(empty)',
  showAll: { one: 'Show the note', other: 'Show the {count} notes' },
  toolbar: 'Note',
  tabTip: '{title}: saved automatically in Baku',
  detected: '{name} (detected)',
  changeLanguage: 'Change the language of the note',
  language: 'Language…',
  format: 'Format the {format}',
  minify: 'Minify the {format}',
  formatFailed: 'Invalid {format}: line {line}, column {column}.',
  saveAs: 'Save as…',
  saveFailed: 'The note could not be saved to a file.',
  saved: 'Note saved to {path}.',
  savedCopy: 'Copy saved to {path}; the note stays in Baku.',
  delete: 'Delete the note',
  deleteNamed: 'Delete “{title}”',
  deleteFailed: 'The note could not be deleted.',
  writeFailed: 'The note could not be saved automatically.',
  confirmDelete: {
    title: 'Delete “{title}”?',
    message: 'Its text is lost: it was never saved to a file.',
    confirm: 'Delete',
  },
};
