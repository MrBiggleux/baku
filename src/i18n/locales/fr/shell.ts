import type { Messages } from '../../index';

export const shell: Messages['shell'] = {
  title: {
    openFolder: 'Ouvrir un dossier',
    openSolution: 'Ouvrir une solution ou un projet',
    settings: 'Réglages',
    help: 'Aide',
    closeWorkspace: 'Fermer l’espace de travail',
  },
  tabs: {
    label: 'Espaces de travail ouverts',
    start: 'Accueil',
    newTab: 'Nouvel onglet',
    close: 'Fermer l’onglet',
    closeOthers: 'Fermer les autres onglets',
    next: 'Onglet suivant',
    previous: 'Onglet précédent',
    rename: 'Renommer l’espace de travail…',
    renameLabel: 'Nom de l’espace de travail dans Baku',
    resetName: 'Rétablir le nom « {name} »',
    aliasTip: '{path}\nNommé dans Baku (nom d’origine : {name})',
  },
  start: {
    open: 'Ouvrir',
    openFolder: 'Ouvrir un dossier…',
    openSolution: 'Ouvrir une solution ou un projet…',
    openHint: 'Dossier, .sln, .slnx ou .csproj',
    recent: 'Récents',
    /** Category of the recent workspaces in the Windows Jump List. */
    jumpList: 'Espaces de travail récents',
    noRecent: 'Aucun espace de travail récent.',
    forget: 'Retirer de la liste',
    opening: 'Ouverture de {name}…',
    demo: 'Mode démonstration : espaces de travail simulés.',
    keymapTitle: 'Vos habitudes au clavier',
    keymapDesc:
      'Choisissez les raccourcis de l’IDE que vous connaissez ; vous pourrez les changer un par un dans les Réglages.',
    keymapLater: 'Plus tard',
    keymapSettings: 'Voir tous les raccourcis',
  },
  home: {
    commandPalette: 'Toutes les commandes',
    quickOpen: 'Aller au fichier',
    findInFiles: 'Rechercher dans les fichiers',
    newTab: 'Nouvel onglet',
  },
  kinds: {
    folder: 'Dossier',
    sln: 'Solution',
    slnx: 'Solution (slnx)',
    project: 'Projet',
  },
  groups: { workspace: 'Espace de travail', view: 'Affichage', go: 'Atteindre' },
  navigation: { back: 'Revenir à la position précédente', forward: 'Aller à la position suivante' },
  showPanel: 'Afficher le panneau : {panel}',
  status: {
    noWorkspace: 'Aucun espace de travail',
    projects: { one: '{count} projet', other: '{count} projets' },
    ready: 'Prêt',
  },
};
