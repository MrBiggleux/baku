import type { Messages } from '../../index';

export const coverageErrors: Pick<Messages['errors'], 'invalidReport' | 'unknownFormat'> = {
  invalidReport: 'Unreadable coverage report: {subject}.',
  unknownFormat:
    'Unknown coverage report format: {subject} (Cobertura, OpenCover, LCOV or Istanbul expected).',
};
