import type { Messages } from '../../index';

export const outline: Messages['outline'] = {
  tree: 'Symboles de {name}',
  filter: 'Filtrer les symboles',
  filterPlaceholder: 'Filtrer…',
  sort: 'Ordre des symboles',
  sorts: {
    position: 'Par position',
    name: 'Par nom',
    kind: 'Par type',
  },
  follow: 'Suivre le curseur',
  expandAll: 'Tout déplier',
  collapseAll: 'Tout replier',
  count: { one: '{count} symbole', other: '{count} symboles' },
  sources: {
    lsp: 'serveur de langage',
    markdown: 'titres',
    json: 'structure JSON',
    xml: 'structure XML',
    text: 'titres du texte',
  },
  truncated: 'Fichier très volumineux : seule une partie de sa structure est montrée.',
  noDocument: 'Aucun document ouvert',
  noDocumentHint:
    'La structure montre les symboles du document actif : classes et membres (C#, TypeScript, Angular), titres Markdown, clés JSON, éléments XML et titres d’un texte ou d’une note.',
  waiting: 'Pas encore de symboles pour {name}',
  waitingHint:
    'Les symboles viennent du serveur de langage (au démarrage, dès qu’il a lu le projet), des titres d’un document Markdown de la structure d’un fichier JSON ou XML, ou des titres d’un texte ou d’une note.',
  empty: 'Aucun symbole dans {name}',
  emptyText: 'Aucun titre dans {name}',
  emptyTextHint:
    'Sont des titres : les lignes # de Markdown ou soulignées par === ou ---, et, après une ligne vide, les lignes [section], numérotées (1. ou 2.1), en majuscules ou courtes et finies par « : ».',
  noMatch: 'Aucun symbole ne correspond à « {filter} »',
};
