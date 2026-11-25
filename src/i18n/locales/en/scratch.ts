import type { Messages } from '../../index';

/** C# scratches (LINQPad-like) and the SQL console: the Scratch panel. */
export const scratch: Messages['scratch'] = {
  title: 'Scratch',
  group: 'Scratch',
  commands: {
    newCsharp: 'Scratch: new C# scratch',
    newSql: 'Scratch: new SQL query',
    show: 'Scratch: show the results',
  },
  noWorkspace: 'Open a folder or a solution to write scratches.',
  empty: 'No scratch open',
  emptyHint:
    'A C# scratch runs with the types, packages and DbContext of a project of the solution; .Dump() shows a value as a grid. A SQL query goes through the project’s connection.',
  newCsharp: 'New C# scratch',
  newSql: 'New SQL query',
  project: 'Project of the scratch',
  noProject: 'No project (.NET alone)',
  context: 'DbContext',
  noContext: 'No DbContext',
  connection: 'Connection',
  contextConnection: 'Connection of the DbContext',
  run: 'Run',
  runTip: 'Run the scratch (Ctrl+Enter in the editor: the selection only, if any)',
  stop: 'Stop',
  restart: 'Build and restart',
  restartTip:
    'Builds the project again, then restarts the scratch (after a change of the solution’s code)',
  clear: 'Clear the results',
  status: {
    idle: 'Ready. Ctrl+Enter runs the scratch.',
    building: 'Building the project…',
    starting: 'Starting the scratch…',
    running: 'Running… {seconds}',
    done: 'Done in {ms} ms (compiled in {compile} ms)',
    failed: 'Stopped by an exception after {ms} ms',
    compileErrors: { one: '{count} compile error', other: '{count} compile errors' },
    sql: {
      one: '{sets} result in {ms} ms · {database}',
      other: '{sets} results in {ms} ms · {database}',
    },
  },
  items: { one: '{count} item', other: '{count} items' },
  more: 'the next ones are not shown',
  sql: 'Generated SQL',
  copySql: 'Copy the SQL',
  copyGrid: 'Copy the grid (for a spreadsheet)',
  copied: 'Copied',
  line: 'Line {line}, col. {column}:',
  recordsAffected: { one: '{count} row affected', other: '{count} rows affected' },
  contextError: 'The DbContexts could not be read: {error}',
};
