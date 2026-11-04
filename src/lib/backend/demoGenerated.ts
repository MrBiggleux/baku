/*
 * Demo engine: generated solutions for the benchmarks (scripts/bench.mjs, issue #29, spec §11
 * "100-project solution: explorer visible < 2 s"). `/demo/generated/Generated<N>.sln` opens a
 * solution of N C# projects (1 to 5 000), each with a few files. Never listed in the recents:
 * the benchmark opens it through the saved recents of a fresh profile.
 */
import type { Workspace } from '../types';

export const GENERATED_ROOT = '/demo/generated';

const PATTERN = /^\/demo\/generated\/Generated(\d{1,4})\.sln$/;

const name = (i: number) => `Generated.Project${String(i).padStart(4, '0')}`;

/** The generated solution of a path, and its files; `null` for any other path. */
export function generatedSolution(
  path: string,
): { workspace: Workspace; files: { path: string }[] } | null {
  const match = PATTERN.exec(path);
  const count = match ? Math.min(Number(match[1]), 5000) : 0;
  if (!count) return null;
  const projects = Array.from({ length: count }, (_, i) => name(i));
  return {
    workspace: {
      kind: 'sln',
      name: `Generated${count}`,
      path,
      root: GENERATED_ROOT,
      attached: [],
      solution: {
        configurations: ['Debug|Any CPU', 'Release|Any CPU'],
        nodes: projects.map((project) => ({
          type: 'project' as const,
          name: project,
          path: `src/${project}/${project}.csproj`,
          kind: 'c-sharp' as const,
        })),
      },
    },
    files: projects.flatMap((project) =>
      [`${project}.csproj`, 'Program.cs', 'Services/OrderService.cs', 'appsettings.json'].map(
        (file) => ({ path: `src/${project}/${file}` }),
      ),
    ),
  };
}
