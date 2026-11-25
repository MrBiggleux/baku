import type { Messages } from '../../index';

/** Assembly explorer (ADR 0015): assemblies, their types and members, decompiled to C# or IL. */
export const assemblies: Messages['assemblies'] = {
  group: 'Decompilation',
  command: 'Decompilation: open the assembly explorer',
  openCommand: 'Decompilation: open an assembly…',
  open: 'Open an assembly…',
  outputs: 'Add the workspace’s build outputs',
  noOutputs: 'No build output found: build the solution, then try again.',
  filter: 'Filter the types',
  language: 'Language of the decompiled code',
  languages: { csharp: 'C#', il: 'IL' },
  empty: 'No assembly',
  emptyHint:
    'Open a .NET .dll or .exe (.NET Framework too), or add the solution’s build outputs: their types and members decompile to C# or IL, read-only.',
  loading: 'Reading…',
  noMatch: 'No type or member matches the filter.',
  searching: 'Searching the members…',
  globalNamespace: '(global namespace)',
  tree: 'Assemblies, types and members',
  menu: {
    saveProject: 'Save as a project…',
    symbols: 'Generate debugging symbols',
    removeSymbols: 'Remove debugging symbols',
    decompile: 'Decompile to C#',
    il: 'Show the IL',
    reload: 'Read the assembly again',
    remove: 'Remove from the list',
    copyName: 'Copy the full name',
    copyPath: 'Copy the path',
    references: 'References: {list}',
  },
  explorerMenu: 'Open in the assembly explorer',
  copied: 'Copied',
  notice:
    'Baku decompiles this assembly with ICSharpCode.Decompiler, on your machine. The licence of a third-party assembly may forbid decompiling it: you are responsible for having the right to. This message is shown once.',
  saving: 'Decompiling {name} as a project…',
  saved: '{name} decompiled as a project',
  openProject: 'Open the project',
  saveFailed: '{name} cannot be saved as a project',
  loadFailed: 'The assembly cannot be read',
  decompileFailed: 'Decompilation failed',
  symbols: {
    badge: 'Debugging symbols generated: the debugger stops in its decompiled code',
    generating: 'Generating the debugging symbols of {name}…',
    generated: 'Debugging symbols of {name} generated ({count} files)',
    generatedDetail:
      'Debug sessions started from now on stop at breakpoints set in its decompiled code. PDB: {pdb}',
    removed: 'Debugging symbols of {name} removed',
    failed: 'Cannot generate the debugging symbols of {name}',
    removeFailed: 'Cannot remove the debugging symbols of {name}',
    errors: {
      noDebugDirectory:
        '{detail} names no PDB (no CodeView entry): the debugger would not look for symbols.',
      symbolsExist:
        'A PDB of the build is already there ({detail}): Baku does not replace it. It already gives the symbols; its original source opens through SourceLink when the PDB names it.',
      notWritable:
        'The assembly’s folder is read-only ({detail}): the PDB must be written next to it, the only place the debugger looks for it.',
    },
    hint: 'To stop in this code, generate its assembly’s debugging symbols: assembly explorer › right-click the assembly › Generate debugging symbols.',
  },
  errors: {
    folderNotEmpty: 'The folder chosen is not empty ({detail}): choose an empty or new folder.',
    notAnAssembly: 'This file is not a .NET assembly ({detail}).',
    typeNotFound: 'The type {detail} is no longer in the assembly: read it again.',
    memberNotFound: 'This member is no longer in the assembly: read it again.',
    decompileFailed: 'ICSharpCode.Decompiler could not decompile {detail}.',
    other: 'Decompiler error ({detail}).',
  },
  kinds: {
    class: 'class',
    'static-class': 'static class',
    record: 'record',
    struct: 'struct',
    'record-struct': 'record struct',
    interface: 'interface',
    enum: 'enum',
    delegate: 'delegate',
  },
};
