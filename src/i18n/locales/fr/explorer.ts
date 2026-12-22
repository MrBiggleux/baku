import type { Messages } from '../../index';

export const explorer: Messages['explorer'] = {
  projectLoad: {
    unload: 'Décharger le projet',
    reload: 'Recharger le projet',
    unloaded: 'déchargé',
    failed: 'Impossible d’enregistrer les projets déchargés',
  },
  empty: 'Aucun espace de travail dans cet onglet.',
  solution: 'Solution',
  files: 'Fichiers',
  showIgnored: 'Afficher les fichiers ignorés par Git',
  hideIgnored: 'Masquer les fichiers ignorés par Git',
  collapseAll: 'Tout replier',
  sortByName: 'Trier par nom',
  sortedByName:
    'Trié par nom (dossiers, puis projets, puis éléments). Cliquer : ordre du fichier de solution.',
  sortedAsFile: 'Ordre du fichier de solution. Cliquer : trier par nom.',
  refresh: 'Actualiser',
  /** File nesting (issue #61): toolbar button, operations on a parent and its nested files. */
  nesting: {
    on: 'Fichiers imbriqués : activé (Designer.cs sous .resx, appsettings.*.json…). Cliquer : à plat.',
    off: 'Fichiers à plat. Cliquer : imbriquer les fichiers liés.',
    label: 'Imbriquer les fichiers liés',
    desc: 'Dans l’explorateur, les fichiers liés sont rangés sous leur fichier principal, comme dans Visual Studio et Rider : règles intégrées, `DependentUpon` des projets et fichiers `.filenesting.json`.',
    renameTitle: 'Renommer aussi les fichiers imbriqués ?',
    renameMessage: {
      one: '« {name} » a {count} fichier imbriqué qui porte son nom : {files}',
      other: '« {name} » a {count} fichiers imbriqués qui portent son nom : {files}',
    },
    renameConfirm: 'Renommer aussi',
    renameOnly: 'Seulement ce fichier',
    deleteOption: {
      one: 'Supprimer aussi le fichier imbriqué ({files})',
      other: 'Supprimer aussi les {count} fichiers imbriqués ({files})',
    },
    moveTitle: 'Déplacer aussi les fichiers imbriqués ?',
    moveMessage: {
      one: '« {name} » a {count} fichier imbriqué : {files}',
      other: '« {name} » a {count} fichiers imbriqués : {files}',
    },
    moveConfirm: 'Déplacer aussi',
    moveOnly: 'Seulement ce fichier',
  },
  watchFailed: 'Suivi des fichiers indisponible : actualisez l’explorateur à la main.',
  /** Folders attached to the workspace (issue #38), saved by Baku, never in the solution. */
  attached: {
    attach: 'Attacher un dossier…',
    detach: 'Détacher le dossier',
    rename: 'Renommer l’étiquette',
    tip: 'Dossier attaché (enregistré par Baku, pas dans la solution)\n{path}',
    already: 'Ce dossier fait déjà partie de l’espace de travail : {path}',
    failed: 'Impossible d’enregistrer les dossiers attachés',
    detachTitle: 'Détacher le dossier ?',
    detachMessage:
      '« {name} » ne sera plus affiché dans cet espace de travail. Rien n’est supprimé sur le disque ({path}).',
  },
  /** Context menu of the rows and file operations (issue #31). */
  menu: {
    open: 'Ouvrir',
    newFile: 'Nouveau fichier…',
    newFolder: 'Nouveau dossier',
    addExisting: 'Ajouter un élément existant',
    existingFiles: 'Fichiers…',
    existingFolder: 'Dossier…',
    cut: 'Couper',
    copy: 'Copier',
    paste: 'Coller',
    rename: 'Renommer',
    delete: 'Supprimer',
    openInTerminal: 'Ouvrir dans le terminal',
    findInFolder: 'Rechercher dans le dossier…',
    revealWindows: 'Afficher dans l’Explorateur de fichiers',
    revealMac: 'Afficher dans le Finder',
    revealLinux: 'Afficher dans le gestionnaire de fichiers',
    copyPath: 'Copier le chemin',
    copyRelativePath: 'Copier le chemin relatif',
    copyName: 'Copier le nom',
    properties: 'Propriétés',
    /** The solution's folder as a workspace of its own (front-end work, no MSBuild). */
    openAsFolder: 'Ouvrir le dossier seul (sans la solution)',
    /** A .sln / .slnx / project file of a folder, opened as a workspace. */
    openAsWorkspace: 'Ouvrir comme espace de travail',
    editAsText: 'Éditer {name} en texte',
    /** Empty area of the explorer (issue #66). */
    openFilesView: 'Ouvrir dans la vue Fichiers',
    sortAsFile: 'Ordre du fichier de solution',
  },
  /** Name of a new folder, renamed at once in the tree. */
  newFolderName: 'NouveauDossier',
  renameLabel: 'Nouveau nom de {name}',
  /** Why a typed name is refused (lib/fileOps.ts `validateName`). */
  nameErrors: {
    empty: 'Saisissez un nom.',
    chars: 'Caractères interdits : / \\ : * ? " < > |',
    trailing: 'Un nom ne se termine ni par un point ni par une espace.',
    reserved: 'Nom réservé par Windows.',
    exists: '« {name} » existe déjà dans ce dossier.',
  },
  /** "New file" dialog. */
  newFile: {
    title: 'Nouveau fichier',
    name: 'Nom',
    template: 'Modèle',
    location: 'Dans {folder}',
    root: 'la racine de l’espace de travail',
    namespace: 'Espace de noms : {namespace}',
    angularFolder: 'Crée le dossier {folder} avec les fichiers .ts, .html et .{style}.',
    reactFolder: 'Crée le dossier {folder} avec le composant .tsx, son module CSS et son test.',
    style: 'Feuille de style',
    sketchFolder: 'Crée le dossier {folder} avec {folder}.ino et sketch.yaml.',
    create: 'Créer',
    templates: {
      class: 'Classe C#',
      interface: 'Interface C#',
      record: 'Record C#',
      enum: 'Énumération C#',
      struct: 'Structure C#',
      razor: 'Vue Razor',
      typescript: 'Fichier TypeScript',
      angular: 'Composant Angular',
      react: 'Composant React',
      reactHook: 'Hook React',
      reactContext: 'Contexte React',
      angularjs: 'Composant AngularJS',
      json: 'Fichier JSON',
      markdown: 'Document Markdown',
      sketch: 'Sketch Arduino',
      empty: 'Fichier vide',
    },
  },
  confirmDelete: {
    title: 'Mettre à la corbeille ?',
    file: '« {name} » sera mis à la corbeille du système.',
    folder: 'Le dossier « {name} » et tout son contenu seront mis à la corbeille du système.',
    confirm: 'Mettre à la corbeille',
  },
  confirmPermanent: {
    title: 'Supprimer définitivement ?',
    message:
      'La corbeille du système n’est pas disponible pour « {name} ». Le supprimer définitivement ? Il ne pourra pas être récupéré.',
    confirm: 'Supprimer définitivement',
  },
  confirmMove: {
    title: 'Déplacer le dossier ?',
    message: 'Déplacer « {name} » et tout son contenu dans {folder} ?',
    confirm: 'Déplacer',
  },
  pathCopied: 'Chemin copié',
  nameCopied: 'Nom copié',
  addedOne: '« {name} » ajouté',
  addedMany: {
    one: '{count} élément ajouté',
    other: '{count} éléments ajoutés',
  },
  failed: {
    create: 'Impossible de créer « {name} »',
    rename: 'Impossible de renommer « {name} »',
    delete: 'Impossible de supprimer « {name} »',
    paste: 'Impossible de coller',
    move: 'Impossible de déplacer « {name} »',
    reveal: 'Impossible d’afficher « {name} »',
    addExisting: 'Impossible d’ajouter les fichiers',
    includeInProject: 'Fichiers copiés, mais pas inscrits dans {name}',
  },
  /** Dependencies node of a project (MSBuild evaluation by the .NET workspace host). */
  dependencies: {
    dependencies: 'Dépendances',
    frameworks: 'Frameworks',
    packages: 'Paquets',
    projects: 'Projets',
    assemblies: 'Assemblys',
    unavailable: 'Évaluation MSBuild indisponible',
  },
  /** .NET item of the status bar. */
  dotnet: {
    msbuild: 'MSBuild {version}',
    sdk: 'SDK .NET {version}',
    missing: 'SDK .NET introuvable',
    evaluating: 'Évaluation MSBuild…',
    msbuildTip: 'MSBuild {version} du SDK .NET {sdk}\n{path}',
    sdkTip:
      'SDK .NET installés : {sdks}\nMSBuild évalue les projets à la première ouverture d’une solution.',
    missingTip:
      'Installez le SDK .NET 8 ou plus récent (dot.net). L’explorateur reste disponible, sans l’évaluation MSBuild (frameworks, paquets, références).',
  },
};
