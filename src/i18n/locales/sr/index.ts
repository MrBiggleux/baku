import type { Messages } from '../../index';
import { common } from './common';
import { dock } from './dock';
import { editor } from './editor';
import { errors } from './errors';
import { explorer } from './explorer';
import { settings } from './settings';
import { shell } from './shell';
import { ui } from './ui';

export const sr: Messages = {
  common,
  dock,
  editor,
  errors,
  explorer,
  settings,
  shell,
  ui,
};
