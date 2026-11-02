/** Explorer panel: Solution and Files views. */
export const explorer = {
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
  watchFailed: 'Suivi des fichiers indisponible : actualisez l’explorateur à la main.',
  /** Dependencies node of a project (MSBuild evaluation by the .NET workspace host). */
  dependencies: {
    dependencies: 'Dépendances',
    frameworks: 'Frameworks',
    packages: 'Paquets',
    projects: 'Projets',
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
