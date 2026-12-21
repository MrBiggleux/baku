/** Code coverage (issue #77, ADR 0014): Coverage panel, editor, runs. */
export const coverage = {
  noWorkspace: 'Open a solution or a folder to measure the coverage of its tests.',
  running: 'Running the tests with coverage…',
  empty: 'No coverage yet.',
  emptyHint:
    'Run tests with coverage: from the Tests panel, the "Coverage" lens of a test, or the button above.',
  noMatch: 'No file matches the filter.',
  filter: 'Filter the files',
  runAll: 'Run all tests with coverage',
  runWith: 'Run with coverage',
  showInEditor: 'Show the coverage in the editor',
  hideInEditor: 'Hide the coverage in the editor',
  clear: 'Clear the coverage',
  openFile: 'Open the file',
  firstUncovered: 'Go to the first uncovered line',
  goToLine: 'Go to line {line}',
  columns: {
    file: 'File',
    lines: 'Lines',
    branches: 'Branches',
    uncovered: 'Uncovered',
    uncoveredLines: 'Lines never run',
  },
  summary: {
    lines: 'Lines: {percent} ({covered} / {total})',
    branches: 'Branches: {percent} ({covered} / {total})',
  },
  download: 'Downloading {tool}…',
  downloadProgress: 'Downloading {tool}: {percent} %',
  hover: {
    covered: { one: 'Covered: {count} hit', other: 'Covered: {count} hits' },
    coveredBranches: {
      one: 'Covered: {count} hit, {total} of {total} branches',
      other: 'Covered: {count} hits, {total} of {total} branches',
    },
    partial: {
      one: 'Partly covered: {covered} of {total} branches, {count} hit',
      other: 'Partly covered: {covered} of {total} branches, {count} hits',
    },
    uncovered: 'Never run',
  },
  diff: {
    toggle: 'Coverage of the lines changed on the branch',
    changed: 'Changed lines covered',
    uncoveredLines: 'Changed lines never run',
    lines: '{covered} / {total}',
    summary: 'Changed lines: {percent} covered ({covered} / {total}, against {base})',
    nothing: 'No measured line changed against {base}.',
    none: 'No changed file is measured by the coverage.',
    noRepository: 'This workspace is not in a Git repository.',
    failed: 'Could not read the lines changed on the branch',
  },
  export: {
    menu: 'Export',
    cobertura: 'Export as Cobertura (XML)',
    html: 'Export an HTML summary',
    saved: 'Coverage exported',
    failed: 'Could not export the coverage',
  },
  terms: {
    title: 'Microsoft.Testing.Extensions.CodeCoverage',
    message:
      'This project references Microsoft.Testing.Extensions.CodeCoverage: Baku uses it for the coverage, without downloading or distributing it. It is published under the "Microsoft .NET Library" licence terms (not an open-source licence): use to design, develop and test your applications, and data collection by Microsoft (partly opt-out). Continue?',
    accept: 'Continue',
  },
  notWithDebug: 'Coverage and debugging do not go together: run without the debugger.',
  unavailable: {
    vitestProvider:
      'No coverage for {name}: install @vitest/coverage-v8 (or @vitest/coverage-istanbul) in the project.',
    runner:
      'No coverage for {name}: Baku measures it for .NET, Vitest and Jest (not yet for Karma, Playwright or Angular’s builders).',
  },
  readFailed: 'Could not read the coverage of {name}',
  noReport: 'No coverage report for {name}: see its output.',
  html: {
    title: 'Code coverage: {name}',
    projectTotals: 'Lines: {lines} · Branches: {branches}',
  },
  commands: {
    runAll: 'Run all tests with coverage',
    runFile: 'Run the tests of the current file with coverage',
    toggleEditor: 'Show or hide the coverage in the editor',
    showPanel: 'Show the Coverage panel',
  },
};
