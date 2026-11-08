// Documents of compiled assemblies (issue #78, ADR 0015): go to definition, implementation or
// peek on a symbol of a framework or NuGet assembly opens the C# that Roslyn LS decompiled (or
// its metadata view, or the source embedded in the PDB), and SourceLink can bring the original
// source. These documents live outside the workspace, read-only:
//
// - their location is `decompiled:<absolute path>` (`/` separators): a file of Roslyn's
//   `MetadataAsSource` folder of the temporary directory, or of Baku's SourceLink cache. Every
//   other location of the UI stays relative to the workspace (lib/locations.ts);
// - the editor reads them with `backend.decompiled.read` (the engine refuses any other path),
//   never saves them, and attaches them to the C# server by their absolute path, so that hover,
//   go to definition, find usages and the outline work inside them;
// - they are not revealed in the explorer, not watched, and not restored with the session
//   (Roslyn's folder is emptied when its server stops).

/** Prefix of the locations of documents of assemblies. */
export const DECOMPILED_PREFIX = 'decompiled:';

/** A location of a document of an assembly (`decompiled:/tmp/MetadataAsSource/…/Console.cs`). */
export const isDecompiled = (location: string) => location.startsWith(DECOMPILED_PREFIX);

/** Location of an absolute path (Windows separators turned into `/`). */
export const decompiledLocation = (path: string) =>
  `${DECOMPILED_PREFIX}${path.replace(/\\/g, '/')}`;

/** Absolute path of a `decompiled:` location (the engine accepts `/` on Windows too). */
export const decompiledPath = (location: string) => location.slice(DECOMPILED_PREFIX.length);

/** An absolute path the C# server answered in its `MetadataAsSource` folder. */
export const isMetadataPath = (path: string) => /[\\/]MetadataAsSource[\\/]/i.test(path);

/** Where the text of a document of an assembly comes from (`baku_core::lsp::decompiled`). */
export type OriginKind = 'decompiled' | 'metadata' | 'embedded' | 'source-link';

/** Header of a document of an assembly: assembly, version, file, decompiler, first type. */
export interface DocumentOrigin {
  kind?: OriginKind;
  /** `System.Console`. */
  assembly?: string;
  /** `8.0.0.0`. */
  version?: string;
  /** Path of the assembly file. */
  file?: string;
  /** `ICSharpCode.Decompiler 9.1.0.7988`. */
  decompiler?: string;
  /** Metadata name of its first type (`System.Collections.Generic.List`1`). */
  typeName?: string;
  /** Address of a SourceLink document. */
  url?: string;
  /** A source of the symbols Baku generated for its assembly: the debugger stops in it. */
  debuggable?: boolean;
}

/** A read-only document of an assembly, as the engine reads it. */
export interface ExternalDocument {
  text: string;
  origin: DocumentOrigin;
}

/** A source file of a type, as the PDB names it, with its SourceLink address. */
export interface SourceDocument {
  /** Path at build time. */
  name: string;
  url?: string;
  /** Host of the address. */
  host?: string;
  /** A well-known source host (the only ones Baku downloads from). */
  allowed: boolean;
}

/** Source files of a type, from the PDB of its assembly; the most likely one first. */
export interface SourceDocuments {
  /** `embedded`, or the path of the PDB. */
  pdb: string;
  documents: SourceDocument[];
}

/** Engine side of the documents of assemblies (`decompiled.rs`, demo `demoDecompiled.ts`). */
export interface DecompiledBackend {
  /** Text and origin of a document of an assembly (absolute path). */
  read(path: string): Promise<ExternalDocument>;
  /** Source files of a type and their SourceLink addresses, from the PDB (no network). */
  sourceLinkDocuments(
    tabId: string,
    root: string,
    origin: Required<Pick<DocumentOrigin, 'assembly' | 'file' | 'typeName'>>,
  ): Promise<SourceDocuments>;
  /** Downloads (or finds in the cache) an original source; answers the cached file's path. */
  sourceLinkFetch(url: string, name: string, origin: DocumentOrigin): Promise<string>;
  /** Go to definition into assemblies shows decompiled C# (off: signatures only). */
  setDecompiledSources(on: boolean): Promise<void>;
}

/** File name of an assembly path (`/x/System.Console.dll` → `System.Console.dll`). */
export const assemblyFileName = (origin: DocumentOrigin) =>
  origin.file?.split(/[\\/]/).pop() || (origin.assembly ? `${origin.assembly}.dll` : '');

/** The 1-based line and column of the declaration of a type in a source (`class Guard`). */
export function declarationOf(text: string, typeName?: string): { line: number; column: number } {
  const name = typeName?.split('.').pop()?.split('`')[0];
  if (!name) return { line: 1, column: 1 };
  const found = new RegExp(
    `\\b(?:class|struct|interface|enum|record|delegate\\s+[^(;=]*?)\\s+(${name})\\b`,
  ).exec(text);
  if (!found) return { line: 1, column: 1 };
  const at = found.index + found[0].lastIndexOf(found[1]);
  const before = text.slice(0, at);
  const line = before.split('\n').length;
  return { line, column: at - before.lastIndexOf('\n') };
}
