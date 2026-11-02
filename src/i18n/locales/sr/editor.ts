import type { Messages } from '../../index';

export const editor: Messages['editor'] = {
  tabs: 'Otvoreni fajlovi',
  preview: 'Pregled: zamenjuje ga sledeći otvoreni fajl (dvoklik da ostane otvoren)',
  modified: 'Izmenjen',
  close: 'Zatvori',
  closeOthers: 'Zatvori ostale',
  closeAll: 'Zatvori sve',
  keepOpen: 'Zadrži otvoren',
  copyPath: 'Kopiraj putanju',
  copyRelativePath: 'Kopiraj relativnu putanju',
  copied: 'Putanja je kopirana.',
  opening: 'Otvaranje fajla {name}…',
  openFailed: 'Nije moguće otvoriti {name}',
  largeFile: 'Veliki fajl ({size} MB): otvoren samo za čitanje, bez isticanja sintakse.',
  save: 'Sačuvaj',
  saveFailed: 'Nije moguće sačuvati {name}',
  disk: {
    changed: '{name} je izmenjen na disku.',
    reload: 'Ponovo učitaj',
    keepMine: 'Zadrži moje izmene',
    reloadFailed: 'Nije moguće ponovo učitati {name}',
  },
  closeEditor: 'Zatvori editor',
  closeAllEditors: 'Zatvori sve editore',
  group: 'Editor',
  confirmClose: {
    title: 'Zatvoriti bez čuvanja?',
    single: '{name} ima nesačuvane izmene: biće izgubljene.',
    many: {
      one: '{count} fajl ima nesačuvane izmene: biće izgubljene.',
      few: '{count} fajla imaju nesačuvane izmene: biće izgubljene.',
      other: '{count} fajlova ima nesačuvane izmene: biće izgubljene.',
    },
    confirm: 'Zatvori bez čuvanja',
  },
  status: {
    position: 'Red {line}, kol. {column}',
    selection: {
      one: '({count} izabran)',
      few: '({count} izabrana)',
      other: '({count} izabranih)',
    },
    language: 'Jezik fajla',
    plainText: 'Običan tekst',
    readOnly: 'Samo za čitanje',
  },
};
