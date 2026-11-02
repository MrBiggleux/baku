import { describe, expect, it } from 'vitest';
import { currentProject } from './solutionEdit';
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

describe('solution helpers', () => {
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
