import type { Messages } from '../../index';

export const coverageErrors: Pick<Messages['errors'], 'invalidReport' | 'unknownFormat'> = {
  invalidReport: 'Rapport de couverture illisible : {subject}.',
  unknownFormat:
    'Format de rapport de couverture inconnu : {subject} (Cobertura, OpenCover, LCOV ou Istanbul attendu).',
};
