import type { Messages } from '../../index';

/** Stack trace analysis: a pasted trace made clickable, explained by the AI. */
export const stack: Messages['stack'] = {
  group: 'Debugging',
  command: 'Analyse a stack trace…',
  title: 'Analyse a stack trace',
  input: 'Stack trace',
  placeholder:
    'Paste an exception and its stack trace here (a production log, a ticket, an e-mail). The build machine’s paths and the frames without a file are found in the workspace.',
  frames: 'Frames of the trace',
  paste: 'Paste the clipboard',
  resolving: 'Searching the workspace…',
  found: {
    one: '{count} frame found in the workspace',
    other: '{count} frames found in the workspace',
  },
  open: 'Open {path}',
  analyse: 'Analyse the trace',
  explain: 'Explain with AI',
};
