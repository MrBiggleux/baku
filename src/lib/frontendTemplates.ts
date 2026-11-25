// Front-end projects in the "New project" window, next to the .NET templates: React with Vite
// (TypeScript or JavaScript), created by `npm create vite@latest`, then its dependencies
// installed, and added to the solution through a JavaScript project file (`.esproj`, as Visual
// Studio does) so that it shows among the projects. Pure and tested (frontendTemplates.test.ts).
import type { ProcessSpec, ProjectTemplate } from './types';

/** `vite:<create-vite template>`: never the short name of a .NET template. */
export const FRONTEND_TEMPLATES: ProjectTemplate[] = [
  {
    name: 'React + TypeScript (Vite)',
    shortName: 'vite:react-ts',
    languages: ['TypeScript'],
    tags: ['Web', 'React', 'SPA'],
  },
  {
    name: 'React (Vite)',
    shortName: 'vite:react',
    languages: ['JavaScript'],
    tags: ['Web', 'React', 'SPA'],
  },
  {
    name: 'React + TypeScript + SWC (Vite)',
    shortName: 'vite:react-swc-ts',
    languages: ['TypeScript'],
    tags: ['Web', 'React', 'SPA'],
  },
];

export const isFrontendTemplate = (shortName: string) => shortName.startsWith('vite:');

/** `npm create vite@latest <directory> -- --template <template>`, from the workspace root. */
export function createViteSpec(template: string, directory: string, root: string): ProcessSpec {
  return {
    program: 'npm',
    args: ['create', 'vite@latest', directory, '--', '--template', template.replace(/^vite:/, '')],
    cwd: root,
    env: { FORCE_COLOR: '1', npm_config_yes: 'true' },
    profile: 'npm',
  };
}

/** The JavaScript project file of the solution (Visual Studio's JavaScript SDK). */
export function esprojText(): string {
  return `<Project Sdk="Microsoft.VisualStudio.JavaScript.Sdk/1.0.2191419">
  <PropertyGroup>
    <StartupCommand>npm run dev</StartupCommand>
    <JavaScriptTestFramework>Vitest</JavaScriptTestFramework>
    <ShouldRunBuildScript>false</ShouldRunBuildScript>
    <BuildOutputFolder>$(MSBuildProjectDirectory)\\dist</BuildOutputFolder>
  </PropertyGroup>
</Project>
`;
}
