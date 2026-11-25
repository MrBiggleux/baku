import { describe, expect, it } from 'vitest';
import { buildOrder, canDependOn, dependsOn, type OrderedProject } from './buildOrder';

const project = (
  path: string,
  references: string[] = [],
  dependencies: string[] = [],
): OrderedProject => ({ path, name: path.split('/').pop()!, references, dependencies });

// App references Core; Tests references App; Tools is set (in the solution) after Data.
const PROJECTS = [
  project('src/App/App.csproj', ['src/Core/Core.csproj']),
  project('tests/Tests/Tests.csproj', ['src/App/App.csproj']),
  project('src/Core/Core.csproj'),
  project('tools/Tools/Tools.csproj', [], ['src/Data/Data.csproj']),
  project('src/Data/Data.csproj'),
];

describe('project dependencies and build order', () => {
  it('builds each project after its references and the dependencies set', () => {
    const { order, cycle } = buildOrder(PROJECTS);
    expect(order.map((p) => p.name)).toEqual([
      'Core.csproj',
      'App.csproj',
      'Tests.csproj',
      'Data.csproj',
      'Tools.csproj',
    ]);
    expect(cycle).toEqual([]);
  });

  it('follows dependencies through references, in any case', () => {
    expect(dependsOn(PROJECTS, 'tests/Tests/Tests.csproj', 'SRC/core/Core.csproj')).toBe(true);
    expect(dependsOn(PROJECTS, 'src/Core/Core.csproj', 'src/App/App.csproj')).toBe(false);
  });

  it('refuses a dependency on itself or one that would make a cycle', () => {
    expect(canDependOn(PROJECTS, 'src/App/App.csproj', 'src/Data/Data.csproj')).toBe(true);
    expect(canDependOn(PROJECTS, 'src/App/App.csproj', 'src/App/App.csproj')).toBe(false);
    // Core is built before App: it cannot be set after Tests (which needs App).
    expect(canDependOn(PROJECTS, 'src/Core/Core.csproj', 'tests/Tests/Tests.csproj')).toBe(false);
  });

  it('leaves out the projects of a cycle written outside Baku', () => {
    const { order, cycle } = buildOrder([
      project('A.csproj', [], ['B.csproj']),
      project('B.csproj', [], ['A.csproj']),
      project('C.csproj'),
    ]);
    expect(order.map((p) => p.path)).toEqual(['C.csproj']);
    expect(cycle.map((p) => p.path)).toEqual(['A.csproj', 'B.csproj']);
  });
});
