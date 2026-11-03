import type { Messages } from '../../index';

export const references: Messages['references'] = {
  commands: {
    project: 'Project: add project reference…',
    assembly: 'Project: add assembly reference…',
  },
  menu: {
    add: 'Add reference',
    nuget: 'Add NuGet package…',
    project: 'Add project reference…',
    assembly: 'Add assembly / file reference…',
    remove: 'Remove reference',
    imported: 'Defined in an imported file (Directory.Build.props…): remove it from that file.',
  },
  project: {
    title: 'Add project reference',
    intro: 'Projects of the solution that {name} can reference ({frameworks}).',
    filter: 'Filter projects',
    none: 'No other project in the solution.',
    noMatch: 'No project matches the filter.',
    referenced: 'Already referenced',
    cycle: 'Circular dependency: {chain}',
    framework: 'None of its frameworks suits {framework}',
    pending: 'MSBuild evaluation in progress: target frameworks will be checked by the build.',
    add: { one: 'Add {count} reference', other: 'Add {count} references' },
  },
  assembly: {
    title: 'Add assembly reference',
    intro: 'Files referenced by {name}, with a path relative to the project (HintPath).',
    path: 'File (.dll, .exe, .winmd)',
    placeholder: 'lib/Vendor.Pricing.dll',
    browse: 'Browse…',
    addToList: 'Add to the list',
    list: 'To reference',
    empty: 'Choose an assembly of the repository (suggestions) or browse the disk.',
    removeFromList: 'Remove {name} from the list',
    invalid: 'Only .dll, .exe and .winmd files can be referenced.',
    com: 'COM references of classic projects are shown and removed here; to add one, use Visual Studio.',
    add: { one: 'Add {count} reference', other: 'Add {count} references' },
  },
  confirmRemove: {
    title: 'Remove the reference to {name}?',
    message: '{project} will no longer reference {name}. No file is deleted.',
    confirm: 'Remove',
  },
  added: {
    one: '{count} reference added to {project}',
    other: '{count} references added to {project}',
  },
  removed: 'Reference to {name} removed from {project}',
  failed: {
    add: 'Could not add the reference to {project}',
    remove: 'Could not remove the reference from {project}',
  },
};
