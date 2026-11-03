/** Couverture de code (issue #77, ADR 0014) : panneau Couverture, éditeur, exécutions. */
export const coverage = {
  noWorkspace: 'Ouvrez une solution ou un dossier pour mesurer la couverture de ses tests.',
  running: 'Exécution des tests avec la couverture…',
  empty: 'Pas encore de couverture.',
  emptyHint:
    'Lancez des tests avec la couverture : depuis le panneau Tests, la lentille « Couverture » d’un test, ou le bouton ci-dessus.',
  noMatch: 'Aucun fichier ne correspond au filtre.',
  filter: 'Filtrer les fichiers',
  runAll: 'Lancer tous les tests avec la couverture',
  runWith: 'Lancer avec la couverture',
  showInEditor: 'Montrer la couverture dans l’éditeur',
  hideInEditor: 'Masquer la couverture dans l’éditeur',
  clear: 'Effacer la couverture',
  openFile: 'Ouvrir le fichier',
  firstUncovered: 'Aller à la première ligne non couverte',
  goToLine: 'Aller à la ligne {line}',
  columns: {
    file: 'Fichier',
    lines: 'Lignes',
    branches: 'Branches',
    uncovered: 'Non couvertes',
    uncoveredLines: 'Lignes jamais exécutées',
  },
  summary: {
    lines: 'Lignes : {percent} ({covered} / {total})',
    branches: 'Branches : {percent} ({covered} / {total})',
  },
  download: 'Téléchargement de {tool}…',
  downloadProgress: 'Téléchargement de {tool} : {percent} %',
  hover: {
    covered: { one: 'Couverte : {count} passage', other: 'Couverte : {count} passages' },
    coveredBranches: {
      one: 'Couverte : {count} passage, {total} branches sur {total}',
      other: 'Couverte : {count} passages, {total} branches sur {total}',
    },
    partial: {
      one: 'Couverte en partie : {covered} branche(s) sur {total}, {count} passage',
      other: 'Couverte en partie : {covered} branche(s) sur {total}, {count} passages',
    },
    uncovered: 'Jamais exécutée',
  },
  diff: {
    toggle: 'Couverture des lignes modifiées sur la branche',
    changed: 'Lignes modifiées couvertes',
    uncoveredLines: 'Lignes modifiées jamais exécutées',
    lines: '{covered} / {total}',
    summary: 'Lignes modifiées : {percent} couvertes ({covered} / {total}, par rapport à {base})',
    nothing: 'Aucune ligne modifiée mesurée par rapport à {base}.',
    none: 'Aucun fichier modifié n’est mesuré par la couverture.',
    noRepository: 'Cet espace de travail n’est pas dans un dépôt Git.',
    failed: 'Impossible de lire les lignes modifiées de la branche',
  },
  export: {
    menu: 'Exporter',
    cobertura: 'Exporter en Cobertura (XML)',
    html: 'Exporter un résumé HTML',
    saved: 'Couverture exportée',
    failed: 'Impossible d’exporter la couverture',
  },
  terms: {
    title: 'Microsoft.Testing.Extensions.CodeCoverage',
    message:
      'Ce projet référence Microsoft.Testing.Extensions.CodeCoverage : Baku l’utilise pour la couverture, sans le télécharger ni le distribuer. Il est publié sous les conditions de licence « Microsoft .NET Library » (pas une licence libre) : usage pour concevoir, développer et tester vos applications, et collecte de données par Microsoft (désactivable en partie). Continuer ?',
    accept: 'Continuer',
  },
  notWithDebug: 'La couverture et le débogage ne vont pas ensemble : lancez sans débogueur.',
  unavailable: {
    vitestProvider:
      'Pas de couverture pour {name} : installez @vitest/coverage-v8 (ou @vitest/coverage-istanbul) dans le projet.',
    runner:
      'Pas de couverture pour {name} : Baku la mesure pour .NET, Vitest et Jest (pas encore pour Karma, Playwright ni les builders d’Angular).',
  },
  readFailed: 'Impossible de lire la couverture de {name}',
  noReport: 'Aucun rapport de couverture pour {name} : voir sa sortie.',
  html: {
    title: 'Couverture de code : {name}',
    projectTotals: 'Lignes : {lines} · Branches : {branches}',
  },
  commands: {
    runAll: 'Lancer tous les tests avec la couverture',
    runFile: 'Lancer les tests du fichier courant avec la couverture',
    toggleEditor: 'Montrer ou masquer la couverture dans l’éditeur',
    showPanel: 'Afficher le panneau Couverture',
  },
};
