import type { analysisErrors as reference } from '../fr/analysisErrors';

export const analysisErrors: typeof reference = {
  invalidSarif: 'Unreadable SARIF file: {subject}.',
  unexpectedOutput: 'Unexpected output of {subject}.',
  projectNotFound:
    'Project unknown to the server, or not visible to this token: {subject}. Check the project key and the token.',
  taskTimeout: 'The server did not finish processing the analysis {subject} in time.',
};
