import type { Messages } from '../../index';

export const shell: Messages['shell'] = {
  title: {
    openFolder: 'Otvori fasciklu',
    openSolution: 'Otvori rešenje ili projekat',
    settings: 'Podešavanja',
    help: 'Pomoć',
    closeWorkspace: 'Zatvori radni prostor',
  },
  start: {
    open: 'Otvori',
    openFolder: 'Otvori fasciklu…',
    openSolution: 'Otvori rešenje ili projekat…',
    openHint: 'Fascikla, .sln, .slnx ili .csproj',
    recent: 'Nedavno',
    noRecent: 'Nema nedavnih radnih prostora.',
    forget: 'Ukloni sa liste',
    opening: 'Otvaranje: {name}…',
    demo: 'Demo režim: simulirani radni prostori.',
  },
  kinds: {
    folder: 'Fascikla',
    sln: 'Rešenje',
    slnx: 'Rešenje (slnx)',
    project: 'Projekat',
  },
  groups: { workspace: 'Radni prostor', view: 'Prikaz' },
  showPanel: 'Prikaži panel: {panel}',
  status: {
    noWorkspace: 'Nema radnog prostora',
    projects: { one: '{count} projekat', few: '{count} projekta', other: '{count} projekata' },
    configuration: 'Konfiguracija builda',
    ready: 'Spremno',
  },
};
