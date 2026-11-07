import type { Messages } from '../../index';

export const netfx: Messages['netfx'] = {
  badge: 'Provera kompajliranja',
  badgeTip:
    '{count} .NET Framework projekat(a) kompajlirano samo pomoću .NET SDK-a. Izlazi idu u Bakuov keš, ne u bin/; pokretanje, testovi i otklanjanje grešaka traže izgradnju MSBuild-om Visual Studija (Windows).',
  badgeVs: 'VS MSBuild',
  badgeVsTip:
    '{count} .NET Framework projekat(a) izgrađeno MSBuild-om Visual Studija, kao u Visual Studiju: {path}',
  badgeVsMissing: 'MSBuild nije pronađen',
  badgeVsMissingTip:
    'MSBuild Visual Studija nije pronađen (Visual Studio ili Build Tools, komponenta MSBuild). Izaberite „Automatski” ili proveru kompajliranja u podešavanjima da biste gradili bez njega.',
  help: 'Kliknite za pomoć (F1).',
  channel: 'Provera kompajliranja: {target}',
  skipped: {
    one: '{count} projekat preskočen',
    few: '{count} projekta preskočena',
    other: '{count} projekata preskočeno',
  },
  setting: 'MSBuild za .NET Framework',
  settingDesc:
    'Kako se grade rešenja sa .NET Framework projektima (starim ili net4x). Automatski: MSBuild Visual Studija na Windowsu kada su instalirani Visual Studio ili njegovi Build Tools, inače provera kompajliranja (samo .NET SDK, bez diranja repozitorijuma).',
  builds: {
    auto: 'Automatski',
    'visual-studio': 'MSBuild Visual Studija',
    'compile-check': 'Provera kompajliranja (samo .NET SDK)',
    dotnet: 'dotnet build, bez posebne obrade',
  },
  codes: {
    BAKU001:
      'Preskočeno: projekat SQL Server baze podataka (SSDT), traži ciljeve izgradnje Visual Studija.',
    BAKU002: 'Preskočeno: C++ projekat, traži C++ alate za izgradnju Visual Studija.',
    BAKU003:
      'Preskočeno: WPF ili Windows Forms projekat, a ovaj .NET SDK nema podršku za Windows desktop (SDK koji je izgradila Linux distribucija). Instalirajte Microsoftov .NET SDK da biste ga kompajlirali.',
    BAKU004:
      'Velika i mala slova imena se razlikuju između projekta i fajla na disku (bez uticaja na Windowsu): kompajlira se pronađeni fajl.',
    BAKU005: 'NuGet reference projekta nisu mogle da se pročitaju: vratite (restore) rešenje.',
    BAKU006:
      'T4 šabloni se ne transformišu pri proveri kompajliranja (TransformOnBuild): generisani fajlovi se kompajliraju takvi kakvi su.',
    BAKU007:
      'XOML tok rada nije kompajliran: traži WF kompajler .NET Frameworka. Njegov code-beside (.xoml.cs) se kompajlira sam.',
    BAKU008:
      'Preskočeno: Windows Workflow Foundation projekat koji uvozi Workflow.Targets iz fascikle .NET Frameworka ($(MSBuildToolsPath)), koju .NET SDK ne može da zameni. Izgradite ga MSBuild-om Visual Studija (Windows).',
  },
};
