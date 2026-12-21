/** Diagnostic of Settings › Prerequisites, .NET Framework of the workspace (loaded with its page). */
export const netfxDiagnostic = {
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
};
