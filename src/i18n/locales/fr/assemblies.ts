import type { Messages } from '../../index';

export const assemblies: Messages['assemblies'] = {
  group: 'Décompilation',
  command: 'Décompilation : ouvrir l’explorateur d’assemblys',
  openCommand: 'Décompilation : ouvrir un assembly…',
  open: 'Ouvrir un assembly…',
  outputs: 'Ajouter les sorties de génération de l’espace de travail',
  noOutputs: 'Aucune sortie de génération trouvée : générez la solution, puis réessayez.',
  filter: 'Filtrer les types',
  language: 'Langage du code décompilé',
  languages: { csharp: 'C#', il: 'IL' },
  empty: 'Aucun assembly',
  emptyHint:
    'Ouvrez un .dll ou un .exe .NET (y compris .NET Framework), ou ajoutez les sorties de génération de la solution : ses types et leurs membres se décompilent en C# ou en IL, en lecture seule.',
  loading: 'Lecture…',
  noMatch: 'Aucun type ni membre ne correspond au filtre.',
  searching: 'Recherche des membres…',
  globalNamespace: '(espace de noms global)',
  tree: 'Assemblys, types et membres',
  menu: {
    saveProject: 'Enregistrer comme projet…',
    symbols: 'Générer les symboles de débogage',
    removeSymbols: 'Supprimer les symboles de débogage',
    decompile: 'Décompiler en C#',
    il: 'Afficher l’IL',
    reload: 'Relire l’assembly',
    remove: 'Retirer de la liste',
    copyName: 'Copier le nom complet',
    copyPath: 'Copier le chemin',
    references: 'Références : {list}',
  },
  explorerMenu: 'Ouvrir dans l’explorateur d’assemblys',
  copied: 'Copié',
  notice:
    'Baku décompile cet assembly avec ICSharpCode.Decompiler, sur votre machine. La licence d’un assembly tiers peut interdire sa décompilation : vous êtes responsable d’en avoir le droit. Ce message ne s’affiche qu’une fois.',
  saving: 'Décompilation de {name} en projet…',
  saved: '{name} décompilé en projet',
  openProject: 'Ouvrir le projet',
  saveFailed: 'Impossible d’enregistrer {name} comme projet',
  loadFailed: 'Impossible de lire l’assembly',
  decompileFailed: 'La décompilation a échoué',
  symbols: {
    badge: 'Symboles de débogage générés : le débogueur s’arrête dans son code décompilé',
    generating: 'Génération des symboles de débogage de {name}…',
    generated: 'Symboles de débogage de {name} générés ({count} fichiers)',
    generatedDetail:
      'Les sessions de débogage démarrées maintenant s’arrêtent aux points d’arrêt posés dans son code décompilé. PDB : {pdb}',
    removed: 'Symboles de débogage de {name} supprimés',
    failed: 'Impossible de générer les symboles de débogage de {name}',
    removeFailed: 'Impossible de supprimer les symboles de débogage de {name}',
    errors: {
      noDebugDirectory:
        '{detail} ne nomme aucun PDB (pas d’entrée CodeView) : le débogueur n’y chercherait pas de symboles.',
      symbolsExist:
        'Un PDB de la génération est déjà là ({detail}) : Baku ne le remplace pas. Il donne déjà les symboles ; sa source d’origine s’ouvre par SourceLink quand le PDB la nomme.',
      notWritable:
        'Le dossier de l’assembly est en lecture seule ({detail}) : le PDB doit être écrit à côté de lui, seul endroit où le débogueur le cherche.',
    },
    hint: 'Pour s’arrêter dans ce code, générez les symboles de débogage de son assembly : explorateur d’assemblys › clic droit sur l’assembly › Générer les symboles de débogage.',
  },
  errors: {
    folderNotEmpty:
      'Le dossier choisi n’est pas vide ({detail}) : choisissez un dossier vide ou nouveau.',
    notAnAssembly: 'Ce fichier n’est pas un assembly .NET ({detail}).',
    typeNotFound: 'Le type {detail} n’existe plus dans l’assembly : relisez-le.',
    memberNotFound: 'Ce membre n’existe plus dans l’assembly : relisez-le.',
    decompileFailed: 'ICSharpCode.Decompiler n’a pas pu décompiler {detail}.',
    other: 'Erreur du décompilateur ({detail}).',
  },
  kinds: {
    class: 'classe',
    'static-class': 'classe statique',
    record: 'record',
    struct: 'structure',
    'record-struct': 'record struct',
    interface: 'interface',
    enum: 'énumération',
    delegate: 'délégué',
  },
};
