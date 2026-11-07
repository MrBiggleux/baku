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
  noMatch: 'No type matches the filter.',
  globalNamespace: '(global namespace)',
  tree: 'Assemblies, types and members',
  menu: {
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
  loadFailed: 'The assembly cannot be read',
  decompileFailed: 'Decompilation failed',
  errors: {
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
