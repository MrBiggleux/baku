import type { Messages } from '../../index';

export const netfx: Messages['netfx'] = {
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
  /** Diagnostic of Settings › Prerequisites. */
  diagnostic: {
    title: '.NET Framework of this workspace',
    intro:
      'What the solution’s .NET Framework projects need, and what this machine has of it. Missing packages break checks as you type as well as builds.',
    projects: {
      one: '{count} .NET Framework project',
      other: '{count} .NET Framework projects',
    },
    legacy: {
      one: '{count} of them in the old format',
      other: '{count} of them in the old format',
    },
    skipped: 'Left out of builds: {names}',
    msbuild: 'Visual Studio’s MSBuild',
    msbuildMissing:
      'Not found: the compile check (.NET SDK alone) compiles, but neither runs nor tests. Install Visual Studio or its Build Tools (MSBuild component).',
    compileCheck: 'Compile check (.NET SDK)',
    compileCheckDetail:
      'Outside Windows, the projects are compiled with the .NET SDK alone, into real .NET Framework assemblies.',
    dotnetSdk: '.NET SDK (SDK-style projects)',
    dotnetSdkDetail:
      'Given to MSBuild for `Sdk="Microsoft.NET.Sdk"` projects, net48 included: the one Visual Studio uses, not the first dotnet of the PATH.',
    dotnetSdkMissing:
      'No .NET SDK found: SDK-style projects fail with MSB4236. Install the x64 .NET SDK.',
    references: 'Reference assemblies',
    referencesDetail:
      'For builds and the C# server. Visual Studio 2022 no longer installs those before 4.6.2: Baku downloads the missing ones (Microsoft.NETFramework.ReferenceAssemblies).',
    pack: 'Developer Pack installed',
    downloaded: 'downloaded by Baku',
    toDownload: 'to download',
    packages: 'packages.config packages',
    packagesDetail: {
      one: '{count} package, in {folder}',
      other: '{count} packages, in {folder}',
    },
    missing: { one: '{count} missing: {names}', other: '{count} missing: {names}' },
    restore: 'Restore',
    textTransform: 'Text Template Transformation (T4)',
    textTransformDetail:
      'Visual Studio’s TextTransform.exe generates the T4 templates of .NET Framework projects (Entity Framework).',
    textTransformMissing:
      'Missing: install Visual Studio’s “Text Template Transformation” component; dotnet-t4 cannot run Entity Framework 4 to 6 templates.',
    includes: { one: '{count} include folder', other: '{count} include folders' },
  },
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
