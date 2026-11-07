import type { Messages } from '../../index';

/** Sass and Less sheets compiled from compilerconfig.json (Web Compiler), lib/styles.ts. */
export const styles: Messages['styles'] = {
  group: 'Styles',
  compileAll: 'Styles: compile all Sass and Less sheets',
  add: 'Add to the style compilation',
  addCommand: 'Styles: add the sheet to the compilation',
  channel: 'Styles: {file}',
  none: 'No sheet to compile',
  noneHint:
    'Add a .scss, .sass or .less sheet to the compilation (explorer menu): Baku writes Web Compiler’s compilerconfig.json.',
  compiled: { one: '{count} sheet compiled', other: '{count} sheets compiled' },
  added: '{file} added to {config}',
  addFailed: 'The compilerconfig.json could not be written',
};
