import type { ShortcutId } from '../../../lib/shortcuts';

/** Built-in help (F1): the dialog itself; the topics are in src/help/. */
export const help = {
  title: 'Aide',
  /** Command and title bar button. */
  open: 'Ouvrir l’aide',
  releaseNotes: 'Notes de version',
  shortcuts: 'Raccourcis clavier',
  group: 'Aide',
  search: 'Rechercher dans l’aide…',
  noResults: 'Aucun sujet ne correspond.',
  contents: 'Sommaire de l’aide',
  groups: {
    use: 'Utiliser Baku',
    configure: 'Configurer',
    reference: 'Repères',
  },
  previous: 'Sujet précédent',
  next: 'Sujet suivant',
  copy: 'Copier',
  copied: 'Copié',
  shortcutsHead: { action: 'Action', keys: 'Raccourci' },
  /** Names of the shortcuts of lib/shortcuts.ts, in the table of the help. */
  shortcutNames: {
    commandPalette: 'Palette de commandes',
    quickOpen: 'Aller au fichier',
    settings: 'Réglages',
    help: 'Aide',
    toggleSidebar: 'Afficher ou fermer l’Explorateur',
    togglePanel: 'Afficher ou fermer la Sortie',
    newTerminal: 'Nouveau terminal',
    findInFiles: 'Rechercher dans les fichiers',
    save: 'Enregistrer',
    closeTab: 'Fermer le fichier',
    newWorkspaceTab: 'Nouvel onglet d’espace de travail',
    closeWorkspaceTab: 'Fermer l’onglet d’espace de travail',
    nextWorkspaceTab: 'Onglet suivant',
    previousWorkspaceTab: 'Onglet précédent',
    terminalCopy: 'Terminal : copier la sélection',
    terminalPaste: 'Terminal : coller',
    triggerSuggest: 'Suggestions de complétion',
    parameterHints: 'Paramètres de la méthode',
    goToDefinition: 'Aller à la définition',
    peekDefinition: 'Aperçu de la définition',
    goToImplementation: 'Aller à l’implémentation',
    findReferences: 'Références',
    nextProblem: 'Problème suivant',
  } satisfies Record<ShortcutId, string>,
  releases: {
    installed: 'Installée',
    isNew: 'Nouveau',
    /** Under a version not translated yet (shown in English); empty in English. */
    untranslated: 'Cette version n’est pas encore traduite : ses notes sont en anglais.',
    empty:
      'Aucune version publiée pour l’instant : les notes de la première version s’afficheront ici.',
    /** Headings of the changelog sections (release-please-config.json), by kind. */
    sections: {
      features: 'Nouveautés',
      fixes: 'Corrections',
      performance: 'Performances',
      refactoring: 'Restructuration',
      docs: 'Documentation',
      build: 'Compilation et dépendances',
      ci: 'Intégration continue',
      tests: 'Tests',
      style: 'Style',
      chore: 'Maintenance',
    },
  },
  /** What's new, shown after an update. */
  whatsNew: {
    title: 'Nouveautés de Baku {version}',
    hint: 'Ces notes restent dans l’aide ({key:help}), sujet « Notes de version ».',
    close: 'Fermer',
    closeForever: 'Fermer et ne plus montrer',
    closeTitle: 'Les nouveautés de la prochaine mise à jour s’afficheront aussi.',
    closeForeverTitle: 'Ne plus afficher les nouveautés après les mises à jour.',
  },
};
