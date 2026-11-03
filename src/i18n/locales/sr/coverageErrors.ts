import type { Messages } from '../../index';

export const coverageErrors: Pick<Messages['errors'], 'invalidReport' | 'unknownFormat'> = {
  invalidReport: 'Nečitljiv izveštaj o pokrivenosti: {subject}.',
  unknownFormat:
    'Nepoznat format izveštaja o pokrivenosti: {subject} (očekuje se Cobertura, OpenCover, LCOV ili Istanbul).',
};
