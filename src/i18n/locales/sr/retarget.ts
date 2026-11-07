import type { Messages } from '../../index';

export const retarget: Messages['retarget'] = {
  title: 'Promena ciljnog frameworka',
  menu: 'Promeni ciljni framework…',
  commands: {
    solution: 'Rešenje: promeni ciljni framework…',
    project: 'Projekat: promeni ciljni framework…',
  },
  propertiesLink: 'Promeni framework više projekata…',
  target: 'Ciljni framework',
  families: {
    net: '.NET',
    netstandard: '.NET Standard',
    netfx: '.NET Framework',
    other: 'Ostali',
  },
  sdkOf: 'SDK {version}',
  sdkMissing: 'nema SDK-a',
  mode: {
    label: 'Primena na projekte',
    upgrade: 'Ista porodica',
    upgradeTip:
      'Zamenjuje frameworke iz porodice cilja (net8.0 → net10.0) i zadržava ostale (netstandard2.0)',
    replace: 'Zameni',
    replaceTip: 'Zadržava samo cilj',
    add: 'Dodaj',
    addTip: 'Dodaje cilj frameworcima projekta (više ciljeva)',
  },
  projects: 'Projekti',
  loading: 'Čitanje projekata…',
  loadFailed: 'Čitanje projekata nije uspelo',
  checking: 'Provera paketa…',
  checkFailed: 'Provera paketa nije uspela: {error}',
  becomes: 'postaje',
  shared: {
    one: 'zajedničko sa {count} projektom',
    few: 'zajedničko sa {count} projekta',
    other: 'zajedničko sa {count} projekata',
  },
  status: {
    unchanged: 'Već je na {target}',
    otherFamily: 'Nijedan framework iz porodice {target}',
    legacyConversion:
      'Projekat bez SDK-a (.NET Framework): prelazak na {target} traži pretvaranje u SDK projekat, poseban korak koji ovaj alat ne radi.',
    legacyMulti: 'Projekat bez SDK-a ima jedan framework: izaberite „Zameni“.',
    conflict:
      'Definisano na istom mestu kao projekat koji bi dobio druge frameworke: promenite ručno.',
    error: 'Projekat nije čitljiv: {error}',
  },
  problems: {
    expression: 'Izračunata vrednost ({raw}): promenite ručno',
    conditioned: 'Uslovna definicija ({condition}): promenite ručno',
    'not-defined': 'Framework nije definisan nigde u radnom prostoru',
    sdk: 'Framework zadaje SDK',
    global: 'Framework je prosleđen kao globalno svojstvo',
    'not-netfx': 'Projekat bez SDK-a koji ne cilja .NET Framework',
  },
  notes: {
    langDefault: 'Podrazumevana verzija C#: {from} → {to}',
    langPinned:
      'LangVersion {version} ostaje (podrazumevano uz ovaj framework: C# {defaultVersion})',
    nullable: 'Nullable je uključen: ovaj framework nema atribute za nullable (moguća upozorenja)',
    packagesConfig:
      'packages.config prati framework; paketi čije se datoteke menjaju označeni su za ponovnu instalaciju',
    wf3: 'Windows Workflow Foundation 3: System.Workflow.* je zastareo u .NET Frameworku 4.x, ali je i dalje tu (samo upozorenja kompajlera)',
  },
  packages: {
    incompatible: 'Nema datoteka za {frameworks}',
    fallback: 'Samo .NET Framework datoteke za {frameworks} (NU1701)',
    condition: 'Referenciran samo za {frameworks}, koji nestaje',
    unknown: 'Kompatibilnost nepoznata (paket nije vraćen)',
    update: 'Ažuriraj na {version}',
    aligned: 'Uskladi na {version}',
    noUpdate: 'nema kompatibilne verzije',
    reinstall: 'za ponovnu instalaciju',
    central: 'centralna verzija',
  },
  sdk: {
    noSdk:
      'Nijedan instaliran .NET SDK ne pravi .NET {required} (najnoviji: {newest}): instalirajte .NET {required} SDK ili noviji.',
    noSdkAtAll:
      'Nema instaliranog .NET SDK-a: .NET {required} traži .NET {required} SDK ili noviji.',
    globalJson:
      'global.json fiksira SDK {pinned} (rollForward: {rollForward}): .NET {required} traži SDK {required} ili noviji.',
    update: 'Prebaci global.json na SDK {version}',
  },
  summary: {
    none: 'Nema projekata za promenu',
    projects: { one: '{count} projekat', few: '{count} projekta', other: '{count} projekata' },
    files: {
      one: '{count} izmenjena datoteka',
      few: '{count} izmenjene datoteke',
      other: '{count} izmenjenih datoteka',
    },
    problems: {
      one: '{count} paket bez datoteka za cilj',
      few: '{count} paketa bez datoteka za cilj',
      other: '{count} paketa bez datoteka za cilj',
    },
  },
  apply: 'Pređi na {target}',
  applied: {
    one: '{target}: promenjen {count} projekat',
    few: '{target}: promenjena {count} projekta',
    other: '{target}: promenjeno {count} projekata',
  },
  written: {
    one: 'Upisana {count} datoteka.',
    few: 'Upisane {count} datoteke.',
    other: 'Upisano {count} datoteka.',
  },
  reinstall: {
    one: '{count} paket za ponovnu instalaciju (packages.config): {packages}',
    few: '{count} paketa za ponovnu instalaciju (packages.config): {packages}',
    other: '{count} paketa za ponovnu instalaciju (packages.config): {packages}',
  },
  legacyLeft: {
    one: '{count} projekat bez SDK-a (.NET Framework) ostaje kakav jeste: pretvaranje u SDK projekat je poseban korak.',
    few: '{count} projekta bez SDK-a (.NET Framework) ostaju kakvi jesu: pretvaranje u SDK projekte je poseban korak.',
    other:
      '{count} projekata bez SDK-a (.NET Framework) ostaje kakvo jeste: pretvaranje u SDK projekte je poseban korak.',
  },
  failed: 'Framework nije promenjen: datoteke su ostale kakve su bile',
};
