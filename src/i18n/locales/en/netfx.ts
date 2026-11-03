import type { Messages } from '../../index';

export const netfx: Messages['netfx'] = {
  badge: 'Compile check',
  badgeTip:
    '{count} .NET Framework project(s) compiled with the .NET SDK alone. Outputs go to Baku’s cache, not to bin/; running, tests and debugging need Windows.',
  help: 'Click for help (F1).',
  channel: 'Compile check: {target}',
  skipped: { one: '{count} project skipped', other: '{count} projects skipped' },
  setting: '.NET Framework compile check',
  settingDesc:
    'Outside Windows, compiles .NET Framework projects (legacy or net4x) with the .NET SDK alone, without touching the repository. Off: the usual build (dotnet build).',
  codes: {
    BAKU001:
      'Skipped: SQL Server database project (SSDT), it needs the build targets of Visual Studio.',
    BAKU002: 'Skipped: C++ project, it needs the C++ build tools of Visual Studio.',
    BAKU003:
      'Skipped: WPF or Windows Forms project, and this .NET SDK has no Windows desktop support (the source-built SDK of a Linux distribution). Install Microsoft’s .NET SDK to compile it.',
    BAKU004:
      'The case of the name differs between the project and the file on disk (harmless on Windows): the file found is compiled.',
    BAKU005: 'The NuGet references of the project could not be read: restore the solution.',
  },
};
