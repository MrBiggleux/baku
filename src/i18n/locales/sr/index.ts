import type { Messages } from '../../index';
import { common } from './common';
import { dock } from './dock';
import { errors } from './errors';
import { explorer } from './explorer';
import { help } from './help';
import { search } from './search';
import { settings } from './settings';
import { shell } from './shell';
import { ui } from './ui';

export const sr: Messages = {
  common,
  dock,
  errors,
  explorer,
  help,
  search,
  settings,
  shell,
  ui,
};
