import type { Messages } from '../../index';

export const t4: Messages['t4'] = {
  group: 'T4',
  transform: 'T4 : transformer ce modèle',
  transformAll: 'T4 : transformer tous les modèles',
  runTool: 'Exécuter l’outil personnalisé (T4)',
  channel: 'T4 : {file}',
  transformed: { one: '{count} modèle transformé', other: '{count} modèles transformés' },
  failed: 'La transformation de {file} a échoué',
  none: 'Aucun modèle T4 dans cet espace de travail',
  toolMissing:
    'dotnet-t4 est introuvable : installez-le depuis Réglages › Prérequis (dotnet tool install --global dotnet-t4).',
  installTool: 'Ouvrir les prérequis',
  keptOutput: 'Le modèle T4 a échoué : {file} est compilé tel qu’il a été généré la dernière fois.',
  buildStopped: 'Génération arrêtée : un modèle T4 a échoué',
  directives: {
    template:
      'Options du modèle : langage du code, accès à l’hôte (Host), débogage, classe de base.',
    parameter: 'Paramètre passé au modèle par l’appelant (Session ou -p name=value).',
    output: 'Extension et encodage du fichier généré.',
    assembly: 'Assembly référencée par le code du modèle (nom, chemin ou $(TargetPath)).',
    import: 'Espace de noms importé dans le code du modèle (comme using).',
    include: 'Fichier inclus à cet endroit (.ttinclude) : texte et blocs.',
  },
  attributes: {
    language: 'Langage des blocs de code : C# (par défaut) ou VB.',
    hostspecific: 'true : la propriété Host est accessible (Host.ResolvePath…).',
    debug: 'true : garde les fichiers intermédiaires pour le débogage.',
    inherits: 'Classe de base de la classe générée.',
    extension: 'Extension du fichier généré (.cs par défaut).',
    encoding: 'Encodage du fichier généré.',
    name: 'Nom de l’assembly ou du paramètre.',
    namespace: 'Espace de noms à importer.',
    file: 'Chemin du fichier à inclure, relatif au modèle.',
    once: 'true : le fichier n’est inclus qu’une fois.',
    type: 'Type .NET du paramètre.',
    visibility: 'Visibilité de la classe générée (modèles d’exécution).',
    linePragmas: 'false : sans directives #line dans le code généré.',
    culture: 'Culture des conversions en texte.',
    compilerOptions: 'Options passées au compilateur.',
  },
  snippets: {
    header: 'En-tête d’un modèle C#',
    block: 'Bloc de contrôle',
    expression: 'Bloc d’expression',
    feature: 'Bloc de fonctionnalité de classe',
    foreach: 'Boucle foreach autour de texte',
  },
  problems: {
    unclosed: 'Bloc non fermé : #> manquant.',
    nested: 'Un bloc ne peut pas en contenir un autre : #> manquant avant <#.',
    unknownDirective: 'Directive inconnue : {subject}.',
    unknownAttribute: 'Attribut inconnu : {subject}.',
    afterFeature:
      'Un bloc de contrôle ne peut pas suivre un bloc de fonctionnalité de classe (<#+) : déplacez les fonctions à la fin.',
    missingAttribute: 'Attribut requis manquant : {subject}.',
  },
};
