/** Change of a solution's target framework (issue #36): window, commands, notifications. */
export const retarget = {
  title: 'Change target framework',
  menu: 'Change target framework…',
  commands: {
    solution: 'Solution: change target framework…',
    project: 'Project: change target framework…',
  },
  propertiesLink: 'Change the framework of several projects…',
  target: 'Target framework',
  families: {
    net: '.NET',
    netstandard: '.NET Standard',
    netfx: '.NET Framework',
    other: 'Other',
  },
  sdkOf: 'SDK {version}',
  sdkMissing: 'no SDK',
  mode: {
    label: 'How it applies to the projects',
    upgrade: 'Same family',
    upgradeTip:
      'Replaces the frameworks of the target’s family (net8.0 → net10.0) and keeps the others (netstandard2.0)',
    replace: 'Replace',
    replaceTip: 'Keeps the target only',
    add: 'Add',
    addTip: 'Adds the target to the project’s frameworks (multi-targeting)',
  },
  projects: 'Projects',
  loading: 'Reading the projects…',
  loadFailed: 'Could not read the projects',
  checking: 'Checking the packages…',
  checkFailed: 'Could not check the packages: {error}',
  becomes: 'becomes',
  shared: {
    one: 'shared with {count} project',
    other: 'shared with {count} projects',
  },
  status: {
    unchanged: 'Already on {target}',
    otherFamily: 'No framework of the family of {target}',
    legacyConversion:
      'Project without SDK (.NET Framework): moving it to {target} means converting it to an SDK-style project, a separate step this tool does not take.',
    legacyMulti: 'A project without SDK has one framework: choose “Replace”.',
    conflict:
      'Defined in the same place as a project that would get other frameworks: change it by hand.',
    error: 'Unreadable project: {error}',
  },
  problems: {
    expression: 'Computed value ({raw}): change it by hand',
    conditioned: 'Conditioned definition ({condition}): change it by hand',
    'not-defined': 'Framework defined nowhere in the workspace',
    sdk: 'Framework set by the SDK',
    global: 'Framework passed as a global property',
    'not-netfx': 'Project without SDK that does not target .NET Framework',
  },
  notes: {
    langDefault: 'Default C# version: {from} → {to}',
    langPinned: 'LangVersion {version} is kept (default with this framework: C# {defaultVersion})',
    nullable: 'Nullable is enabled: this framework lacks the nullable attributes (warnings likely)',
    packagesConfig:
      'packages.config follows the framework; packages whose files change are marked for reinstallation',
    wf3: 'Windows Workflow Foundation 3: System.Workflow.* is obsolete on .NET Framework 4.x but still there (compiler warnings only)',
  },
  packages: {
    incompatible: 'No files for {frameworks}',
    fallback: 'Only .NET Framework files for {frameworks} (NU1701)',
    condition: 'Referenced only for {frameworks}, which goes',
    unknown: 'Compatibility unknown (package not restored)',
    update: 'Update to {version}',
    aligned: 'Align on {version}',
    noUpdate: 'no compatible version',
    reinstall: 'to reinstall',
    central: 'central version',
  },
  sdk: {
    noSdk:
      'No installed .NET SDK builds .NET {required} (newest: {newest}): install the .NET {required} SDK or newer.',
    noSdkAtAll: 'No .NET SDK installed: .NET {required} needs the .NET {required} SDK or newer.',
    globalJson:
      'global.json pins SDK {pinned} (rollForward: {rollForward}): .NET {required} needs SDK {required} or newer.',
    update: 'Move global.json to SDK {version}',
  },
  summary: {
    none: 'No project to change',
    projects: { one: '{count} project', other: '{count} projects' },
    files: { one: '{count} file changed', other: '{count} files changed' },
    problems: {
      one: '{count} package without files for the target',
      other: '{count} packages without files for the target',
    },
  },
  apply: 'Move to {target}',
  applied: {
    one: '{target}: {count} project changed',
    other: '{target}: {count} projects changed',
  },
  written: { one: '{count} file written.', other: '{count} files written.' },
  reinstall: {
    one: '{count} package to reinstall (packages.config): {packages}',
    other: '{count} packages to reinstall (packages.config): {packages}',
  },
  legacyLeft: {
    one: '{count} project without SDK (.NET Framework) is left as it is: converting it to an SDK-style project is a separate step.',
    other:
      '{count} projects without SDK (.NET Framework) are left as they are: converting them to SDK-style projects is a separate step.',
  },
  failed: 'The framework was not changed: the files are as they were',
};
