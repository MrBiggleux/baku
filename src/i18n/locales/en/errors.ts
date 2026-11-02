import type { Messages } from '../../index';

export const errors: Messages['errors'] = {
  unknown: 'Unexpected error ({subject}).',
  withDetail: '{message} ({detail})',
  'not-found': 'Not found: {subject}.',
  'permission-denied': 'Access denied: {subject}.',
  'invalid-data': 'Unreadable content: {subject}.',
  cancelled: 'Operation cancelled ({subject}).',
  'invalid-pattern': 'Invalid search pattern: {subject}.',
  io: 'Cannot read or write: {subject}.',
  internal: 'Internal error ({subject}).',
  bare: {
    'not-found': 'File or folder not found.',
    'permission-denied': 'Access denied by the system.',
    'invalid-data': 'Unreadable content (encoding or format).',
    cancelled: 'Operation cancelled.',
    'invalid-pattern': 'Invalid search pattern.',
    io: 'Read or write error.',
    internal: 'Internal error.',
  },
};
