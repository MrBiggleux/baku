import type { Messages } from '../../index';

/** Beleške: neimenovani tekstovi koje Baku čuva, beležnica kao u Notepad++-u (store/notes.ts). */
export const notes: Messages['notes'] = {
  title: 'Beleška {number}',
  untitled: 'Beleška',
  group: 'Beleške',
  commands: {
    new: 'Beleške: nova beleška',
    open: 'Beleške: otvori „{title}“',
    format: 'Beleške: formatiraj {format}',
    minify: 'Beleške: minifikuj {format}',
    saveAs: 'Beleške: sačuvaj kao…',
    delete: 'Beleške: obriši belešku',
  },
  new: 'Nova beleška',
  empty:
    'Beleška čuva tekst bez fajla: čuva se automatski i vraća se pri sledećem pokretanju. Nalepite u nju JSON ili XML: prepoznaje se i formatira.',
  emptyNote: '(prazno)',
  showAll: {
    one: 'Prikaži belešku',
    few: 'Prikaži {count} beleške',
    other: 'Prikaži {count} beležaka',
  },
  toolbar: 'Beleška',
  tabTip: '{title}: automatski sačuvana u Baku-u',
  detected: '{name} (prepoznato)',
  changeLanguage: 'Promeni jezik beleške',
  language: 'Jezik…',
  format: 'Formatiraj {format}',
  minify: 'Minifikuj {format}',
  formatFailed: 'Neispravan {format}: red {line}, kolona {column}.',
  saveAs: 'Sačuvaj kao…',
  saveFailed: 'Beleška nije mogla da se sačuva u fajl.',
  saved: 'Beleška sačuvana u {path}.',
  savedCopy: 'Kopija sačuvana u {path}; beleška ostaje u Baku-u.',
  delete: 'Obriši belešku',
  deleteNamed: 'Obriši „{title}“',
  deleteFailed: 'Beleška nije mogla da se obriše.',
  writeFailed: 'Beleška nije mogla automatski da se sačuva.',
  confirmDelete: {
    title: 'Obrisati „{title}“?',
    message: 'Njen tekst se gubi: nikada nije sačuvana u fajl.',
    confirm: 'Obriši',
  },
};
