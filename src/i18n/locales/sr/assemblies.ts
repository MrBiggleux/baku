import type { Messages } from '../../index';

/** Assembly explorer (ADR 0015): assemblies, their types and members, decompiled to C# or IL. */
export const assemblies: Messages['assemblies'] = {
  group: 'Dekompilacija',
  command: 'Dekompilacija: otvori istraživač sklopova',
  openCommand: 'Dekompilacija: otvori sklop…',
  open: 'Otvori sklop…',
  outputs: 'Dodaj izlaze izgradnje radnog prostora',
  noOutputs: 'Nije pronađen nijedan izlaz izgradnje: izgradite rešenje, pa pokušajte ponovo.',
  filter: 'Filtriraj tipove',
  language: 'Jezik dekompilovanog koda',
  languages: { csharp: 'C#', il: 'IL' },
  empty: 'Nema sklopova',
  emptyHint:
    'Otvorite .NET .dll ili .exe (i .NET Framework), ili dodajte izlaze izgradnje rešenja: njihovi tipovi i članovi se dekompiluju u C# ili IL, samo za čitanje.',
  loading: 'Čitanje…',
  noMatch: 'Nijedan tip ni član ne odgovara filteru.',
  searching: 'Pretraga članova…',
  globalNamespace: '(globalni imenski prostor)',
  tree: 'Sklopovi, tipovi i članovi',
  menu: {
    saveProject: 'Sačuvaj kao projekat…',
    symbols: 'Generiši simbole za otklanjanje grešaka',
    removeSymbols: 'Ukloni simbole za otklanjanje grešaka',
    decompile: 'Dekompiluj u C#',
    il: 'Prikaži IL',
    reload: 'Ponovo pročitaj sklop',
    remove: 'Ukloni sa liste',
    copyName: 'Kopiraj puno ime',
    copyPath: 'Kopiraj putanju',
    references: 'Reference: {list}',
  },
  explorerMenu: 'Otvori u istraživaču sklopova',
  copied: 'Kopirano',
  notice:
    'Baku dekompiluje ovaj sklop pomoću ICSharpCode.Decompiler, na vašem računaru. Licenca sklopa treće strane može da zabrani njegovu dekompilaciju: vi ste odgovorni da imate to pravo. Ova poruka se prikazuje samo jednom.',
  saving: 'Dekompilovanje {name} u projekat…',
  saved: '{name} dekompilovan u projekat',
  openProject: 'Otvori projekat',
  saveFailed: '{name} ne može da se sačuva kao projekat',
  loadFailed: 'Sklop ne može da se pročita',
  decompileFailed: 'Dekompilacija nije uspela',
  symbols: {
    badge:
      'Simboli za otklanjanje grešaka generisani: debager se zaustavlja u njegovom dekompajliranom kodu',
    generating: 'Generisanje simbola za otklanjanje grešaka za {name}…',
    generated: 'Simboli za otklanjanje grešaka za {name} generisani ({count} datoteka)',
    generatedDetail:
      'Sesije otklanjanja grešaka pokrenute od sada zaustavljaju se na tačkama prekida postavljenim u njegovom dekompajliranom kodu. PDB: {pdb}',
    removed: 'Simboli za otklanjanje grešaka za {name} uklonjeni',
    failed: 'Nije moguće generisati simbole za otklanjanje grešaka za {name}',
    removeFailed: 'Nije moguće ukloniti simbole za otklanjanje grešaka za {name}',
    errors: {
      noDebugDirectory:
        '{detail} ne navodi nijedan PDB (nema CodeView unosa): debager tu ne bi tražio simbole.',
      symbolsExist:
        'PDB iz build-a je već tu ({detail}): Baku ga ne zamenjuje. On već daje simbole; njegov originalni izvor otvara se preko SourceLink-a kada ga PDB navodi.',
      notWritable:
        'Folder sklopa je samo za čitanje ({detail}): PDB mora biti zapisan pored njega, jedino mesto gde ga debager traži.',
    },
    hint: 'Da biste se zaustavili u ovom kodu, generišite simbole za otklanjanje grešaka njegovog sklopa: istraživač sklopova › desni klik na sklop › Generiši simbole za otklanjanje grešaka.',
  },
  errors: {
    folderNotEmpty: 'Izabrana fascikla nije prazna ({detail}): izaberite praznu ili novu fasciklu.',
    notAnAssembly: 'Ovaj fajl nije .NET sklop ({detail}).',
    typeNotFound: 'Tip {detail} više ne postoji u sklopu: pročitajte ga ponovo.',
    memberNotFound: 'Ovaj član više ne postoji u sklopu: pročitajte ga ponovo.',
    decompileFailed: 'ICSharpCode.Decompiler nije mogao da dekompiluje {detail}.',
    other: 'Greška dekompajlera ({detail}).',
  },
  kinds: {
    class: 'klasa',
    'static-class': 'statička klasa',
    record: 'record',
    struct: 'struktura',
    'record-struct': 'record struct',
    interface: 'interfejs',
    enum: 'nabrajanje',
    delegate: 'delegat',
  },
};
