import type { Messages } from '../../index';

/** Settings › Prerequisites: the tools Baku and the projects need. */
export const prerequisites: Messages['prerequisites'] = {
  intro:
    'Alati koji su Baku-u i vašim projektima potrebni na ovom računaru. Prvo su oni koje koristi otvoreni radni prostor.',
  check: 'Proveri ponovo',
  checking: 'Provera…',
  needed: 'potrebno ovom projektu',
  states: { ok: 'instalirano', old: 'previše stara verzija', missing: 'nedostaje' },
  minimum: 'potrebna verzija {version} ili novija',
  bundled: 'instalira se sa {name}',
  sdks: 'Instalirani SDK-ovi: {versions}',
  install: 'Instaliraj',
  update: 'Ažuriraj',
  copy: 'Kopiraj komandu',
  copied: 'Komanda je kopirana: nalepite je u terminal (potrebna administratorska prava)',
  docs: 'Dokumentacija za {name}',
  channel: 'Instalacija: {name}',
  installed: '{name} je instaliran',
  downloaded: 'Alati koje Baku preuzima',
  downloadedHint:
    'Jezički serveri i debageri: Baku ih sam preuzima i proverava pri prvoj upotrebi.',
  toolInstalled: 'preuzeto',
  toolLater: 'preuzima se pri prvoj upotrebi ({size})',
  planned: 'Rust i C/C++',
  plannedHint:
    'Cargo i CMake projekti u panelu Zadaci, rust-analyzer i clangd sa računara za editor (ADR 0021). Debagovanje (CodeLLDB) dolazi sledeće.',
  purpose: {
    dotnet:
      'Build, pokretanje i otklanjanje grešaka .NET projekata; C# scratch-evi, Entity Framework, šabloni',
    node: 'JavaScript i TypeScript projekti (Angular, React, AngularJS), veb jezički serveri',
    npm: 'Skripte i zavisnosti npm projekata',
    pnpm: 'Projekti čije zavisnosti vodi pnpm (pnpm-lock.yaml)',
    yarn: 'Projekti čije zavisnosti vodi Yarn (yarn.lock)',
    git: 'Istorija, stanje datoteka i predaja Gitsune-u',
    'dotnet-t4': 'Generisanje T4 šablona (.tt) pri čuvanju i pre izgradnje',
    'dotnet-ef': 'Migracije i ažuriranje baze (Entity Framework menadžer)',
    docker: 'Kontejneri i baze podataka .NET Aspire aplikacija',
    'arduino-cli': 'Provera i otpremanje Arduino skica (instalira Baku)',
    'iis-express': 'Pokretanje klasičnih ASP.NET aplikacija (MVC 5, Web Forms)',
    cargo: 'Rust projekti: izgradnja, testovi, pokretanje (cargo)',
    cmake: 'C/C++ CMake projekti: konfiguracija, izgradnja, testovi',
    cpp: 'C/C++ kompajler: Clang, GCC ili MSVC',
    'rust-analyzer': 'Rust dopuna, navigacija i dijagnostika (rustup komponenta)',
    clangd: 'C/C++ dopuna, navigacija i dijagnostika (LLVM)',
    wsl: 'Pokretanje projekata u Linux distribuciji na Windows-u',
  },
};
