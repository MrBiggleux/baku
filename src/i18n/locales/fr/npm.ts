/** npm packages (npm, pnpm, Yarn, Bun) in the window of the NuGet package manager. */
export const npm = {
  group: 'npm',
  command: 'npm : gérer les paquets…',
  menu: 'Gérer les paquets npm…',
  title: 'Paquets npm : {name}',
  allProjects: 'Tous les package.json',
  search: 'Rechercher dans le registre npm',
  install: 'Installer les dépendances',
  installKind: 'Ajouter en',
  engine: 'Version de Node.js demandée par ce paquet (champ engines)',
  unreadable: 'Ce package.json n’a pas pu être lu (JSON invalide ?).',
  dependencies: 'Dépendances ({count})',
  kinds: {
    dependencies: 'dépendance',
    devDependencies: 'développement',
    peerDependencies: 'pair',
    optionalDependencies: 'optionnelle',
  },
  channel: {
    add: 'npm : {packages} ({project})',
    remove: 'npm : retrait de {packages} ({project})',
    install: 'npm : installation des dépendances ({project})',
  },
};
