// Languages and files (issue #72): HTML, CSS and JSON servers, formatters, exclusions, AI
// exclusions, renaming a C# type with its file.
export const languages = {
  servers: {
    title: 'Serveurs de langage',
    schemas: 'Télécharger les schémas JSON',
    schemasDesc:
      'Le serveur JSON valide et complète package.json, tsconfig.json, appsettings.json, launchSettings.json, global.json et des centaines d’autres fichiers avec les schémas du catalogue SchemaStore, téléchargés à la première utilisation puis gardés en cache.',
  },
  formatters: {
    title: 'Mise en forme',
    hint: '« Automatique » prend le Prettier du projet quand il est installé et configuré (.prettierrc), sinon le serveur de langage. Sans l’outil choisi, le serveur de langage met en forme.',
    of: 'Mise en forme : {language}',
    choices: {
      auto: 'Automatique',
      lsp: 'Serveur de langage',
      prettier: 'Prettier du projet',
      'dotnet-format': 'dotnet format',
    },
    dotnetStyle: 'dotnet format : style du code aussi',
    dotnetStyleDesc:
      'Après les espaces, applique les préférences de style du .editorconfig (dotnet format style). Plus lent : le projet est chargé.',
    failed: '{formatter} n’a pas pu mettre en forme {name}',
  },
  groups: {
    csharp: 'C#',
    typescript: 'TypeScript et JavaScript',
    html: 'HTML',
    css: 'CSS, SCSS et Less',
    json: 'JSON',
    markdown: 'Markdown',
    yaml: 'YAML',
  },
  exclusions: {
    title: 'Exclusions',
    user: 'Fichiers et dossiers exclus (tous les espaces de travail)',
    help: 'Un motif par ligne, comme dans un .gitignore : dist/, *.min.js, **/generated/**. Ils disparaissent de l’explorateur, de la recherche, de « Aller au fichier » et du suivi des fichiers.',
    workspace: 'Exclusions de {name}',
    workspaceHelp:
      'Ajoutées aux vôtres pour cet espace de travail, enregistrées dans .baku/settings.json (à partager avec l’équipe par Git).',
    workspaceAi: 'Fichiers interdits à l’IA dans {name}',
    workspaceAiHelp:
      'Ajoutés à ceux de Réglages › IA, enregistrés dans .baku/settings.json (« ai.exclude »).',
    noWorkspace: 'Ouvrez un espace de travail pour régler ses propres exclusions.',
    saveFailed: 'Impossible d’enregistrer .baku/settings.json',
  },
  ai: {
    title: 'Fichiers interdits à l’IA',
    help: 'Un motif par ligne, comme dans un .gitignore. L’IA ne lit jamais ces fichiers : ni ses outils, ni les éléments de contexte, ni les résultats de recherche. Les valeurs secrètes des appsettings*.json (mots de passe, clés, chaînes de connexion) sont toujours masquées.',
  },
  rename: {
    typeTitle: 'Renommer aussi le type ?',
    typeMessage:
      '{file} déclare le type {from}. Le renommer en {to}, avec toutes ses utilisations ?',
    typeConfirm: 'Renommer le type',
    fileTitle: 'Renommer aussi le fichier ?',
    fileMessage: 'Le type {to} est seul dans {file}. Renommer le fichier en {name} ?',
    fileConfirm: 'Renommer le fichier',
    keep: 'Ne pas renommer',
    failed: 'Le type n’a pas pu être renommé',
  },
};
