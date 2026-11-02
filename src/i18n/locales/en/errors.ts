import type { Messages } from '../../index';

export const errors: Messages['errors'] = {
  unknown: 'Unexpected error ({subject}).',
  withDetail: '{message} ({detail})',
  'not-found': 'Not found: {subject}.',
  'permission-denied': 'Access denied: {subject}.',
  'invalid-data': 'Unreadable content: {subject}.',
  cancelled: 'Operation cancelled ({subject}).',
  io: 'Cannot read or write: {subject}.',
  internal: 'Internal error ({subject}).',
  'outside-workspace': 'Path outside the workspace: {subject}.',
  'too-large': 'File too large for the editor: {subject}.',
  bare: {
    'not-found': 'File or folder not found.',
    'permission-denied': 'Access denied by the system.',
    'invalid-data': 'Unreadable content (encoding or format).',
    cancelled: 'Operation cancelled.',
    io: 'Read or write error.',
    internal: 'Internal error.',
    'outside-workspace': 'Path outside the workspace.',
    'too-large': 'File too large for the editor.',
  },
};
