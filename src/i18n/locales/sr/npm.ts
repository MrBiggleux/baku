import type { Messages } from '../../index';

/** npm packages (npm, pnpm, Yarn, Bun) in the window of the NuGet package manager. */
export const npm: Messages['npm'] = {
  group: 'npm',
  command: 'npm: upravljanje paketima…',
  menu: 'Upravljaj npm paketima…',
  title: 'npm paketi: {name}',
  allProjects: 'Svi package.json fajlovi',
  search: 'Pretraga npm registra',
  install: 'Instaliraj zavisnosti',
  installKind: 'Dodaj kao',
  engine: 'Verzija Node.js-a koju ovaj paket traži (polje engines)',
  unreadable: 'Ovaj package.json nije mogao da se pročita (neispravan JSON?).',
  dependencies: 'Zavisnosti ({count})',
  kinds: {
    dependencies: 'zavisnost',
    devDependencies: 'razvoj',
    peerDependencies: 'uparena',
    optionalDependencies: 'opciona',
  },
  channel: {
    add: 'npm: {packages} ({project})',
    remove: 'npm: uklanjanje {packages} ({project})',
    install: 'npm: instaliranje zavisnosti ({project})',
  },
};
