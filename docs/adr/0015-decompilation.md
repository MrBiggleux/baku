# 0015. Decompilation

- Status: **accepted** (2026-11-03, author)
- Specification: §12 (was v2: decompilation)
- Part 2 plan: [section 4.4](../part2-plan.md#44-decompilation); covers **decisions 11 and 12** of
  [section 10](../part2-plan.md#10-open-decisions-all-areas)
- Milestones: P2-M1 (decompiled sources), P2-M8 (assembly explorer, debugger frames)
- Implementation: assembly explorer on 2026-11-07 (see [Implementation](#implementation-of-the-assembly-explorer-2026-11-07))

## Context

Go to definition on a NuGet or framework type ends nowhere today: Baku answers `false` to Roslyn
LS's `navigation.dotnet_navigate_to_decompiled_sources` (`crates/baku-core/src/lsp/roslyn.rs`),
although the server already decompiles (metadata as source, with ICSharpCode.Decompiler). An
assembly explorer and decompiled debugger frames need the decompiler as a library.

## Decision

### MVP through Roslyn LS (decision 11)

- `navigation.dotnet_navigate_to_decompiled_sources` is turned on behind a setting. The returned
  location (a file in Roslyn's `MetadataAsSource` folder) opens as a **read-only document**
  outside the workspace, with a banner "Decompiled from `X.dll` x.y.z"; navigation and find
  usages inside it work as far as Roslyn allows. Embedded sources of a PDB are local and shown.
- A **notice on first use** says that the user is responsible for the right to decompile a
  third-party assembly; then it is a setting.

### SourceLink (decision 12)

`navigation.dotnet_navigate_to_source_link_and_embedded_sources` downloads sources from the
repository named by the PDB (GitHub and others): a network feature, **opt-in**, off by default.

### Next and full

- An **ICSharpCode.Decompiler plugin** in its own `AssemblyLoadContext` (the host is settled by
  P2-M8's first issue, ADR 0012): `decompile/type`, `decompile/member`, `decompile/il`,
  `assembly/tree`, `assembly/search`, `project/save`. Reference resolution reuses the .NET
  Framework reference assemblies Baku already downloads (#37).
- Debugger frames without source (netcoredbg) show the decompiled method, read-only.
- **Breakpoints in decompiled code** need a generated portable PDB and netcoredbg loading it from
  a path Baku chooses: a **spike first**, no promise before it (section 4.4, open decision 3).

## Implementation of the assembly explorer (2026-11-07)

First slice of P2-M8; architecture in
[ARCHITECTURE.md](../ARCHITECTURE.md#assembly-explorer-adr-0015). P2-M8's first issue is settled:
the decompiler lives in the **diagnostics host** (ADR 0012), one per Baku, since an assembly
belongs to no workspace. Differences from the decision above:

- ICSharpCode.Decompiler is a **direct reference** of the host, not a plugin in its own
  `AssemblyLoadContext`: its System.Reflection.Metadata and System.Collections.Immutable 9.0
  requirements are met by the host's newer copies (TraceEvent's), and the CLR loads it only on
  the first decompilation. A plugin context stays the way out if a version conflict appears.
- Methods `assembly/load` (name, version, framework, references, types), `assembly/members`,
  `assembly/decompile` (a type or a member, C# or IL), `assembly/search` (members by name,
  the panel filters the types itself) and `assembly/saveProject` (`WholeProjectDecompiler`,
  into an empty folder; framework references written as plain `<Reference>`).
- The documents reuse the read-only `decompiled:` documents of P2-M1: the host writes Roslyn's
  header (`#region Assembly …`), Baku writes the text into `<app cache>/decompiled` (a folder
  `decompiled.rs` now reads too), so the banner, the badge and SourceLink work the same way.
- References resolve with the decompiler's own `UniversalAssemblyResolver` (the assembly's
  folder, the installed runtimes) and, for a .NET Framework assembly, the reference assemblies
  NuGet restored (`microsoft.netframework.referenceassemblies.net4x`, as the compile check of
  #37 uses): resolved on Linux and macOS too.
- **Decompiled debugger frames**: the debug session keeps netcoredbg's `module` events (id →
  file); a .NET frame without source asks `assembly/frame` with the frame's name
  (`System.Linq.Enumerable.SelectListIterator<int, int>.Fill()`): the host finds the type and
  the method (a lambda's closure or a state machine: the method that holds it), decompiles the
  type and gives the method's line from the syntax tree (`CreateWriterThatSetsLocationsInAST`).
  Overloads are not told apart (netcoredbg writes no parameters): the first one is shown.
- **Breakpoints in decompiled code** (the spike, then the feature, 2026-11-08): see below.

## Breakpoints in decompiled code (2026-11-08)

The spike answered open decision 3. A library built in Release, its PDB deleted: the portable
PDB ICSharpCode.Decompiler writes (`PortablePdbWriter`, sources embedded, one document per
top-level type named `Namespace/Type.cs`) lets netcoredbg 3.2 stop at a line of the decompiled
C#, with the locals, the stack and stepping. What netcoredbg does (read in its `ManagedPart`):

- it opens a PDB **only next to the assembly**, under the file name of the assembly's CodeView
  entry (or embedded in it); there is no symbol search path, so Baku writes the PDB there, and
  an assembly without a CodeView entry, or in a read-only folder, cannot be given symbols;
- it resolves a breakpoint by comparing the PDB's **document name** with the requested path (a
  file name alone also matches); an absolute path of a copy of the sources stays pending.

Hence the design: the host generates the PDB next to the assembly and extracts its sources into
Baku's cache with a manifest; a debug session translates both ways (an extracted file ↔ its
document name), so the UI only knows files, and the explorer opens an assembly with symbols in
those sources, whose lines are the PDB's. A PDB of the build is never replaced or removed
(manifest: path, size, time). Limits, said in the help: symbols generated after a module loaded
are not seen by the running session; optimised code may hide locals; the shared framework is
usually in a read-only folder. Tested end to end (`tests/decompiled_breakpoints.rs`, real host
and netcoredbg).

## Alternatives rejected

- **ICSharpCode.Decompiler directly for the MVP**: the language server already does it; the MVP is
  one switch and a read-only document.
- **ilspycmd** (MIT): one process per request and no tree.
- **Never download SourceLink sources**: they are the original code, better than decompiled
  code, when the user accepts the network call.

## Consequences

- MVP size S. The read-only document type outside the workspace serves later views
  (assembly explorer, decompiled frames).
- No platform limit of its own: the decompiler is managed and decompiles .NET Framework
  assemblies on any OS; the MVP needs Roslyn LS, so a .NET 10 runtime as today.

## Licences

- Roslyn Language Server **5.13.0-1.26514.10** (MIT): already downloaded on first use; its bundled
  ICSharpCode.Decompiler is verified and listed in `licenses.md` as part of it before the MVP.
- ICSharpCode.Decompiler **11.2.0.10050** (MIT, ILSpy; netstandard2.0, depends on
  System.Reflection.Metadata and System.Collections.Immutable 9.0.0, MIT): bundled with the
  diagnostics host (see the implementation above).
- **Excluded**: dnSpy (**GPL-3.0**, copyleft) and JetBrains dotPeek (proprietary). No code from
  either is read or copied.
