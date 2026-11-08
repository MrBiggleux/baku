import type { Messages } from '../../index';

/** Profiler (ADR 0012): live counters, CPU flame graph, GC heap snapshots, AI analysis. */
export const profiler: Messages['profiler'] = {
  group: 'Profilisanje',
  command: 'Profilisanje: otvori profiler',
  commandRun: 'Profilisanje: pokreni i profiliši početni projekat',
  runAndProfile: 'Pokreni i profiliši',
  runAndProfileTip:
    'Pokreće početni projekat (kao Ctrl+F5), zatim prati njegov proces čim se pokrene',
  waitingRun: 'Pokretanje {name}…',
  cancelRun: 'Otkaži',
  runNotFound: 'Proces pokrenutog programa nije pronađen: izaberite ga sa liste.',
  title: 'Profiler',
  process: '.NET proces',
  chooseProcess: 'Izaberite .NET proces',
  chooseHint:
    '.NET aplikacije pokrenute na ovom računaru (otklanjanje grešaka, pokretanje bez otklanjanja grešaka, terminal) pojavljuju se na listi; .NET Core 3.0 ili noviji.',
  noProcess: 'Nema pokrenutog .NET procesa',
  noProcessHint: 'Pokrenite aplikaciju (F5 ili pokretanje bez debagovanja), pa osvežite listu.',
  unsupported: {
    group: 'Nije podržano',
    title: '.NET procesi koji se vide ali se ne mogu profilisati',
    reasons: {
      netfx: '.NET Framework',
      'other-user': 'drugi korisnik',
      'diagnostics-disabled': 'dijagnostika isključena',
      container: 'kontejner',
      'other-tmpdir': 'drugi TMPDIR',
      unreachable: 'port nije pronađen',
    },
    explain: {
      netfx:
        '.NET Framework proces: nema EventPipe, a njegovo uzorkovanje bi zahtevalo ETW sa administratorskim pravima (van opsega profilera).',
      'other-user':
        'Pokrenuo ga je drugi korisnik: njegov dijagnostički port se ne otvara za Baku. Pokrenite ga svojim nalogom.',
      'diagnostics-disabled':
        'Pokrenut sa DOTNET_EnableDiagnostics=0: njegov dijagnostički port je zatvoren. Pokrenite ga ponovo bez te promenljive.',
      container:
        'U kontejneru ili sandboksu: njegov dijagnostički port je u drugom /tmp, a ne u Baku-ovom.',
      'other-tmpdir':
        'Pokrenut sa drugim TMPDIR ({detail}): njegov dijagnostički port je u toj fascikli. Pokrenite Baku sa istim TMPDIR.',
      unreachable:
        'Dijagnostički port nije pronađen: proces se još pokreće, ili je to .NET Core stariji od 3.0.',
    },
  },
  refresh: 'Osveži listu procesa',
  view: 'Prikaz profilera',
  views: { counters: 'Brojači', cpu: 'Procesor', memory: 'Memorija' },
  attaching: 'Povezivanje sa procesom…',
  attachFailed: 'Ovaj proces ne može da se prati',
  ended: 'Proces je završen: poslednje vrednosti ostaju prikazane.',
  climbing: '+{value} MB/min',
  climbingTip:
    'Stalan rast u poslednjem minutu: napravite dva snimka memorije da vidite šta je zadržava.',
  analyse: 'Analiziraj uz AI',
  aiTip:
    'Šalje sažetak (ne ceo profil) asistentu, koji pronalazi odgovorni kod i predlaže ispravku',
  aiOff: 'Uključite AI u Podešavanja › AI da biste analizirali profil',
  counters: {
    'cpu-usage': 'Procesor',
    'working-set': 'Memorija procesa',
    'gc-heap-size': 'Upravljani hip (GC)',
    'alloc-rate': 'Alokacije',
    'time-in-gc': 'Vreme u GC-u',
    'gen-0-gc-count': 'GC generacije 0',
    'gen-1-gc-count': 'GC generacije 1',
    'gen-2-gc-count': 'GC generacije 2',
    'exception-count': 'Izuzeci',
    'threadpool-thread-count': 'Niti bazena',
    'threadpool-queue-length': 'Red bazena niti',
    'monitor-lock-contention-count': 'Sukobi oko brava',
  },
  gpu: {
    process: 'GPU (proces)',
    device: 'GPU (kartica)',
    memory: 'GPU memorija: {value} MB',
    sources: {
      windows: 'Windows „GPU Engine” brojači: opterećenje najzauzetijeg motora procesa',
      nvidia: 'nvidia-smi: opterećenje cele kartice (i memorija procesa ako računa na njoj)',
      amd: 'amdgpu (gpu_busy_percent): opterećenje cele kartice',
      macos: 'ioreg (IOAccelerator): opterećenje celog GPU-a',
    },
  },
  metrics: {
    title: 'Metrike (.NET 8 ili noviji)',
    add: 'Dodaj meter (System.Diagnostics.Metrics)',
    remove: 'Ukloni {name}',
    hint: 'Dodajte meter da biste pratili njegove instrumente: trajanje HTTP zahteva po ruti (Microsoft.AspNetCore.Hosting), Kestrel veze, HttpClient pozive, EF Core upite…',
    waiting: 'Čeka se merenje: meter objavljuje tek kada ga aplikacija koristi.',
    p95: 'p95',
  },
  cpu: {
    record: 'Snimaj',
    stop: 'Zaustavi',
    recordJs: 'Profiliši {name}',
    recordJsTip:
      'Snima CPU profil JavaScript sesije koja se debaguje (Node ili stranica), sa njenim source mapama',
    recordingJs: 'Snimanje {name}: {seconds} s',
    recording: 'Snimanje: {seconds} s, {samples} uzoraka',
    summary: 'Snimljeno {seconds} s, {samples} uzoraka',
    hint: 'Snimajte dok aplikacija radi ono što je sporo (zahtev, obradu): plameni graf pokazuje gde odlazi vreme.',
    failed: 'Profilisanje procesora nije uspelo',
    mode: 'Prikaz profila',
    modes: { flame: 'Plameni graf', tree: 'Stablo poziva', hotspots: 'Vruće tačke' },
  },
  memory: {
    take: 'Napravi snimak',
    snapshots: 'Snimci hipa',
    hint: 'Napravite snimak, koristite aplikaciju, pa napravite drugi: poređenje pokazuje tipove koji rastu (curenje). Svaki snimak pokreće pun GC u procesu.',
    failed: 'Snimak memorije nije uspeo',
    single: '{size} u hipu, {objects} objekata.',
    sampled: 'Veliki hip: brojevi su procene.',
    compared: '{seconds} s između dva snimka: {before} → {after}.',
    suspects: 'Sumnjivi na curenje: {types}.',
    noSuspect: 'Nema sumnjivog rasta.',
    type: 'Tip',
    count: 'Objekti',
    size: 'Veličina',
    countDelta: 'Δ objekata',
    sizeDelta: 'Δ veličine',
  },
  flame: {
    all: 'Sve',
    total: 'Ukupno',
    self: 'Sopstveno',
    calls: 'Pozivi',
    samples: 'Uzorci',
    errors: 'Greške',
    name: 'Metoda',
    expand: 'Proširi',
    collapse: 'Skupi',
  },
  errors: {
    processNotFound: 'Proces {subject} više ne postoji.',
    attachFailed:
      'Ovaj proces nije dostupan: završen, pokrenuo ga je drugi korisnik, .NET Framework, ili DOTNET_EnableDiagnostics=0.',
    unsupportedRuntime: 'Ovaj .NET runtime ne može da se profiliše (.NET Core 3.0 ili noviji).',
    gcdumpFailed: 'Snimak hipa nije uspeo.',
    counterSessionBusy: 'Drugi alat već prati brojače ovog procesa.',
    other: 'Profilisanje nije uspelo ({subject}).',
  },
};
