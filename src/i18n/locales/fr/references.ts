/** References added and removed from the explorer (issue #65): menus, windows, notifications. */
export const references = {
  commands: {
    project: 'Projet : ajouter une référence de projet…',
    assembly: 'Projet : ajouter une référence d’assembly…',
  },
  menu: {
    add: 'Ajouter une référence',
    nuget: 'Ajouter un paquet NuGet…',
    project: 'Ajouter une référence de projet…',
    assembly: 'Ajouter une référence d’assembly ou de fichier…',
    remove: 'Retirer la référence',
    imported:
      'Définie dans un fichier importé (Directory.Build.props…) : retirez-la depuis ce fichier.',
  },
  project: {
    title: 'Ajouter une référence de projet',
    intro: 'Projets de la solution que {name} peut référencer ({frameworks}).',
    filter: 'Filtrer les projets',
    none: 'Aucun autre projet dans la solution.',
    noMatch: 'Aucun projet ne correspond au filtre.',
    referenced: 'Déjà référencé',
    cycle: 'Dépendance circulaire : {chain}',
    framework: 'Aucun de ses frameworks ne convient à {framework}',
    pending: 'Évaluation MSBuild en cours : les frameworks cibles seront vérifiés à la génération.',
    add: { one: 'Ajouter {count} référence', other: 'Ajouter {count} références' },
  },
  assembly: {
    title: 'Ajouter une référence d’assembly',
    intro: 'Fichiers référencés par {name}, avec un chemin relatif au projet (HintPath).',
    path: 'Fichier (.dll, .exe, .winmd)',
    placeholder: 'lib/Fournisseur.Tarifs.dll',
    browse: 'Parcourir…',
    addToList: 'Ajouter à la liste',
    list: 'À référencer',
    empty: 'Choisissez un assembly du dépôt (suggestions) ou parcourez le disque.',
    removeFromList: 'Retirer {name} de la liste',
    invalid: 'Seuls les fichiers .dll, .exe et .winmd peuvent être référencés.',
    com: 'Les références COM des projets classiques s’affichent et se retirent ici ; pour en ajouter une, passez par Visual Studio.',
    add: { one: 'Ajouter {count} référence', other: 'Ajouter {count} références' },
  },
  confirmRemove: {
    title: 'Retirer la référence à {name} ?',
    message: '{project} ne référencera plus {name}. Aucun fichier n’est supprimé.',
    confirm: 'Retirer',
  },
  added: {
    one: '{count} référence ajoutée à {project}',
    other: '{count} références ajoutées à {project}',
  },
  removed: 'Référence à {name} retirée de {project}',
  failed: {
    add: 'Impossible d’ajouter la référence à {project}',
    remove: 'Impossible de retirer la référence de {project}',
  },
};
