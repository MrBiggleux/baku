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
  'already-exists': '“{subject}” already exists.',
  'invalid-name': 'Name refused by the system: “{subject}”.',
  'into-itself': 'A folder cannot go into itself: {subject}.',
  'trash-failed': 'System trash unavailable ({subject}).',
  'dotnet-sdk-missing': '.NET SDK not found ({subject}).',
  'dotnet-host-missing': 'Baku’s .NET host was not found: {subject}.',
  'dotnet-host-failed': 'The .NET host failed ({subject}).',
  'dotnet-runtime-missing':
    'The C# language server needs the .NET {subject} runtime or newer: install the .NET 10 SDK (dotnet.microsoft.com).',
  'tool-checksum':
    'The downloaded file of {subject} does not match the expected version: it was not installed.',
  'tool-unavailable': '{subject} is not available for this system.',
  'lsp-failed': 'The {subject} language server failed.',
  'node-missing':
    'The TypeScript / JavaScript server needs Node.js {subject} or newer: install it (nodejs.org), then restart the server.',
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
    'already-exists': 'A file or folder of that name already exists.',
    'invalid-name': 'Name refused by the system.',
    'into-itself': 'A folder cannot go into itself.',
    'trash-failed': 'System trash unavailable.',
    'dotnet-sdk-missing':
      '.NET SDK not found: install the .NET 8 SDK or newer for MSBuild evaluation.',
    'dotnet-host-missing': 'Baku’s .NET host is missing from the installation.',
    'dotnet-host-failed': 'Baku’s .NET host failed.',
    'dotnet-runtime-missing':
      'The C# language server needs a newer .NET runtime: install the .NET 10 SDK.',
    'tool-checksum':
      'The downloaded file does not match the expected version: it was not installed.',
    'tool-unavailable': 'Tool not available for this system.',
    'lsp-failed': 'The language server failed.',
    'node-missing': 'Node.js not found or too old: install the LTS version (nodejs.org).',
  },
};
