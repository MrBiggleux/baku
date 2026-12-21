import type { netfxDiagnostic } from './netfxDiagnostic';
/**
 * .NET Framework projects: compile check (issue #37) or MSBuild of Visual Studio (issue #69).
 */
export const netfx = {
  badge: 'Compile check',
  badgeTip:
    '{count} .NET Framework project(s) compiled with the .NET SDK alone. Outputs go to Baku’s cache, not to bin/; running, tests and debugging need a build with Visual Studio’s MSBuild (Windows).',
  badgeVs: 'VS MSBuild',
  badgeVsTip:
    '{count} .NET Framework project(s) built with Visual Studio’s MSBuild, as in Visual Studio: {path}',
  badgeVsMissing: 'MSBuild not found',
  badgeVsMissingTip:
    'Visual Studio’s MSBuild was not found (Visual Studio or Build Tools, MSBuild component). Choose “Automatic” or the compile check in the settings to build without it.',
  help: 'Click for help (F1).',
  channel: 'Compile check: {target}',
  skipped: { one: '{count} project skipped', other: '{count} projects skipped' },
  /** Restore of the reference assemblies and packages.config packages (Prerequisites, palette). */
  restore: {
    action: 'Restore the .NET Framework packages',
    channel: '.NET Framework restore',
    done: '.NET Framework packages restored: the C# server loads the projects again.',
    failed: 'The restore of the .NET Framework packages failed',
    nothing: 'No .NET Framework project to restore in this workspace.',
  },
  /**
   * Diagnostic of Settings › Prerequisites: texts loaded with its page
   * (i18n/settingsTexts.ts), off the start-up path.
   */
  diagnostic: {} as typeof netfxDiagnostic,
  setting: 'MSBuild for .NET Framework',
  settingDesc:
    'How solutions with .NET Framework projects (legacy or net4x) are built. Automatic: Visual Studio’s MSBuild on Windows when Visual Studio or its Build Tools are installed, the compile check otherwise (.NET SDK alone, without touching the repository).',
  builds: {
    auto: 'Automatic',
    'visual-studio': 'Visual Studio’s MSBuild',
    'compile-check': 'Compile check (.NET SDK alone)',
    dotnet: 'dotnet build, nothing special',
  },
  sdkNotFound:
    'MSBuild cannot find the .NET SDK this SDK-style project asks for. Baku now gives it the .NET SDK it uses (Settings › Prerequisites); check that an x64 .NET SDK is installed and that no global.json asks for a missing version.',
  codes: {
    BAKU001:
      'Skipped: SQL Server database project (SSDT), it needs the build targets of Visual Studio.',
    BAKU002: 'Skipped: C++ project, it needs the C++ build tools of Visual Studio.',
    BAKU003:
      'Skipped: WPF or Windows Forms project, and this .NET SDK has no Windows desktop support (the source-built SDK of a Linux distribution). Install Microsoft’s .NET SDK to compile it.',
    BAKU004:
      'The case of the name differs between the project and the file on disk (harmless on Windows): the file found is compiled.',
    BAKU005: 'The NuGet references of the project could not be read: restore the solution.',
    BAKU006:
      'T4 templates are not transformed by the compile check (TransformOnBuild): the generated files are compiled as they are.',
    BAKU007:
      'XOML workflow not compiled: it needs the WF compiler of the .NET Framework. Its code-beside (.xoml.cs) is compiled alone.',
    BAKU008:
      'Skipped: Windows Workflow Foundation project importing Workflow.Targets from the .NET Framework folder ($(MSBuildToolsPath)), which the .NET SDK cannot replace. Build it with Visual Studio’s MSBuild (Windows).',
  },
};
