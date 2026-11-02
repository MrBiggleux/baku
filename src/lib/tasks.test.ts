import { describe, expect, it } from 'vitest';
import {
  customSpec,
  formatArgs,
  formatEnv,
  guessProfile,
  joinPath,
  newTaskId,
  parseArgs,
  parseEnv,
  scriptKey,
  scriptSpec,
} from './tasks';
import type { PackageTasks } from './types';

const web: PackageTasks = {
  path: 'src/shop-web/package.json',
  dir: 'src/shop-web',
  name: 'shop-web',
  manager: 'pnpm',
  scripts: [
    { name: 'start', command: 'ng serve' },
    { name: 'typecheck', command: 'tsc -b --noEmit' },
  ],
};

describe('tasks', () => {
  it('builds the command of an npm script in the folder of its package.json', () => {
    expect(scriptSpec('/w', web, 'start')).toEqual({
      program: 'pnpm',
      args: ['run', 'start'],
      cwd: '/w/src/shop-web',
      env: { FORCE_COLOR: '1' },
      profile: 'npm',
    });
    expect(scriptSpec('/w', web, 'typecheck').profile).toBe('tsc');
    expect(scriptKey(web, 'start')).toBe('npm:src/shop-web/package.json:start');
    expect(joinPath('C:\\w\\', '')).toBe('C:\\w\\');
    expect(joinPath('/w/', '/a/b/')).toBe('/w/a/b');
  });

  it('builds the command of a custom task, its profile guessed from the command', () => {
    const task = {
      id: 'db',
      name: 'Database',
      command: ' docker ',
      args: ['compose', 'up'],
      cwd: 'deploy',
      env: { A: '1' },
    };
    expect(customSpec('/w', task)).toEqual({
      program: 'docker',
      args: ['compose', 'up'],
      cwd: '/w/deploy',
      env: { FORCE_COLOR: '1', A: '1' },
      profile: 'raw',
    });
    expect(customSpec('/w', { ...task, profile: 'tsc' }).profile).toBe('tsc');
    expect(guessProfile('C:\\tools\\dotnet.exe build')).toBe('dotnet-build');
    expect(guessProfile('npx tsc -w')).toBe('tsc');
    expect(guessProfile('ng build')).toBe('npm');
  });

  it('reads and writes the arguments and the environment of the editor', () => {
    expect(parseArgs(`compose  up "my db" 'a b' --x="1 2" ""`)).toEqual([
      'compose',
      'up',
      'my db',
      'a b',
      '--x=1 2',
      '',
    ]);
    expect(parseArgs('say "a \\"quote\\""')).toEqual(['say', 'a "quote"']);
    expect(formatArgs(['compose', 'my db', '', 'a"b'])).toBe('compose "my db" "" "a\\"b"');
    expect(parseArgs(formatArgs(['x y', 'a"b']))).toEqual(['x y', 'a"b']);
    expect(parseEnv('A=1\n\n=x\nB = two=2\r\nnothing')).toEqual({ A: '1', B: ' two=2' });
    expect(formatEnv({ A: '1', B: '2' })).toBe('A=1\nB=2');
    expect(newTaskId('Base de données', [])).toBe('base-de-donnees');
    expect(newTaskId('x', [{ id: 'x' }, { id: 'x-2' }] as never)).toBe('x-3');
    expect(newTaskId('!!', [])).toBe('task');
  });
});
