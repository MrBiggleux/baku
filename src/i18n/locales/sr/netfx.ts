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
  /** Restore of the reference assemblies and packages.config packages (Prerequisites, palette). */
  restore: {
    action: 'Vrati .NET Framework pakete',
    channel: '.NET Framework vraćanje paketa',
    done: '.NET Framework paketi su vraćeni: C# server ponovo učitava projekte.',
    failed: 'Vraćanje .NET Framework paketa nije uspelo',
    nothing: 'U ovom radnom prostoru nema .NET Framework projekata za vraćanje.',
  },
  /** Diagnostic of Settings › Prerequisites. */
  diagnostic: {
    title: '.NET Framework ovog radnog prostora',
    intro:
      'Šta traže .NET Framework projekti rešenja i šta ova mašina od toga ima. Paketi koji nedostaju kvare proveru tokom kucanja kao i izgradnju.',
    projects: {
      one: '{count} .NET Framework projekat',
      few: '{count} .NET Framework projekta',
      other: '{count} .NET Framework projekata',
    },
    legacy: {
      one: 'od toga {count} u starom formatu',
      few: 'od toga {count} u starom formatu',
      other: 'od toga {count} u starom formatu',
    },
    skipped: 'Izostavljeni iz izgradnje: {names}',
    msbuild: 'MSBuild Visual Studija',
    msbuildMissing:
      'Nije pronađen: provera kompajliranja (samo .NET SDK) kompajlira, ali ne pokreće niti testira. Instalirajte Visual Studio ili njegove Build Tools (komponenta MSBuild).',
    compileCheck: 'Provera kompajliranja (.NET SDK)',
    compileCheckDetail:
      'Van Windowsa, projekti se kompajliraju samo .NET SDK-om, u prave .NET Framework sklopove.',
    dotnetSdk: '.NET SDK (projekti u SDK formatu)',
    dotnetSdkDetail:
      'Daje se MSBuild-u za projekte `Sdk="Microsoft.NET.Sdk"`, uključujući net48: onaj koji koristi Visual Studio, ne prvi dotnet iz PATH-a.',
    dotnetSdkMissing:
      'Nije pronađen .NET SDK: projekti u SDK formatu ne uspevaju uz MSB4236. Instalirajte x64 .NET SDK.',
    references: 'Referentni sklopovi',
    referencesDetail:
      'Za izgradnju i C# server. Visual Studio 2022 više ne instalira one pre 4.6.2: Baku preuzima one koji nedostaju (Microsoft.NETFramework.ReferenceAssemblies).',
    pack: 'Developer Pack instaliran',
    downloaded: 'preuzeo Baku',
    toDownload: 'za preuzimanje',
    packages: 'packages.config paketi',
    packagesDetail: {
      one: '{count} paket, u {folder}',
      few: '{count} paketa, u {folder}',
      other: '{count} paketa, u {folder}',
    },
    missing: {
      one: '{count} nedostaje: {names}',
      few: '{count} nedostaju: {names}',
      other: '{count} nedostaje: {names}',
    },
    restore: 'Vrati',
    textTransform: 'Text Template Transformation (T4)',
    textTransformDetail:
      'TextTransform.exe Visual Studija generiše T4 šablone .NET Framework projekata (Entity Framework).',
    textTransformMissing:
      'Nedostaje: instalirajte komponentu „Text Template Transformation“ Visual Studija; dotnet-t4 ne može da pokrene šablone Entity Frameworka 4 do 6.',
    includes: {
      one: '{count} folder za uključivanje',
      few: '{count} foldera za uključivanje',
      other: '{count} foldera za uključivanje',
    },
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
  sdkNotFound:
    'MSBuild ne pronalazi .NET SDK koji traži ovaj projekat u SDK formatu. Baku mu sada daje .NET SDK koji koristi (Podešavanja › Preduslovi); proverite da je instaliran x64 .NET SDK i da global.json ne traži verziju koje nema.',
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
