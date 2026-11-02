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
  network: 'Network error ({subject}).',
  timeout: '{subject} is not responding (timeout).',
  'update-failed': 'The update failed ({subject}).',
  'update-checksum':
    'The downloaded file ({subject}) does not match the published one: it was not installed.',
  'update-signature': 'The update’s signature is missing or invalid ({subject}).',
  'outside-workspace': 'Path outside the workspace: {subject}.',
  'too-large': 'File too large for the editor: {subject}.',
  bare: {
    'not-found': 'File or folder not found.',
    'permission-denied': 'Access denied by the system.',
    'invalid-data': 'Unreadable content (encoding or format).',
    cancelled: 'Operation cancelled.',
    'invalid-pattern': 'Invalid search pattern.',
    io: 'Read or write error.',
    internal: 'Internal error.',
    network: 'Network error.',
    timeout: 'The server is not responding (timeout).',
    'update-failed': 'The update failed.',
    'update-checksum':
      'The downloaded file does not match the published one: it was not installed.',
    'update-signature': 'The update’s signature is missing or invalid: it was not installed.',
    'outside-workspace': 'Path outside the workspace.',
    'too-large': 'File too large for the editor.',
  },
};
