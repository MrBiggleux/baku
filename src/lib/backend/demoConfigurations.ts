// The configuration manager in the demo engine: each demo solution's build types, platforms and
// project mappings, kept in memory and changed as the workspace host changes them
// (lib/configurations.ts); the solution's list of configurations follows (status bar).
import { allProjects } from '../solutionEdit';
import { applyOperations, solutionConfigurationsOf, splitConfiguration } from '../configurations';
import type { ConfigurationOperation, SolutionConfigurations } from '../types';
import { demoSolution } from './demoProjects';
import { demoFilesChanged } from './demoWatch';

const views = new Map<string, SolutionConfigurations>();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function viewOf(solutionPath: string): SolutionConfigurations {
  const known = views.get(solutionPath);
  if (known) return known;
  const workspace = demoSolution(solutionPath);
  const pairs = workspace.solution.configurations.map(splitConfiguration);
  const buildTypes = [...new Set(pairs.map(([b]) => b))];
  const platforms = [...new Set(pairs.map(([, p]) => p))];
  const view: SolutionConfigurations = {
    buildTypes,
    platforms,
    projects: allProjects(workspace.solution.nodes)
      .map((project) => ({
        path: project.path,
        name: project.name,
        buildTypes: ['Debug', 'Release'],
        platforms: ['AnyCPU'],
        cells: buildTypes.flatMap((buildType) =>
          platforms.map((platform) => ({
            buildType,
            platform,
            projectBuildType: buildType,
            projectPlatform: platform,
            // A test project is not deployed, a tool is not built in Release (as solutions do).
            build: !(buildType === 'Release' && /\.Tools?\b/.test(project.name)),
            deploy: false,
          })),
        ),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
  views.set(solutionPath, view);
  return view;
}

export async function read(solutionPath: string): Promise<SolutionConfigurations> {
  await sleep(150);
  return viewOf(solutionPath);
}

export async function edit(
  solutionPath: string,
  operations: ConfigurationOperation[],
): Promise<SolutionConfigurations> {
  await sleep(250);
  const view = applyOperations(viewOf(solutionPath), operations);
  views.set(solutionPath, view);
  const workspace = demoSolution(solutionPath);
  workspace.solution.configurations = solutionConfigurationsOf(view);
  demoFilesChanged(workspace.root, [workspace.path.slice(workspace.root.length + 1)]);
  return view;
}
