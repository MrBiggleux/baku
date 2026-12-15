import type { Messages } from '../../index';

export const outline: Messages['outline'] = {
  tree: 'Simboli fajla {name}',
  filter: 'Filtriraj simbole',
  filterPlaceholder: 'Filtriraj…',
  sort: 'Redosled simbola',
  sorts: {
    position: 'Po položaju',
    name: 'Po imenu',
    kind: 'Po vrsti',
  },
  follow: 'Prati kursor',
  expandAll: 'Raširi sve',
  collapseAll: 'Skupi sve',
  count: { one: '{count} simbol', few: '{count} simbola', other: '{count} simbola' },
  sources: {
    lsp: 'jezički server',
    markdown: 'naslovi',
    json: 'JSON struktura',
    xml: 'XML struktura',
    text: 'naslovi teksta',
  },
  truncated: 'Veoma veliki fajl: prikazan je samo deo njegove strukture.',
  noDocument: 'Nijedan dokument nije otvoren',
  noDocumentHint:
    'Struktura prikazuje simbole aktivnog dokumenta: klase i članove (C#, TypeScript, Angular), Markdown naslove, JSON ključeve, XML elemente i naslove teksta ili beleške.',
  waiting: 'Još nema simbola za {name}',
  waitingHint:
    'Simboli dolaze od jezičkog servera (pri pokretanju, čim pročita projekat), iz naslova Markdown dokumenta iz strukture JSON ili XML fajla ili iz naslova teksta ili beleške.',
  empty: 'Nema simbola u {name}',
  emptyText: 'Nema naslova u {name}',
  emptyTextHint:
    'Naslovi su: Markdown redovi sa # ili redovi podvučeni sa === ili ---, i, posle praznog reda, redovi [sekcija], numerisani redovi (1. ili 2.1), redovi velikim slovima ili kratki redovi koji se završavaju sa „:”.',
  noMatch: 'Nijedan simbol ne odgovara filteru „{filter}”',
};
