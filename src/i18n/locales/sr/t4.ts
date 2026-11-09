import type { Messages } from '../../index';

/** T4 text templates (lib/t4.ts, editor/t4.ts, store/t4.ts). */
export const t4: Messages['t4'] = {
  group: 'T4',
  transform: 'T4: transformiši ovaj šablon',
  transformAll: 'T4: transformiši sve šablone',
  runTool: 'Pokreni prilagođeni alat (T4)',
  channel: 'T4: {file}',
  transformed: {
    one: '{count} šablon transformisan',
    few: '{count} šablona transformisana',
    other: '{count} šablona transformisano',
  },
  failed: 'Transformacija {file} nije uspela',
  none: 'Nema T4 šablona u ovom radnom prostoru',
  toolMissing:
    'dotnet-t4 nije pronađen: instalirajte ga iz Podešavanja › Preduslovi (dotnet tool install --global dotnet-t4).',
  installTool: 'Otvori preduslove',
  keptOutput: 'T4 šablon nije uspeo: {file} se prevodi onakav kakav je poslednji put generisan.',
  buildStopped: 'Izgradnja zaustavljena: T4 šablon nije uspeo',
  directives: {
    template: 'Opcije šablona: jezik koda, pristup hostu (Host), debagovanje, osnovna klasa.',
    parameter: 'Parametar koji pozivalac prosleđuje šablonu (Session ili -p name=value).',
    output: 'Ekstenzija i kodiranje generisanog fajla.',
    assembly: 'Asembli koji koristi kod šablona (ime, putanja ili $(TargetPath)).',
    import: 'Imenski prostor uvezen u kod šablona (kao using).',
    include: 'Fajl uključen na ovom mestu (.ttinclude): tekst i blokovi.',
  },
  attributes: {
    language: 'Jezik blokova koda: C# (podrazumevano) ili VB.',
    hostspecific: 'true: svojstvo Host je dostupno (Host.ResolvePath…).',
    debug: 'true: čuva međufajlove za debagovanje.',
    inherits: 'Osnovna klasa generisane klase.',
    extension: 'Ekstenzija generisanog fajla (podrazumevano .cs).',
    encoding: 'Kodiranje generisanog fajla.',
    name: 'Ime asemblija ili parametra.',
    namespace: 'Imenski prostor za uvoz.',
    file: 'Putanja fajla za uključivanje, relativno u odnosu na šablon.',
    once: 'true: fajl se uključuje samo jednom.',
    type: '.NET tip parametra.',
    visibility: 'Vidljivost generisane klase (šabloni za izvršavanje).',
    linePragmas: 'false: bez #line direktiva u generisanom kodu.',
    culture: 'Kultura konverzija u tekst.',
    compilerOptions: 'Opcije prosleđene kompajleru.',
  },
  snippets: {
    header: 'Zaglavlje C# šablona',
    block: 'Kontrolni blok',
    expression: 'Blok izraza',
    feature: 'Blok funkcionalnosti klase',
    foreach: 'foreach petlja oko teksta',
  },
  problems: {
    unclosed: 'Nezatvoren blok: nedostaje #>.',
    nested: 'Blok ne može da sadrži drugi blok: nedostaje #> pre <#.',
    unknownDirective: 'Nepoznata direktiva: {subject}.',
    unknownAttribute: 'Nepoznat atribut: {subject}.',
    afterFeature:
      'Kontrolni blok ne može da sledi blok funkcionalnosti klase (<#+): premestite funkcije na kraj.',
    missingAttribute: 'Nedostaje obavezan atribut: {subject}.',
  },
};
