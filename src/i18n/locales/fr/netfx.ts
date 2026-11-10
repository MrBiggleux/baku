import type { netfxDiagnostic } from './netfxDiagnostic';

/**
 * .NET Framework projects: compile check (issue #37) or MSBuild of Visual Studio (issue #69).
 */
export const netfx = {
  badge: 'Vérification de compilation',
  badgeTip:
    '{count} projet(s) .NET Framework compilé(s) avec le SDK .NET seul. Les sorties vont dans le cache de Baku, pas dans bin/ ; l’exécution, les tests et le débogage demandent une génération avec le MSBuild de Visual Studio (Windows).',
  badgeVs: 'MSBuild de VS',
  badgeVsTip:
    '{count} projet(s) .NET Framework générés avec le MSBuild de Visual Studio, comme dans Visual Studio : {path}',
  badgeVsMissing: 'MSBuild introuvable',
  badgeVsMissingTip:
    'Le MSBuild de Visual Studio est introuvable (Visual Studio ou Build Tools, composant MSBuild). Choisissez « Automatique » ou la vérification de compilation dans les réglages pour générer sans lui.',
  help: 'Cliquez pour l’aide (F1).',
  channel: 'Vérification de compilation : {target}',
  skipped: { one: '{count} projet ignoré', other: '{count} projets ignorés' },
  /** Restore of the reference assemblies and packages.config packages (Prerequisites, palette). */
  restore: {
    action: 'Restaurer les paquets .NET Framework',
    channel: 'Restauration .NET Framework',
    done: 'Paquets .NET Framework restaurés : le serveur C# recharge les projets.',
    failed: 'La restauration des paquets .NET Framework a échoué',
    nothing: 'Aucun projet .NET Framework à restaurer dans cet espace de travail.',
  },
  /**
   * Diagnostic of Settings › Prerequisites: texts loaded with its page
   * (i18n/settingsTexts.ts), off the start-up path.
   */
  diagnostic: {} as typeof netfxDiagnostic,
  setting: 'MSBuild pour .NET Framework',
  settingDesc:
    'Comment sont générées les solutions qui ont des projets .NET Framework (anciens ou net4x). Automatique : le MSBuild de Visual Studio sous Windows quand Visual Studio ou ses Build Tools sont installés, sinon la vérification de compilation (SDK .NET seul, sans toucher au dépôt).',
  builds: {
    auto: 'Automatique',
    'visual-studio': 'MSBuild de Visual Studio',
    'compile-check': 'Vérification de compilation (SDK .NET seul)',
    dotnet: 'dotnet build, sans traitement particulier',
  },
  /** Notes of the check in the Error List, by code (the output keeps MSBuild's English). */
  sdkNotFound:
    'MSBuild ne trouve pas le SDK .NET demandé par ce projet au format SDK. Baku lui indique désormais le SDK .NET qu’il utilise (Réglages › Prérequis) ; vérifiez qu’un SDK .NET x64 est installé et qu’un global.json n’exige pas une version absente.',
  codes: {
    BAKU001:
      'Ignoré : projet de base de données SQL Server (SSDT), il demande les cibles de génération de Visual Studio.',
    BAKU002: 'Ignoré : projet C++, il demande les outils de génération C++ de Visual Studio.',
    BAKU003:
      'Ignoré : projet WPF ou Windows Forms, et ce SDK .NET n’a pas la prise en charge du bureau Windows (SDK recompilé par une distribution Linux). Installez le SDK .NET de Microsoft pour le compiler.',
    BAKU004:
      'La casse du nom diffère entre le projet et le fichier sur le disque (sans effet sous Windows) : le fichier trouvé est compilé.',
    BAKU005: 'Les références NuGet du projet n’ont pas pu être lues : restaurez la solution.',
    BAKU006:
      'Modèles T4 non transformés par la vérification de compilation (TransformOnBuild) : les fichiers générés sont compilés tels quels.',
    BAKU007:
      'Workflow XOML non compilé : il demande le compilateur WF du .NET Framework. Son code-beside (.xoml.cs) est compilé seul.',
    BAKU008:
      'Ignoré : projet Windows Workflow Foundation qui importe Workflow.Targets depuis le dossier du .NET Framework ($(MSBuildToolsPath)), que le SDK .NET ne peut pas remplacer. Générez-le avec le MSBuild de Visual Studio (Windows).',
  },
};
