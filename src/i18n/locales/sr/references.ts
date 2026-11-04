import type { Messages } from '../../index';

export const references: Messages['references'] = {
  commands: {
    project: 'Projekat: dodaj referencu na projekat…',
    assembly: 'Projekat: dodaj referencu na asemblij…',
  },
  menu: {
    add: 'Dodaj referencu',
    nuget: 'Dodaj NuGet paket…',
    project: 'Dodaj referencu na projekat…',
    assembly: 'Dodaj referencu na asemblij ili fajl…',
    remove: 'Ukloni referencu',
    imported: 'Definisana u uvezenom fajlu (Directory.Build.props…): uklonite je iz tog fajla.',
  },
  project: {
    title: 'Dodaj referencu na projekat',
    intro: 'Projekti rešenja na koje {name} može da referencira ({frameworks}).',
    filter: 'Filtriraj projekte',
    none: 'Nema drugih projekata u rešenju.',
    noMatch: 'Nijedan projekat ne odgovara filteru.',
    referenced: 'Već referenciran',
    cycle: 'Kružna zavisnost: {chain}',
    framework: 'Nijedan njegov frejmvork ne odgovara za {framework}',
    pending: 'MSBuild evaluacija je u toku: ciljni frejmvorci biće provereni pri izgradnji.',
    add: {
      one: 'Dodaj {count} referencu',
      few: 'Dodaj {count} reference',
      other: 'Dodaj {count} referenci',
    },
  },
  assembly: {
    title: 'Dodaj referencu na asemblij',
    intro:
      'Fajlovi koje {name} referencira, sa putanjom relativnom u odnosu na projekat (HintPath).',
    path: 'Fajl (.dll, .exe, .winmd)',
    placeholder: 'lib/Dobavljac.Cene.dll',
    browse: 'Pregledaj…',
    addToList: 'Dodaj na listu',
    list: 'Za referenciranje',
    empty: 'Izaberite asemblij iz repozitorijuma (predlozi) ili pregledajte disk.',
    removeFromList: 'Ukloni {name} sa liste',
    invalid: 'Mogu se referencirati samo .dll, .exe i .winmd fajlovi.',
    com: 'COM reference klasičnih projekata ovde se prikazuju i uklanjaju; da biste dodali novu, koristite Visual Studio.',
    add: {
      one: 'Dodaj {count} referencu',
      few: 'Dodaj {count} reference',
      other: 'Dodaj {count} referenci',
    },
  },
  confirmRemove: {
    title: 'Ukloniti referencu na {name}?',
    message: '{project} više neće referencirati {name}. Nijedan fajl se ne briše.',
    confirm: 'Ukloni',
  },
  added: {
    one: '{count} referenca dodata u {project}',
    few: '{count} reference dodate u {project}',
    other: '{count} referenci dodato u {project}',
  },
  removed: 'Referenca na {name} uklonjena iz {project}',
  failed: {
    add: 'Nije moguće dodati referencu u {project}',
    remove: 'Nije moguće ukloniti referencu iz {project}',
  },
};
