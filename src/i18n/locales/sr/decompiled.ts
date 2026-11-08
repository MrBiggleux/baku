import type { Messages } from '../../index';

export const decompiled: Messages['decompiled'] = {
  badge: {
    decompiled: 'dekompajlirano',
    metadata: 'metapodaci',
    embedded: 'izvor',
    'source-link': 'izvor',
  },
  badgeTip: 'Dokument asemblija, samo za čitanje',
  banner: {
    decompiled: 'Dekompajlirano iz {assembly} pomoću {decompiler}, samo za čitanje.',
    metadata: 'Metapodaci asemblija {assembly}: samo potpisi, samo za čitanje.',
    embedded: 'Izvorni kod asemblija {assembly}, ugrađen u njegov PDB, samo za čitanje.',
    'source-link':
      'Izvorni kod asemblija {assembly}, preuzet sa {host} (SourceLink), samo za čitanje.',
  },
  debuggable:
    'Simboli za otklanjanje grešaka koje je generisao Baku: tačke prekida postavljene ovde zaustavljaju debager.',
  unknownAssembly: 'asemblija',
  decompiler: 'Roslynovog dekompajlera',
  original: 'Izvorni kod',
  originalTip:
    'Otvori izvorni kod, preuzet iz repozitorijuma koji navodi PDB asemblija (SourceLink)',
  looking: 'Čitanje PDB-a…',
  downloading: 'Preuzimanje fajla {name}…',
  failed: 'Izvorni kod nije dostupan',
  notice: {
    title: 'Dekompajlirani kod',
    message:
      'Definicija je u kompajliranom asembliju: Baku prikazuje C# koji jezički server iz njega dekompajlira (ICSharpCode.Decompiler). Licenca asemblija treće strane može da zabrani dekompajliranje: vi ste odgovorni da imate to pravo. Ova poruka se prikazuje samo jednom; Podešavanja › Jezici i fajlovi isključuju dekompajlirane izvore.',
    confirm: 'Prikaži dekompajlirani kod',
  },
  ask: {
    title: 'Preuzeti izvorni kod?',
    message:
      'Baku će preuzeti {name} sa {host}, repozitorijuma koji navodi PDB asemblija {assembly}:\n{url}\nNišta drugo se ne šalje; fajl se čuva u kešu.',
    confirm: 'Preuzmi',
    always: 'Uvek preuzimaj sa poznatih hostova izvornog koda, bez pitanja',
  },
  settings: {
    decompiled: 'Dekompajlirani izvori',
    decompiledDesc:
      'Idi na definiciju tipa iz asemblija (framework, NuGet paket) otvara C# koji Roslyn iz njega dekompajlira, samo za čitanje. Isključeno: samo potpisi (metapodaci).',
    sourceLink: 'Preuzimaj izvorni kod bez pitanja (SourceLink)',
    sourceLinkDesc:
      'Dugme „Izvorni kod” dekompajliranog dokumenta preuzima fajl iz repozitorijuma koji navodi PDB (samo GitHub, GitLab, Bitbucket, Azure DevOps i Codeberg). Isključeno: Baku pita svaki put.',
  },
};
