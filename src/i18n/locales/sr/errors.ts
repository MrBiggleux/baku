import type { Messages } from '../../index';
import { aiErrors } from './aiErrors';
import { analysisErrors } from './analysisErrors';
import { connectorErrors } from './connectorErrors';
import { coverageErrors } from './coverageErrors';

export const errors: Messages['errors'] = {
  // Coded errors of the Bestiaire kit's connectors (issue #49), camelCase codes.
  ...connectorErrors,
  // Coded errors of the kit's analyses (issue #52), camelCase codes.
  ...analysisErrors,
  // Coded errors of the kit's AI layer (issue #58), camelCase codes.
  ...aiErrors,
  // Coded errors of the kit's coverage readers (issue #77), camelCase codes.
  ...coverageErrors,
  unknown: 'Neočekivana greška ({subject}).',
  withDetail: '{message} ({detail})',
  'not-found': 'Nije pronađeno: {subject}.',
  'permission-denied': 'Pristup odbijen: {subject}.',
  'invalid-data': 'Nečitljiv sadržaj: {subject}.',
  cancelled: 'Operacija otkazana ({subject}).',
  'invalid-pattern': 'Neispravan obrazac pretrage: {subject}.',
  io: 'Čitanje ili pisanje nije moguće: {subject}.',
  internal: 'Interna greška ({subject}).',
  network: 'Mrežna greška ({subject}).',
  timeout: '{subject} ne odgovara (isteklo vreme).',
  'update-failed': 'Ažuriranje nije uspelo ({subject}).',
  'update-checksum': 'Preuzeti fajl ({subject}) ne odgovara objavljenom: nije instaliran.',
  'update-signature': 'Potpis ažuriranja nedostaje ili nije ispravan ({subject}).',
  'outside-workspace': 'Putanja van radnog prostora: {subject}.',
  'workspace-untrusted':
    'Ograničeni režim: Baku ne pokreće kod iz {subject} dok ne označite da verujete ovom folderu.',
  'too-large': 'Fajl je prevelik za editor: {subject}.',
  'already-exists': '„{subject}” već postoji.',
  'invalid-name': 'Sistem odbija ime: „{subject}”.',
  'into-itself': 'Fascikla ne može ići u samu sebe: {subject}.',
  'git-local-changes':
    'Lokalne izmene bi bile prepisane preuzimanjem {subject}: commitujte ih ili sklonite u Gitsune.',
  'changed-on-disk': 'Fajl se promenio posle pregleda: {subject}.',
  'trash-failed': 'Sistemska kanta za otpatke nije dostupna ({subject}).',
  'dotnet-sdk-missing': '.NET SDK nije pronađen ({subject}).',
  'dotnet-host-missing': 'Bakuov .NET host nije pronađen: {subject}.',
  'dotnet-host-failed': '.NET host nije uspeo ({subject}).',
  'dotnet-runtime-missing':
    'C# jezički server traži .NET runtime {subject} ili noviji: instalirajte .NET 10 SDK (dotnet.microsoft.com).',
  'tool-checksum': 'Preuzeti fajl za {subject} ne odgovara očekivanoj verziji: nije instaliran.',
  'tool-unavailable': '{subject} nije dostupan za ovaj sistem.',
  'lsp-failed': 'Jezički server {subject} nije uspeo.',
  'node-missing':
    'TypeScript / JavaScript server i JavaScript debager traže Node.js {subject} ili noviji: instalirajte ga (nodejs.org), pa ponovo pokrenite server ili debagovanje.',
  'debug-failed': 'Debager nije uspeo ({subject}).',
  'dotnet-command-failed': 'Komanda {subject} nije uspela.',
  'browser-missing':
    '{subject} nije pronađen na ovom računaru: instalirajte ga ili navedite njegov izvršni fajl (promenljiva CHROME_PATH ili EDGE_PATH, ili „Pregledač” u konfiguraciji).',
  'netfx-not-debuggable':
    '{subject} je .NET Framework proces: netcoredbg debaguje samo .NET (CoreCLR). Debagujte ga u Visual Studiju ili ciljajte .NET 8 ili noviji.',
  // Boards of the Arduino ecosystem (ADR 0019).
  'arduino-cli-missing': 'Arduino CLI još nije instaliran: instalirajte ga iz naslovne trake.',
  'arduino-cli-failed': 'Arduino CLI komanda „{subject}“ nije uspela.',
  'arduino-board-missing':
    'Nijedna ploča nije izabrana za skeč {subject}: izaberite je u naslovnoj traci za pomoć pri pisanju koda.',
  'arduino-core-missing':
    'Jezgro {subject} nije instalirano: instalirajte ga (Upravljač pločama) za pomoć pri pisanju koda.',
  'board-not-debuggable':
    'Ploča {subject} ne može da se debaguje: njeno jezgro nema debager (AVR ploče: Uno, Mega, Nano). Debagujte ploču sa Cortex-M, RISC-V ili ESP32 čipom i sondom.',
  'chip-unknown':
    'probe-rs ne poznaje čip ploče {subject}: navedite „chip“ u konfiguraciji pokretanja (probe-rs chip list).',
  'serial-busy': 'Port {subject} je već otvoren (Arduino IDE, terminal ili drugi monitor).',
  'serial-failed': 'Serijski port {subject} nije uspeo.',
  // Rust and C/C++ (ADR 0021).
  'diagnostics-failed': 'Profilisanje nije uspelo ({subject}).',
  'native-tool-missing':
    '{subject} nije pronađen na ovom računaru: instalirajte ga iz Podešavanja › Preduslovi.',
  // Log sources (issue #60).
  'companion-missing':
    'Loginuov .NET pratilac nije pronađen ({subject}): instalirajte Loginu ili podesite njegovu putanju u Podešavanja › Logovi.',
  'companion-failed': '.NET pratilac nije uspeo ({subject}).',
  'ingest-off': 'HTTP prijem logova je isključen: uključite ga u Podešavanja › Logovi.',
  // Plugins (issue #53).
  'plugin-invalid': 'Dodatak je odbijen: {subject} nije ispravan.',
  'plugin-incompatible': 'Dodatak {subject} traži drugu verziju Baku-a ili njegovog API-ja.',
  'plugin-denied': 'Dodatak nema dozvolu: {subject}.',
  'plugin-disabled': 'Dodatak {subject} nije uključen (ili njegove dozvole nisu odobrene).',
  'plugin-failed': 'Dodatak {subject} nije uspeo ili više ne odgovara.',
  'plugin-error': 'Greška dodatka ({subject}).',
  'format-failed': '{subject} nije uspeo da formatira dokument.',
  'source-link-missing':
    'Nema izvornog koda za {subject}: nema PDB-a, ili u njemu nema SourceLink-a.',
  'source-host-denied': 'Preuzimanje odbijeno: {subject} nije poznat host izvornog koda.',
  'coverage-unavailable': 'Nema pokrivenosti za {subject}.',
  'coverage-target-missing':
    'coverlet.console-u treba izgrađeni sklop testova projekta {subject}: izgradite projekat, pa pokrenite ponovo.',
  'ef-probe-missing': 'Entity Framework sonda nije instalirana uz Baku ({subject}).',
  'ef-not-built':
    'Nije izgrađeno: {subject}. Izgradite početni projekat, pa ponovo pročitajte model.',
  'tests-netfx': 'Testovi projekta {subject} ne mogu da se pokrenu ovde.',
  /** Razlozi za `tests-netfx` (stari .NET Framework projekat, kodirani detalj). */
  testsNetfx: {
    'not-built':
      'Nije pronađen preveden sklop projekta {subject}: prevedite projekat (MSBuild iz Visual Studija ili provera prevođenja), pa pokrenite ponovo.',
    debug:
      '{subject} je .NET Framework projekat: njegov domaćin testova ne može da se debaguje pomoću netcoredbg (samo CoreCLR). Pokrenite testove bez debagera.',
    windows:
      '{subject} je .NET Framework projekat: njegovi testovi rade samo na Windowsu (.NET Framework domaćin testova iz Microsoftovog SDK-a).',
  },
  'ef-unsupported': 'Model projekta {subject} ne može da se pročita na ovom sistemu.',
  'ef-probe-failed': 'Entity Framework sonda nije uspela.',
  'ef-tool-missing': 'dotnet-ef nije instaliran za ovaj radni prostor.',
  'ef-command-failed': '{subject} nije uspelo.',
  'wf3-reader-missing': 'Čitač WF3 tokova rada nije instaliran uz Baku ({subject}).',
  'wf3-read-failed': 'Čitanje tokova rada projekta {subject} nije uspelo.',
  efUnsupported: {
    netfx:
      '{subject} radi na .NET Framework-u: njegov model se čita samo na Windows-u. Dijagram klasa u međuvremenu prikazuje entitete.',
    'no-runtimeconfig':
      '{subject} nije aplikacija: izaberite izvršni početni projekat (onaj koji podešava DbContext).',
    'ef6-operation': 'Entity Framework 6 nema ovu komandu ({subject}).',
  },
  bare: {
    'not-found': 'Fajl ili fascikla nisu pronađeni.',
    'permission-denied': 'Sistem je odbio pristup.',
    'invalid-data': 'Nečitljiv sadržaj (kodiranje ili format).',
    cancelled: 'Operacija otkazana.',
    'invalid-pattern': 'Neispravan obrazac pretrage.',
    io: 'Greška pri čitanju ili pisanju.',
    internal: 'Interna greška.',
    network: 'Mrežna greška.',
    timeout: 'Server ne odgovara (isteklo vreme).',
    'update-failed': 'Ažuriranje nije uspelo.',
    'update-checksum': 'Preuzeti fajl ne odgovara objavljenom: nije instaliran.',
    'update-signature': 'Potpis ažuriranja nedostaje ili nije ispravan: nije instalirano.',
    'outside-workspace': 'Putanja van radnog prostora.',
    'too-large': 'Fajl je prevelik za editor.',
    'already-exists': 'Fajl ili fascikla tog imena već postoji.',
    'invalid-name': 'Sistem odbija ime.',
    'into-itself': 'Fascikla ne može ići u samu sebe.',
    'git-local-changes': 'Lokalne izmene bi bile prepisane.',
    'changed-on-disk': 'Fajl se promenio posle pregleda.',
    'trash-failed': 'Sistemska kanta za otpatke nije dostupna.',
    'dotnet-sdk-missing':
      '.NET SDK nije pronađen: instalirajte .NET 8 SDK ili noviji za MSBuild evaluaciju.',
    'dotnet-host-missing': 'Bakuov .NET host nedostaje u instalaciji.',
    'dotnet-host-failed': 'Bakuov .NET host nije uspeo.',
    'dotnet-runtime-missing':
      'C# jezički server traži noviji .NET runtime: instalirajte .NET 10 SDK.',
    'tool-checksum': 'Preuzeti fajl ne odgovara očekivanoj verziji: nije instaliran.',
    'tool-unavailable': 'Alat nije dostupan za ovaj sistem.',
    'lsp-failed': 'Jezički server nije uspeo.',
    'node-missing': 'Node.js nije pronađen ili je prestar: instalirajte LTS verziju (nodejs.org).',
    'debug-failed': 'Debager nije uspeo.',
    'dotnet-command-failed': 'Komanda dotnet nije uspela.',
    'browser-missing': 'Pregledač nije pronađen: instalirajte Chrome ili Edge.',
    'netfx-not-debuggable': '.NET Framework procese netcoredbg ne može da debaguje.',
    // Boards of the Arduino ecosystem (ADR 0019).
    'arduino-cli-missing': 'Arduino CLI još nije instaliran.',
    'arduino-cli-failed': 'Arduino CLI komanda nije uspela.',
    'arduino-board-missing': 'Nijedna ploča nije izabrana za ovaj skeč.',
    'arduino-core-missing': 'Jezgro ploče nije instalirano.',
    'board-not-debuggable': 'Ova ploča ne može da se debaguje.',
    'chip-unknown': 'probe-rs ne poznaje čip ove ploče.',
    'serial-busy': 'Serijski port je već otvoren u drugom programu.',
    'serial-failed': 'Serijski port nije uspeo.',
    'diagnostics-failed': 'Profilisanje nije uspelo.',
    'native-tool-missing':
      'Rust ili C/C++ alat nije pronađen: pogledajte Podešavanja › Preduslovi.',
    // Log sources (issue #60).
    'companion-missing': 'Loginuov .NET pratilac nije pronađen.',
    'companion-failed': '.NET pratilac nije uspeo.',
    'ingest-off': 'HTTP prijem logova je isključen.',
    // Plugins (issue #53).
    'plugin-invalid': 'Dodatak je odbijen: manifest ili paket nije ispravan.',
    'plugin-incompatible': 'Dodatak traži drugu verziju Baku-a ili njegovog API-ja.',
    'plugin-denied': 'Dodatak nema ovu dozvolu.',
    'plugin-disabled': 'Dodatak nije uključen.',
    'plugin-failed': 'Dodatak nije uspeo ili više ne odgovara.',
    'plugin-error': 'Greška dodatka.',
    'format-failed': 'Formater nije uspeo da formatira dokument.',
    'source-link-missing': 'Nema izvornog koda: nema PDB-a, ili u njemu nema SourceLink-a.',
    'source-host-denied': 'Preuzimanje odbijeno: nepoznat host izvornog koda.',
    'coverage-unavailable': 'Nema pokrivenosti za ovaj projekat.',
    'coverage-target-missing': 'Izgrađeni sklop testova nije pronađen.',
    'ef-probe-missing': 'Entity Framework sonda nije instalirana uz Baku.',
    'ef-not-built': 'Početni projekat nije izgrađen.',
    'tests-netfx': 'Ovi testovi ne mogu da se pokrenu ovde.',
    'ef-unsupported': 'Model ne može da se pročita na ovom sistemu.',
    'ef-probe-failed': 'Entity Framework sonda nije uspela.',
    'ef-tool-missing': 'dotnet-ef nije instaliran za ovaj radni prostor.',
    'ef-command-failed': 'Entity Framework komanda nije uspela.',
    'wf3-reader-missing': 'Čitač WF3 tokova rada nije instaliran uz Baku.',
    'wf3-read-failed': 'Čitanje tokova rada nije uspelo.',
  },
};
