import { describe, expect, it } from 'vitest';
import {
  allFolders,
  canMove,
  childFolder,
  containerOf,
  currentProject,
  defaultProjectDir,
  folderNameError,
  languageOption,
  parentFolder,
  projectNameError,
  subfolderNames,
} from './solutionEdit';
import type { SolutionNode } from './types';

const NODES: SolutionNode[] = [
  { type: 'folder', name: 'Solution Items', children: [{ type: 'file', path: 'README.md' }] },
  {
    type: 'folder',
    name: 'src',
    children: [
      { type: 'project', name: 'Api', path: 'src/Api/Api.csproj', kind: 'c-sharp' },
      { type: 'project', name: 'Domain', path: 'src/Domain/Domain.csproj', kind: 'c-sharp' },
      { type: 'folder', name: 'Shared', children: [] },
    ],
  },
  { type: 'project', name: 'web', path: 'web/web.esproj', kind: 'other' },
];

describe('solution editing', () => {
  it('names the folders as the host does', () => {
    expect(allFolders(NODES).map((f) => f.path)).toEqual([
      '/Solution Items/',
      '/src/',
      '/src/Shared/',
    ]);
    expect(childFolder('/src/', ' Data ')).toBe('/src/Data/');
    expect(childFolder('', 'tests')).toBe('/tests/');
    expect(parentFolder('/src/Shared/')).toBe('/src/');
    expect(parentFolder('/src/')).toBe('');
    expect(subfolderNames(NODES, '/src/')).toEqual(['Shared']);
    expect(subfolderNames(NODES, '')).toEqual(['Solution Items', 'src']);
  });

  it('knows where an item can be dropped', () => {
    const api = { type: 'project', path: 'src/Api/Api.csproj' } as const;
    const src = { type: 'folder', path: '/src/' } as const;
    expect(containerOf(NODES, api)).toBe('/src/');
    expect(containerOf(NODES, { type: 'project', path: 'web/web.esproj' })).toBe('');
    expect(canMove(NODES, api, '/src/')).toBe(false);
    expect(canMove(NODES, api, '/src/Shared/')).toBe(true);
    expect(canMove(NODES, api, '')).toBe(true);
    expect(canMove(NODES, api, '/nowhere/')).toBe(false);
    expect(canMove(NODES, src, '/src/Shared/')).toBe(false);
    expect(canMove(NODES, src, '/src/')).toBe(false);
    expect(canMove(NODES, src, '/Solution Items/')).toBe(true);
    expect(canMove(NODES, { type: 'folder', path: '/src/Shared/' }, '')).toBe(true);
  });

  it('checks the names of folders and projects', () => {
    expect(folderNameError('', [])).toBe('empty');
    expect(folderNameError('a/b', [])).toBe('chars');
    expect(folderNameError('SRC', ['src'])).toBe('exists');
    expect(folderNameError('Src', ['src'], 'src')).toBeNull();
    expect(projectNameError('Contoso.Billing', ['Api'])).toBeNull();
    expect(projectNameError('1st', [])).toBe('chars');
    expect(projectNameError('api', ['Api'])).toBe('exists');
  });

  it('places a new project next to the projects of its folder', () => {
    expect(defaultProjectDir(NODES, '/src/', 'Billing')).toBe('src/Billing');
    expect(defaultProjectDir(NODES, '/src/Shared/', 'Common')).toBe('src/Shared/Common');
    expect(defaultProjectDir(NODES, '', 'Tool')).toBe('Tool');
    expect(languageOption(['C#', 'F#'], 'F#')).toBe('F#');
    expect(languageOption(['C#', 'F#'], 'C#')).toBeUndefined();
  });

  it('finds the project of the properties command', () => {
    expect(currentProject(NODES, 'p:src/Domain/Domain.csproj', null)).toBe(
      'src/Domain/Domain.csproj',
    );
    expect(currentProject(NODES, 'f:README.md', 'src/Api/Controllers/A.cs')).toBe(
      'src/Api/Api.csproj',
    );
    expect(currentProject(NODES, null, null)).toBe('src/Api/Api.csproj');
    // A JavaScript project has no MSBuild properties.
    expect(currentProject(NODES, 'p:web/web.esproj', 'web/src/main.ts')).toBe('src/Api/Api.csproj');
  });
});
