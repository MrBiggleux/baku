/** Diagnostic of Settings › Prerequisites, .NET Framework of the workspace (loaded with its page). */
export const netfxDiagnostic = {
  title: '.NET Framework de cet espace de travail',
  intro:
    'Ce que les projets .NET Framework de la solution demandent, et ce que cette machine en a. Les paquets manquants empêchent l’analyse à la saisie comme la génération.',
  projects: {
    one: '{count} projet .NET Framework',
    other: '{count} projets .NET Framework',
  },
  legacy: { one: 'dont {count} au format ancien', other: 'dont {count} au format ancien' },
  skipped: 'Ignorés par les générations : {names}',
  msbuild: 'MSBuild de Visual Studio',
  msbuildMissing:
    'Introuvable : la vérification de compilation (SDK .NET seul) compile, mais n’exécute ni ne teste. Installez Visual Studio ou ses Build Tools (composant MSBuild).',
  compileCheck: 'Vérification de compilation (SDK .NET)',
  compileCheckDetail:
    'Hors de Windows, les projets sont compilés avec le SDK .NET seul, en vrais assemblys .NET Framework.',
  dotnetSdk: 'SDK .NET (projets au format SDK)',
  dotnetSdkDetail:
    'Donné à MSBuild pour les projets `Sdk="Microsoft.NET.Sdk"`, net48 compris : celui de Visual Studio, pas le premier dotnet du PATH.',
  dotnetSdkMissing:
    'Aucun SDK .NET trouvé : les projets au format SDK échouent avec MSB4236. Installez le SDK .NET x64.',
  references: 'Assemblys de référence',
  referencesDetail:
    'Pour la génération et le serveur C#. Visual Studio 2022 n’installe plus celles d’avant 4.6.2 : Baku télécharge les manquantes (Microsoft.NETFramework.ReferenceAssemblies).',
  pack: 'Developer Pack installé',
  downloaded: 'téléchargées par Baku',
  toDownload: 'à télécharger',
  packages: 'Paquets packages.config',
  packagesDetail: {
    one: '{count} paquet, dans {folder}',
    other: '{count} paquets, dans {folder}',
  },
  missing: { one: '{count} manquant : {names}', other: '{count} manquants : {names}' },
  restore: 'Restaurer',
  textTransform: 'Transformation de modèle de texte (T4)',
  textTransformDetail:
    'TextTransform.exe de Visual Studio génère les modèles T4 des projets .NET Framework (Entity Framework).',
  textTransformMissing:
    'Absent : installez le composant « Transformation de modèle de texte » de Visual Studio ; dotnet-t4 ne peut pas exécuter les modèles d’Entity Framework 4 à 6.',
  includes: { one: '{count} dossier d’inclusion', other: '{count} dossiers d’inclusion' },
};
