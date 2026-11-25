import type { Messages } from '../../index';

/** Sass and Less sheets compiled from compilerconfig.json (Web Compiler), lib/styles.ts. */
export const styles: Messages['styles'] = {
  group: 'Stilovi',
  compileAll: 'Stilovi: kompajliraj sve Sass i Less listove',
  add: 'Dodaj u kompajliranje stilova',
  addCommand: 'Stilovi: dodaj list u kompajliranje',
  channel: 'Stilovi: {file}',
  none: 'Nema listova za kompajliranje',
  noneHint:
    'Dodajte .scss, .sass ili .less list u kompajliranje (meni istraživača): Baku piše compilerconfig.json za Web Compiler.',
  compiled: {
    one: '{count} list kompajliran',
    few: '{count} lista kompajlirana',
    other: '{count} listova kompajlirano',
  },
  added: '{file} dodat u {config}',
  addFailed: 'compilerconfig.json nije mogao da se upiše',
};
