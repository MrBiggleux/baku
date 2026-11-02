import type { Messages } from '../../index';

export const terminal: Messages['terminal'] = {
  tabs: 'Terminali',
  new: 'Novi terminal',
  newWith: 'Novi terminal: {shell}',
  newIn: 'Novi terminal sa…',
  chooseShell: 'Izaberite shell',
  defaultShell: 'Podrazumevani shell',
  auto: 'Automatski',
  autoShell: 'Automatski ({shell})',
  close: 'Zatvori terminal',
  clear: 'Obriši',
  copy: 'Kopiraj',
  paste: 'Nalepi',
  selectAll: 'Izaberi sve',
  empty: 'Nema terminala u ovoj kartici.',
  emptyHint: 'Otvara se u fascikli radnog prostora.',
  exited: 'Proces je završen (kod {code})',
  exitedNoCode: 'Proces je završen',
  ended: 'završen',
  failed: 'Terminal nije mogao da se pokrene',
  settingDesc:
    'Shell novih terminala. Automatski: PowerShell 7 ako je instaliran, inače Windows PowerShell (Windows); shell za prijavu ($SHELL) na macOS-u i Linuxu.',
};
