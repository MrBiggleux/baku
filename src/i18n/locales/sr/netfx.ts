import type { Messages } from '../../index';

export const netfx: Messages['netfx'] = {
  badge: 'Provera kompajliranja',
  badgeTip:
    '{count} .NET Framework projekat(a) kompajlirano samo pomoću .NET SDK-a. Izlazi idu u Bakuov keš, ne u bin/; pokretanje, testovi i otklanjanje grešaka traže Windows.',
  help: 'Kliknite za pomoć (F1).',
  channel: 'Provera kompajliranja: {target}',
  skipped: {
    one: '{count} projekat preskočen',
    few: '{count} projekta preskočena',
    other: '{count} projekata preskočeno',
  },
  setting: 'Provera kompajliranja za .NET Framework',
  settingDesc:
    'Van Windowsa, kompajlira .NET Framework projekte (stare ili net4x) samo pomoću .NET SDK-a, bez diranja repozitorijuma. Isključeno: uobičajena izgradnja (dotnet build).',
  codes: {
    BAKU001:
      'Preskočeno: projekat SQL Server baze podataka (SSDT), traži ciljeve izgradnje Visual Studija.',
    BAKU002: 'Preskočeno: C++ projekat, traži C++ alate za izgradnju Visual Studija.',
    BAKU003:
      'Preskočeno: WPF ili Windows Forms projekat, a ovaj .NET SDK nema podršku za Windows desktop (SDK koji je izgradila Linux distribucija). Instalirajte Microsoftov .NET SDK da biste ga kompajlirali.',
    BAKU004:
      'Velika i mala slova imena se razlikuju između projekta i fajla na disku (bez uticaja na Windowsu): kompajlira se pronađeni fajl.',
    BAKU005: 'NuGet reference projekta nisu mogle da se pročitaju: vratite (restore) rešenje.',
  },
};
