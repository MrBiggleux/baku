import { ai } from './ai';
import type { assist as editorAssist } from './assist';
import { aspire } from './aspire';
import { boards } from './boards';
import { build } from './build';
import { common } from './common';
import { coverage } from './coverage';
import { debug } from './debug';
import { decompiled } from './decompiled';
import { devices } from './devices';
import { devtools } from './devtools';
import { diagrams } from './diagrams';
import { dock } from './dock';
import { dotnet } from './dotnet';
import { ef } from './ef';
import { editor } from './editor';
import { errors } from './errors';
import { explorer } from './explorer';
import { git } from './git';
import { groups } from './groups';
import { help } from './help';
import { imports } from './imports';
import { languages } from './languages';
import { logs } from './logs';
import { npm } from './npm';
import { nuget } from './nuget';
import { netfx } from './netfx';
import { compare } from './compare';
import { notes } from './notes';
import { outline } from './outline';
import { output } from './output';
import { patterns } from './patterns';
import { plugins } from './plugins';
import { references } from './references';
import { regex } from './regex';
import { resx } from './resx';
import { prerequisites } from './prerequisites';
import { preview } from './preview';
import { retarget } from './retarget';
import { scratch } from './scratch';
import { search } from './search';
import { seasons } from './seasons';
import { serial } from './serial';
import { stack } from './stack';
import { styles } from './styles';
import { t4 } from './t4';
import { profiler } from './profiler';
import { assemblies } from './assemblies';
import { settings } from './settings';
import { shell } from './shell';
import { tasks } from './tasks';
import { terminal } from './terminal';
import { tests } from './tests';
import { trust } from './trust';
import { ui } from './ui';
import { updates } from './updates';
import { wf3 } from './wf3';

/** Reference of the translations: its type defines the keys (see i18n/index.ts). */
export const en = {
  ai,
  // Typing aids of the editor: texts loaded with the editor (i18n/editorTexts.ts), off the
  // start-up path; the type is the full one.
  assist: {} as typeof editorAssist,
  aspire,
  boards,
  build,
  common,
  coverage,
  debug,
  decompiled,
  devices,
  devtools,
  diagrams,
  dock,
  dotnet,
  ef,
  editor,
  errors,
  explorer,
  git,
  groups,
  help,
  imports,
  languages,
  logs,
  npm,
  nuget,
  netfx,
  notes,
  compare,
  outline,
  output,
  patterns,
  plugins,
  references,
  regex,
  resx,
  prerequisites,
  preview,
  retarget,
  scratch,
  search,
  seasons,
  serial,
  stack,
  styles,
  t4,
  profiler,
  assemblies,
  settings,
  shell,
  tasks,
  terminal,
  tests,
  trust,
  ui,
  updates,
  wf3,
};
