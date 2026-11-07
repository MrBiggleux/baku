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
  noMatch: 'Nijedan tip ne odgovara filteru.',
  globalNamespace: '(globalni imenski prostor)',
  tree: 'Sklopovi, tipovi i članovi',
  menu: {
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
  loadFailed: 'Sklop ne može da se pročita',
  decompileFailed: 'Dekompilacija nije uspela',
  errors: {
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
