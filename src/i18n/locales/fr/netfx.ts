/** Compile check of .NET Framework projects outside Windows (issue #37). */
export const netfx = {
  badge: 'Vérification de compilation',
  badgeTip:
    '{count} projet(s) .NET Framework compilé(s) avec le SDK .NET seul. Les sorties vont dans le cache de Baku, pas dans bin/ ; l’exécution, les tests et le débogage demandent Windows.',
  help: 'Cliquez pour l’aide (F1).',
  channel: 'Vérification de compilation : {target}',
  skipped: { one: '{count} projet ignoré', other: '{count} projets ignorés' },
  setting: 'Vérification de compilation .NET Framework',
  settingDesc:
    'Hors de Windows, compile les projets .NET Framework (anciens ou net4x) avec le SDK .NET seul, sans toucher au dépôt. Désactivée : la génération habituelle (dotnet build).',
  /** Notes of the check in the Error List, by code (the output keeps MSBuild's English). */
  codes: {
    BAKU001:
      'Ignoré : projet de base de données SQL Server (SSDT), il demande les cibles de génération de Visual Studio.',
    BAKU002: 'Ignoré : projet C++, il demande les outils de génération C++ de Visual Studio.',
    BAKU003:
      'Ignoré : projet WPF ou Windows Forms, et ce SDK .NET n’a pas la prise en charge du bureau Windows (SDK recompilé par une distribution Linux). Installez le SDK .NET de Microsoft pour le compiler.',
    BAKU004:
      'La casse du nom diffère entre le projet et le fichier sur le disque (sans effet sous Windows) : le fichier trouvé est compilé.',
    BAKU005: 'Les références NuGet du projet n’ont pas pu être lues : restaurez la solution.',
  },
};
