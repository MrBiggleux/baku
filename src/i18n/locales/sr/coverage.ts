import type { Messages } from '../../index';

export const coverage: Messages['coverage'] = {
  noWorkspace: 'Otvorite rešenje ili fasciklu da biste merili pokrivenost njenih testova.',
  running: 'Pokretanje testova sa pokrivenošću…',
  empty: 'Još nema pokrivenosti.',
  emptyHint:
    'Pokrenite testove sa pokrivenošću: iz panela Testovi, sočivom „Pokrivenost” nekog testa ili dugmetom iznad.',
  noMatch: 'Nijedan fajl ne odgovara filteru.',
  filter: 'Filtriraj fajlove',
  runAll: 'Pokreni sve testove sa pokrivenošću',
  runWith: 'Pokreni sa pokrivenošću',
  showInEditor: 'Prikaži pokrivenost u editoru',
  hideInEditor: 'Sakrij pokrivenost u editoru',
  clear: 'Obriši pokrivenost',
  openFile: 'Otvori fajl',
  firstUncovered: 'Idi na prvu nepokrivenu liniju',
  goToLine: 'Idi na liniju {line}',
  columns: {
    file: 'Fajl',
    lines: 'Linije',
    branches: 'Grane',
    uncovered: 'Nepokrivene',
    uncoveredLines: 'Linije koje se nikad ne izvršavaju',
  },
  summary: {
    lines: 'Linije: {percent} ({covered} / {total})',
    branches: 'Grane: {percent} ({covered} / {total})',
  },
  download: 'Preuzimanje alata {tool}…',
  downloadProgress: 'Preuzimanje alata {tool}: {percent} %',
  hover: {
    covered: {
      one: 'Pokrivena: {count} prolaz',
      few: 'Pokrivena: {count} prolaza',
      other: 'Pokrivena: {count} prolaza',
    },
    coveredBranches: {
      one: 'Pokrivena: {count} prolaz, {total} od {total} grana',
      few: 'Pokrivena: {count} prolaza, {total} od {total} grana',
      other: 'Pokrivena: {count} prolaza, {total} od {total} grana',
    },
    partial: {
      one: 'Delimično pokrivena: {covered} od {total} grana, {count} prolaz',
      few: 'Delimično pokrivena: {covered} od {total} grana, {count} prolaza',
      other: 'Delimično pokrivena: {covered} od {total} grana, {count} prolaza',
    },
    uncovered: 'Nikad izvršena',
  },
  diff: {
    toggle: 'Pokrivenost linija izmenjenih na grani',
    changed: 'Pokrivene izmenjene linije',
    uncoveredLines: 'Izmenjene linije koje se nikad ne izvršavaju',
    lines: '{covered} / {total}',
    summary: 'Izmenjene linije: {percent} pokriveno ({covered} / {total}, u odnosu na {base})',
    nothing: 'Nijedna merena linija nije izmenjena u odnosu na {base}.',
    none: 'Pokrivenost ne meri nijedan izmenjeni fajl.',
    noRepository: 'Ovaj radni prostor nije u Git repozitorijumu.',
    failed: 'Nije moguće pročitati linije izmenjene na grani',
  },
  export: {
    menu: 'Izvezi',
    cobertura: 'Izvezi kao Cobertura (XML)',
    html: 'Izvezi HTML rezime',
    saved: 'Pokrivenost je izvezena',
    failed: 'Nije moguće izvesti pokrivenost',
  },
  terms: {
    title: 'Microsoft.Testing.Extensions.CodeCoverage',
    message:
      'Ovaj projekat referencira Microsoft.Testing.Extensions.CodeCoverage: Baku ga koristi za pokrivenost, bez preuzimanja i distribucije. Objavljen je pod uslovima licence „Microsoft .NET Library” (nije licenca otvorenog koda): upotreba za projektovanje, razvoj i testiranje vaših aplikacija, i prikupljanje podataka od strane Microsofta (delimično može da se isključi). Nastaviti?',
    accept: 'Nastavi',
  },
  notWithDebug: 'Pokrivenost i debagovanje ne idu zajedno: pokrenite bez debagera.',
  unavailable: {
    vitestProvider:
      'Nema pokrivenosti za {name}: instalirajte @vitest/coverage-v8 (ili @vitest/coverage-istanbul) u projekat.',
    runner:
      'Nema pokrivenosti za {name}: Baku je meri za .NET, Vitest i Jest (još ne za Karma, Playwright ni Angular buildere).',
  },
  readFailed: 'Nije moguće pročitati pokrivenost projekta {name}',
  noReport: 'Nema izveštaja o pokrivenosti za {name}: pogledajte njegov izlaz.',
  html: {
    title: 'Pokrivenost koda: {name}',
    projectTotals: 'Linije: {lines} · Grane: {branches}',
  },
  commands: {
    runAll: 'Pokreni sve testove sa pokrivenošću',
    runFile: 'Pokreni testove trenutnog fajla sa pokrivenošću',
    toggleEditor: 'Prikaži ili sakrij pokrivenost u editoru',
    showPanel: 'Prikaži panel Pokrivenost',
  },
};
