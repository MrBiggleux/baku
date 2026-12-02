import type { Messages } from '../../index';

export const shell: Messages['shell'] = {
  title: {
    openFolder: 'Otvori fasciklu',
    openSolution: 'Otvori rešenje ili projekat',
    settings: 'Podešavanja',
    help: 'Pomoć',
    closeWorkspace: 'Zatvori radni prostor',
  },
  tabs: {
    label: 'Otvoreni radni prostori',
    start: 'Početna',
    newTab: 'Nova kartica',
    close: 'Zatvori karticu',
    closeOthers: 'Zatvori ostale kartice',
    next: 'Sledeća kartica',
    previous: 'Prethodna kartica',
  },
  start: {
    open: 'Otvori',
    openFolder: 'Otvori fasciklu…',
    openSolution: 'Otvori rešenje ili projekat…',
    openHint: 'Fascikla, .sln, .slnx ili .csproj',
    recent: 'Nedavno',
    jumpList: 'Nedavni radni prostori',
    noRecent: 'Nema nedavnih radnih prostora.',
    forget: 'Ukloni sa liste',
    opening: 'Otvaranje: {name}…',
    demo: 'Demo režim: simulirani radni prostori.',
    keymapTitle: 'Vaše navike na tastaturi',
    keymapDesc:
      'Izaberite prečice okruženja koje poznajete; možete ih menjati jednu po jednu u Podešavanjima.',
    keymapLater: 'Kasnije',
    keymapSettings: 'Prikaži sve prečice',
  },
  home: {
    commandPalette: 'Sve komande',
    quickOpen: 'Idi na fajl',
    findInFiles: 'Pretraga u fajlovima',
    newTab: 'Nova kartica',
  },
  kinds: {
    folder: 'Fascikla',
    sln: 'Rešenje',
    slnx: 'Rešenje (slnx)',
    project: 'Projekat',
  },
  groups: { workspace: 'Radni prostor', view: 'Prikaz', go: 'Idi' },
  navigation: { back: 'Vrati se na prethodnu poziciju', forward: 'Idi na sledeću poziciju' },
  showPanel: 'Prikaži panel: {panel}',
  status: {
    noWorkspace: 'Nema radnog prostora',
    projects: { one: '{count} projekat', few: '{count} projekta', other: '{count} projekata' },
    ready: 'Spremno',
  },
};
