/** Editor: tabs of the open files, saving, status bar (issue #17). */
export const editor = {
  tabs: 'Fichiers ouverts',
  preview: 'Aperçu : remplacé par le prochain fichier ouvert (double-clic pour le garder)',
  modified: 'Modifié',
  close: 'Fermer',
  closeOthers: 'Fermer les autres',
  closeAll: 'Tout fermer',
  keepOpen: 'Garder ouvert',
  copyPath: 'Copier le chemin',
  copyRelativePath: 'Copier le chemin relatif',
  copied: 'Chemin copié.',
  opening: 'Ouverture de {name}…',
  openFailed: 'Impossible d’ouvrir {name}',
  largeFile:
    'Fichier volumineux ({size} Mo) : ouvert en lecture seule, sans coloration syntaxique.',
  save: 'Enregistrer',
  saveFailed: 'Impossible d’enregistrer {name}',
  disk: {
    changed: '{name} a été modifié sur le disque.',
    reload: 'Recharger',
    keepMine: 'Garder mes modifications',
    reloadFailed: 'Impossible de recharger {name}',
  },
  closeEditor: 'Fermer l’éditeur',
  closeAllEditors: 'Fermer tous les éditeurs',
  group: 'Éditeur',
  confirmClose: {
    title: 'Fermer sans enregistrer ?',
    single: '{name} a des modifications non enregistrées : elles seront perdues.',
    many: {
      one: '{count} fichier a des modifications non enregistrées : elles seront perdues.',
      other: '{count} fichiers ont des modifications non enregistrées : elles seront perdues.',
    },
    confirm: 'Fermer sans enregistrer',
  },
  status: {
    position: 'Lig. {line}, col. {column}',
    selection: {
      one: '({count} sélectionné)',
      other: '({count} sélectionnés)',
    },
    language: 'Langage du fichier',
    plainText: 'Texte brut',
    readOnly: 'Lecture seule',
  },
};
