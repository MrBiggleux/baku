import type { Messages } from '../../index';

export const decompiled: Messages['decompiled'] = {
  badge: {
    decompiled: 'decompiled',
    metadata: 'metadata',
    embedded: 'source',
    'source-link': 'source',
  },
  badgeTip: 'Document of an assembly, read-only',
  banner: {
    decompiled: 'Decompiled from {assembly} with {decompiler}, read-only.',
    metadata: 'Metadata of {assembly}: signatures only, read-only.',
    embedded: 'Original source of {assembly}, embedded in its PDB, read-only.',
    'source-link': 'Original source of {assembly}, downloaded from {host} (SourceLink), read-only.',
  },
  unknownAssembly: 'an assembly',
  decompiler: 'Roslyn’s decompiler',
  original: 'Original source',
  originalTip:
    'Open the original source, downloaded from the repository the assembly’s PDB names (SourceLink)',
  looking: 'Reading the PDB…',
  downloading: 'Downloading {name}…',
  failed: 'Original source unavailable',
  notice: {
    title: 'Decompiled code',
    message:
      'The definition is in a compiled assembly: Baku shows the C# the language server decompiles from it (ICSharpCode.Decompiler). The licence of a third-party assembly may forbid decompiling it: you are responsible for having the right to. This message is shown once; Settings › Languages and files turns decompiled sources off.',
    confirm: 'Show decompiled code',
  },
  ask: {
    title: 'Download the original source?',
    message:
      'Baku will download {name} from {host}, the repository named by the PDB of {assembly}:\n{url}\nNothing else is sent; the file is kept in a cache.',
    confirm: 'Download',
    always: 'Always download from well-known source hosts, without asking',
  },
  settings: {
    decompiled: 'Decompiled sources',
    decompiledDesc:
      'Go to definition on a type of an assembly (framework, NuGet package) opens the C# Roslyn decompiles from it, read-only. Off: the signatures only (metadata).',
    sourceLink: 'Download original sources without asking (SourceLink)',
    sourceLinkDesc:
      'The “Original source” button of a decompiled document downloads the file from the repository named by the PDB (GitHub, GitLab, Bitbucket, Azure DevOps and Codeberg only). Off, Baku asks each time.',
  },
};
