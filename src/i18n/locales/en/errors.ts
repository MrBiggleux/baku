import { aiErrors } from './aiErrors';
import { analysisErrors } from './analysisErrors';
import { connectorErrors } from './connectorErrors';
import { coverageErrors } from './coverageErrors';

export const errors = {
  // Coded errors of the Bestiaire kit's connectors (issue #49), camelCase codes.
  ...connectorErrors,
  // Coded errors of the kit's analyses (issue #52), camelCase codes.
  ...analysisErrors,
  // Coded errors of the kit's AI layer (issue #58), camelCase codes.
  ...aiErrors,
  // Coded errors of the kit's coverage readers (issue #77), camelCase codes.
  ...coverageErrors,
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
  'workspace-untrusted':
    'Restricted mode: Baku does not run the code of {subject} until you trust this folder.',
  'too-large': 'File too large for the editor: {subject}.',
  'already-exists': '“{subject}” already exists.',
  'invalid-name': 'Name refused by the system: “{subject}”.',
  'into-itself': 'A folder cannot go into itself: {subject}.',
  'git-local-changes':
    'Local changes would be overwritten by checking out {subject}: commit or stash them in Gitsune.',
  'changed-on-disk': 'The file changed since the preview: {subject}.',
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
    'The TypeScript / JavaScript server and the JavaScript debugger need Node.js {subject} or newer: install it (nodejs.org), then restart the server or the debugging.',
  'debug-failed': 'The debugger failed ({subject}).',
  'dotnet-command-failed': 'The command {subject} failed.',
  'browser-missing':
    '{subject} was not found on this machine: install it, or give its executable (CHROME_PATH or EDGE_PATH variable, or the configuration’s “Browser”).',
  'netfx-not-debuggable':
    '{subject} is a .NET Framework process: netcoredbg only debugs .NET (CoreCLR). Debug it with Visual Studio, or target .NET 8 or newer.',
  // Boards of the Arduino ecosystem (ADR 0019).
  'arduino-cli-missing': 'Arduino CLI is not installed yet: install it from the title bar.',
  'arduino-cli-failed': 'The Arduino CLI command “{subject}” failed.',
  'arduino-board-missing':
    'No board is chosen for the sketch {subject}: choose one in the title bar for code assistance.',
  'arduino-core-missing':
    'The core {subject} is not installed: install it (Boards manager) for code assistance.',
  'board-not-debuggable':
    'The board {subject} cannot be debugged: its core has no debugger (AVR boards: Uno, Mega, Nano). Debug a board with a Cortex-M, RISC-V or ESP32 chip and a probe.',
  'chip-unknown':
    'probe-rs does not know the chip of {subject}: set “chip” in the launch configuration (probe-rs chip list).',
  'serial-busy': 'The port {subject} is already open (Arduino IDE, a terminal or another monitor).',
  'serial-failed': 'The serial port {subject} failed.',
  // Rust and C/C++ (ADR 0021).
  'diagnostics-failed': 'Profiling failed ({subject}).',
  'native-tool-missing':
    '{subject} was not found on this machine: install it from Settings › Prerequisites.',
  // Log sources (issue #60).
  'companion-missing':
    'Loginu’s .NET companion was not found ({subject}): install Loginu, or set its path in Settings › Logs.',
  'companion-failed': 'The .NET companion failed ({subject}).',
  'ingest-off': 'The HTTP log reception is off: turn it on in Settings › Logs.',
  // Plugins (issue #53).
  'plugin-invalid': 'Plugin refused: {subject} is not valid.',
  'plugin-incompatible': 'The plugin {subject} needs another version of Baku or of its API.',
  'plugin-denied': 'The plugin is not allowed: {subject}.',
  'plugin-disabled': 'The plugin {subject} is not enabled (or its permissions are not approved).',
  'plugin-failed': 'The plugin {subject} failed or stopped answering.',
  'plugin-error': 'Error of the plugin ({subject}).',
  'format-failed': '{subject} could not format the document.',
  'source-link-missing': 'No original source for {subject}: no PDB, or no SourceLink in it.',
  'source-host-denied': 'Download refused: {subject} is not a well-known source host.',
  'coverage-unavailable': 'No coverage for {subject}.',
  'coverage-target-missing':
    'coverlet.console needs the built test assembly of {subject}: build the project, then run again.',
  'ef-probe-missing': 'The Entity Framework probe is not installed with Baku ({subject}).',
  'ef-not-built': 'Not built: {subject}. Build the startup project, then read the model again.',
  'tests-netfx': 'The tests of {subject} cannot run here.',
  /** Reasons of `tests-netfx` (a legacy .NET Framework project, coded detail). */
  testsNetfx: {
    'not-built':
      'No built assembly of {subject} was found: build the project (Visual Studio’s MSBuild or the compile check), then run again.',
    debug:
      '{subject} is a .NET Framework project: its test host cannot be debugged with netcoredbg (CoreCLR only). Run the tests without the debugger.',
    windows:
      '{subject} is a .NET Framework project: its tests only run on Windows (the .NET Framework test host of Microsoft’s SDK).',
  },
  'ef-unsupported': 'The model of {subject} cannot be read on this system.',
  'ef-probe-failed': 'The Entity Framework probe failed.',
  'ef-tool-missing': 'dotnet-ef is not installed for this workspace.',
  'ef-command-failed': '{subject} failed.',
  'wf3-reader-missing': 'The WF3 workflow reader is not installed with Baku ({subject}).',
  'wf3-read-failed': 'Reading the workflows of {subject} failed.',
  efUnsupported: {
    netfx:
      '{subject} runs on the .NET Framework: its model is read on Windows only. The class diagram shows its entities meanwhile.',
    'no-runtimeconfig':
      '{subject} is not an application: choose an executable startup project (the one that configures the DbContext).',
    'ef6-operation': 'Entity Framework 6 has no such command ({subject}).',
  },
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
    'git-local-changes': 'Local changes would be overwritten.',
    'changed-on-disk': 'The file changed since the preview.',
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
    'debug-failed': 'The debugger failed.',
    'dotnet-command-failed': 'A dotnet command failed.',
    'browser-missing': 'Browser not found: install Chrome or Edge.',
    'netfx-not-debuggable': '.NET Framework processes cannot be debugged by netcoredbg.',
    // Boards of the Arduino ecosystem (ADR 0019).
    'arduino-cli-missing': 'Arduino CLI is not installed yet.',
    'arduino-cli-failed': 'An Arduino CLI command failed.',
    'arduino-board-missing': 'No board is chosen for this sketch.',
    'arduino-core-missing': 'The board’s core is not installed.',
    'board-not-debuggable': 'This board cannot be debugged.',
    'chip-unknown': 'probe-rs does not know this board’s chip.',
    'serial-busy': 'The serial port is already open in another program.',
    'serial-failed': 'The serial port failed.',
    'diagnostics-failed': 'Profiling failed.',
    'native-tool-missing': 'Rust or C/C++ tool not found: see Settings › Prerequisites.',
    // Log sources (issue #60).
    'companion-missing': 'Loginu’s .NET companion was not found.',
    'companion-failed': 'The .NET companion failed.',
    'ingest-off': 'The HTTP log reception is off.',
    // Plugins (issue #53).
    'plugin-invalid': 'Plugin refused: invalid manifest or package.',
    'plugin-incompatible': 'The plugin needs another version of Baku or of its API.',
    'plugin-denied': 'The plugin does not have this permission.',
    'plugin-disabled': 'The plugin is not enabled.',
    'plugin-failed': 'The plugin failed or stopped answering.',
    'plugin-error': 'Error of the plugin.',
    'format-failed': 'The formatter could not format the document.',
    'source-link-missing': 'No original source: no PDB, or no SourceLink in it.',
    'source-host-denied': 'Download refused: not a well-known source host.',
    'coverage-unavailable': 'No coverage for this project.',
    'coverage-target-missing': 'The built test assembly was not found.',
    'ef-probe-missing': 'The Entity Framework probe is not installed with Baku.',
    'ef-not-built': 'The startup project is not built.',
    'tests-netfx': 'These tests cannot run here.',
    'ef-unsupported': 'The model cannot be read on this system.',
    'ef-probe-failed': 'The Entity Framework probe failed.',
    'ef-tool-missing': 'dotnet-ef is not installed for this workspace.',
    'ef-command-failed': 'The Entity Framework command failed.',
    'wf3-reader-missing': 'The WF3 workflow reader is not installed with Baku.',
    'wf3-read-failed': 'Reading the workflows failed.',
  },
};
