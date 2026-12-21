import type { analysisErrors as reference } from '../en/analysisErrors';

export const analysisErrors: typeof reference = {
  invalidSarif: 'Nečitljiv SARIF fajl: {subject}.',
  unexpectedOutput: 'Neočekivan izlaz komande {subject}.',
  projectNotFound:
    'Projekat nije poznat serveru ili nije vidljiv za ovaj token: {subject}. Proverite ključ projekta i token.',
  taskTimeout: 'Server nije na vreme završio obradu analize {subject}.',
};
