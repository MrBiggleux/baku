import type { Messages } from '../../index';

/** Live component preview (React, Angular, AngularJS). */
export const preview: Messages['preview'] = {
  title: 'Pregled',
  group: 'Pregled',
  command: 'Pregled: prikaži pregled komponente',
  noWorkspace: 'Otvorite projekat da biste pregledali njegove komponente.',
  empty: 'Nema komponente za pregled',
  emptyHint:
    'Otvorite React (.tsx, .jsx), samostalnu Angular (.component.ts) ili AngularJS (.component.js) komponentu: ovde je iscrtava lanac alata projekta, kao u aplikaciji.',
  frameworks: { react: 'React', angular: 'Angular', angularjs: 'AngularJS', null: '' },
  component: 'Komponenta',
  start: 'Prikaži',
  stop: 'Zaustavi',
  reload: 'Ponovo učitaj pregled',
  openBrowser: 'Otvori u pregledaču',
  device: 'Širina',
  devices: {
    fill: 'Slobodna',
    phone: 'Telefon (375 px)',
    tablet: 'Tablet (768 px)',
    desktop: 'Desktop (1280 px)',
  },
  background: 'Pozadina',
  backgrounds: { light: 'Svetla', dark: 'Tamna', checker: 'Šahovnica' },
  starting: 'Pokretanje Vite-a…',
  idle: '„Prikaži” iscrtava {name} Vite-om projekta. Sačuvane izmene se odmah primenjuju.',
  frame: 'Pregled {name}',
  props: 'Svojstva (JSON)',
  live: 'Uživo',
  liveTip: 'Primenjuj svojstva tokom kucanja',
  apply: 'Primeni',
  actionHint: 'Vrednost "action" postaje funkcija čiji su pozivi navedeni desno.',
  actions: 'Akcije',
  noAction: 'Još nema poziva.',
  clear: 'Obriši',
};
