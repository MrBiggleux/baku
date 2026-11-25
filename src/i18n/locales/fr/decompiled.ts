// Documents of compiled assemblies (issue #78, ADR 0015): decompiled C#, metadata, sources
// embedded in a PDB or downloaded by SourceLink.
export const decompiled = {
  badge: {
    decompiled: 'décompilé',
    metadata: 'métadonnées',
    embedded: 'source',
    'source-link': 'source',
  },
  badgeTip: 'Document d’un assembly, en lecture seule',
  banner: {
    decompiled: 'Décompilé de {assembly} avec {decompiler}, en lecture seule.',
    metadata: 'Métadonnées de {assembly} : signatures seules, en lecture seule.',
    embedded: 'Source d’origine de {assembly}, incluse dans son PDB, en lecture seule.',
    'source-link':
      'Source d’origine de {assembly}, téléchargée de {host} (SourceLink), en lecture seule.',
  },
  debuggable:
    'Symboles de débogage générés par Baku : les points d’arrêt posés ici arrêtent le débogueur.',
  unknownAssembly: 'un assembly',
  decompiler: 'le décompilateur de Roslyn',
  original: 'Source d’origine',
  originalTip:
    'Ouvrir la source d’origine, téléchargée du dépôt que nomme le PDB de l’assembly (SourceLink)',
  looking: 'Lecture du PDB…',
  downloading: 'Téléchargement de {name}…',
  failed: 'Source d’origine indisponible',
  notice: {
    title: 'Code décompilé',
    message:
      'La définition se trouve dans un assembly compilé : Baku affiche le C# que le serveur de langage en décompile (ICSharpCode.Decompiler). La licence d’un assembly tiers peut interdire sa décompilation : vous êtes responsable d’en avoir le droit. Ce message ne s’affiche qu’une fois ; Réglages › Langages et fichiers désactive les sources décompilées.',
    confirm: 'Afficher le code décompilé',
  },
  ask: {
    title: 'Télécharger la source d’origine ?',
    message:
      'Baku va télécharger {name} depuis {host}, le dépôt que nomme le PDB de {assembly} :\n{url}\nRien d’autre n’est envoyé ; le fichier est gardé en cache.',
    confirm: 'Télécharger',
    always: 'Toujours télécharger depuis les hébergeurs de sources connus, sans demander',
  },
  settings: {
    decompiled: 'Sources décompilées',
    decompiledDesc:
      'Aller à la définition d’un type d’un assembly (framework, paquet NuGet) ouvre le C# que Roslyn en décompile, en lecture seule. Désactivé : les signatures seules (métadonnées).',
    sourceLink: 'Télécharger les sources d’origine sans demander (SourceLink)',
    sourceLinkDesc:
      'Le bouton « Source d’origine » d’un document décompilé télécharge le fichier du dépôt que nomme le PDB (GitHub, GitLab, Bitbucket, Azure DevOps, Codeberg seulement). Désactivé, Baku demande à chaque fois.',
  },
};
