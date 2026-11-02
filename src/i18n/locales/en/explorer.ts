import type { Messages } from '../../index';

export const explorer: Messages['explorer'] = {
  empty: 'No workspace in this tab.',
  solution: 'Solution',
  files: 'Files',
  showIgnored: 'Show files ignored by Git',
  hideIgnored: 'Hide files ignored by Git',
  collapseAll: 'Collapse all',
  sortByName: 'Sort by name',
  sortedByName: 'Sorted by name (folders, then projects, then items). Click: solution file order.',
  sortedAsFile: 'Solution file order. Click: sort by name.',
  refresh: 'Refresh',
  watchFailed: 'File watching unavailable: refresh the explorer by hand.',
  dependencies: {
    dependencies: 'Dependencies',
    frameworks: 'Frameworks',
    packages: 'Packages',
    projects: 'Projects',
    unavailable: 'MSBuild evaluation unavailable',
  },
  dotnet: {
    msbuild: 'MSBuild {version}',
    sdk: '.NET SDK {version}',
    missing: '.NET SDK not found',
    evaluating: 'MSBuild evaluation…',
    msbuildTip: 'MSBuild {version} of the .NET SDK {sdk}\n{path}',
    sdkTip:
      'Installed .NET SDKs: {sdks}\nMSBuild evaluates the projects when a solution is first opened.',
    missingTip:
      'Install the .NET 8 SDK or newer (dot.net). The explorer stays available, without the MSBuild evaluation (frameworks, packages, references).',
  },
};
