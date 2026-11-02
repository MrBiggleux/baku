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
  network: 'Network error ({subject}).',
  timeout: '{subject} is not responding (timeout).',
  'update-failed': 'The update failed ({subject}).',
  'update-checksum':
    'The downloaded file ({subject}) does not match the published one: it was not installed.',
  'update-signature': 'The update’s signature is missing or invalid ({subject}).',
  'dotnet-sdk-missing': '.NET SDK not found ({subject}).',
  'dotnet-host-missing': 'Baku’s .NET host was not found: {subject}.',
  'dotnet-host-failed': 'The .NET host failed ({subject}).',
  bare: {
    'not-found': 'File or folder not found.',
    'permission-denied': 'Access denied by the system.',
    'invalid-data': 'Unreadable content (encoding or format).',
    cancelled: 'Operation cancelled.',
    io: 'Read or write error.',
    internal: 'Internal error.',
    network: 'Network error.',
    timeout: 'The server is not responding (timeout).',
    'update-failed': 'The update failed.',
    'update-checksum':
      'The downloaded file does not match the published one: it was not installed.',
    'update-signature': 'The update’s signature is missing or invalid: it was not installed.',
    'dotnet-sdk-missing':
      '.NET SDK not found: install the .NET 8 SDK or newer for MSBuild evaluation.',
    'dotnet-host-missing': 'Baku’s .NET host is missing from the installation.',
    'dotnet-host-failed': 'Baku’s .NET host failed.',
  },
};
