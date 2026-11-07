import type { Messages } from '../../index';

/** Stack trace analysis: a pasted trace made clickable, explained by the AI. */
export const stack: Messages['stack'] = {
  group: 'Otklanjanje grešaka',
  command: 'Analiziraj stek poziva…',
  title: 'Analiziraj stek poziva',
  input: 'Stek poziva',
  placeholder:
    'Nalepite ovde izuzetak i njegov stek poziva (log iz produkcije, tiket, e-pošta). Putanje build mašine i frejmovi bez datoteke se pronalaze u radnom prostoru.',
  frames: 'Frejmovi steka',
  paste: 'Nalepi iz ostave',
  resolving: 'Pretraga radnog prostora…',
  found: {
    one: '{count} frejm pronađen u radnom prostoru',
    few: '{count} frejma pronađena u radnom prostoru',
    other: '{count} frejmova pronađeno u radnom prostoru',
  },
  open: 'Otvori {path}',
  analyse: 'Analiziraj stek',
  explain: 'Objasni pomoću AI',
};
