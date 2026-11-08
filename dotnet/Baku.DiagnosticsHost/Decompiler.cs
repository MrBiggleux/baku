using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using ICSharpCode.Decompiler;
using ICSharpCode.Decompiler.CSharp;
using ICSharpCode.Decompiler.CSharp.OutputVisitor;
using ICSharpCode.Decompiler.CSharp.Syntax;
using ICSharpCode.Decompiler.Disassembler;
using ICSharpCode.Decompiler.Metadata;
using ICSharpCode.Decompiler.Output;
using ICSharpCode.Decompiler.TypeSystem;
using Baku.WorkspaceHost.Protocol;

namespace Baku.DiagnosticsHost;

/// <summary>
/// The assembly explorer's decompiler (ADR 0015, P2-M8): ICSharpCode.Decompiler (MIT, ILSpy)
/// reads an assembly's types and members and decompiles a type or a member to C# or to IL.
/// One decompiler per assembly file, kept while the file is unchanged (the last ones used only:
/// each holds its type system and its resolved references). Errors are coded
/// (<c>notAnAssembly</c>, <c>typeNotFound</c>, <c>memberNotFound</c>, <c>decompileFailed</c>),
/// never translated here.
/// </summary>
internal sealed class Decompiler
{
    private const int MaxCached = 8;

    /// <summary>Version shown in the header of a decompiled document (<c>11.2.0.10050</c>).</summary>
    public static string Version { get; } =
        typeof(CSharpDecompiler).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion?.Split('+')[0]
        ?? typeof(CSharpDecompiler).Assembly.GetName().Version?.ToString()
        ?? "?";

    private readonly object gate = new();
    private readonly List<Entry> cache = [];

    private sealed record Entry(string Path, DateTime Written, CSharpDecompiler Decompiler);

    /// <summary>The assembly: name, version, framework, references and all its types.</summary>
    public AssemblyInfo Load(string path)
    {
        var decompiler = For(path);
        var module = decompiler.TypeSystem.MainModule;
        var file = module.MetadataFile;
        var types = module.TypeDefinitions
            .Where(t => !IsCompilerGenerated(t))
            .Select(t => new TypeInfo(
                t.ReflectionName,
                t.Namespace,
                DisplayName(t),
                Kind(t),
                Visibility(t.Accessibility),
                t.DeclaringTypeDefinition?.ReflectionName))
            .OrderBy(t => t.Namespace, StringComparer.Ordinal)
            .ThenBy(t => t.FullName, StringComparer.Ordinal)
            .ToList();
        var references = file.AssemblyReferences
            .Select(r => $"{r.Name}, Version={r.Version}")
            .OrderBy(r => r, StringComparer.OrdinalIgnoreCase)
            .ToList();
        return new AssemblyInfo(
            path,
            module.AssemblyName,
            module.AssemblyVersion.ToString(),
            module.FullAssemblyName,
            file.Metadata.MetadataVersion,
            TargetFramework(file),
            references,
            types);
    }

    /// <summary>Members of a type (nested types apart), in their declaration order.</summary>
    public IReadOnlyList<MemberInfo> Members(string path, string typeName)
    {
        var type = Type(For(path), typeName);
        var ambience = new CSharpAmbience
        {
            ConversionFlags = ConversionFlags.ShowParameterList | ConversionFlags.ShowReturnType
                | ConversionFlags.ShowTypeParameterList | ConversionFlags.ShowParameterModifiers,
        };
        return type.Members
            .Where(m => !m.IsCompilerGenerated() || m.SymbolKind == SymbolKind.Constructor)
            .Where(m => m is not IMethod { IsAccessor: true })
            .Select(m => new MemberInfo(
                MetadataTokens.GetToken(m.MetadataToken),
                m.Name,
                ambience.ConvertSymbol(m),
                MemberKind(m),
                Visibility(m.Accessibility),
                m.IsStatic))
            .ToList();
    }

    /// <summary>
    /// A type (or one of its members, by metadata token) as C# or IL, with a header naming the
    /// assembly, its file and the decompiler (read by Baku's engine for the document's banner).
    /// </summary>
    public string Decompile(string path, string typeName, int? member, string language)
    {
        var decompiler = For(path);
        var type = Type(decompiler, typeName);
        var module = decompiler.TypeSystem.MainModule;
        EntityHandle handle = type.MetadataToken;
        if (member is { } token)
        {
            handle = MetadataTokens.EntityHandle(token);
            if (!type.Members.Any(m => m.MetadataToken == handle))
                throw Error("memberNotFound", $"{typeName} 0x{token:x8}");
        }
        string body;
        try
        {
            body = language == "il" ? Disassemble(module.MetadataFile, handle) : decompiler.DecompileAsString(handle);
        }
        catch (Exception e) when (e is not RpcException and not OperationCanceledException)
        {
            throw Error("decompileFailed", typeName, e.Message);
        }
        // The header of Roslyn's decompiled documents, so that the document's banner reads it.
        return Header(module, path) + body;
    }

    /// <summary>
    /// A debugger frame without source (ADR 0015): its type and method found from the frame's
    /// name as netcoredbg writes it (<c>System.Linq.Enumerable.SelectListIterator&lt;int, int&gt;.Fill()</c>,
    /// <c>Program.&lt;&gt;c.&lt;&lt;Main&gt;$&gt;b__0_0()</c>, <c>Shop.Cart.&lt;Pay&gt;d__4.MoveNext()</c>), the
    /// type decompiled to C#, and the line of the method in it (the lambda or the state machine:
    /// the method that holds it). <c>typeNotFound</c> when no type of the assembly matches.
    /// </summary>
    public FrameDocument Frame(string path, string frame)
    {
        var decompiler = For(path);
        var module = decompiler.TypeSystem.MainModule;
        var segments = FrameSegments(frame);
        if (segments.Count < 2) throw Error("typeNotFound", frame);
        var byPath = new Dictionary<string, ITypeDefinition>(StringComparer.Ordinal);
        foreach (var candidate in module.TypeDefinitions)
            byPath.TryAdd(DisplayPath(candidate), candidate);
        ITypeDefinition? type = null;
        var memberName = segments[^1];
        for (var count = segments.Count - 1; count >= 1 && type is null; count--)
        {
            if (byPath.TryGetValue(string.Join('.', segments.Take(count)), out var found))
            {
                type = found;
                // `Type.Member` and nothing more: the last segment is the member.
                if (count != segments.Count - 1) memberName = segments[count];
            }
        }
        if (type is null) throw Error("typeNotFound", frame);
        // A lambda's closure or an iterator / async state machine: the method of the type that
        // holds it (`<Pay>d__4` → `Pay`, `<<Main>$>b__0_0` → `<Main>$`).
        while (type.Name.StartsWith('<') && type.DeclaringTypeDefinition is { } owner)
        {
            var inner = InnerName(type.Name);
            if (inner.Length > 0) memberName = inner;
            else if (memberName.StartsWith('<')) memberName = InnerName(memberName);
            type = owner;
        }
        var members = type.Members.Where(m => Matches(m, memberName)).ToList();
        // A lambda or a local function of a method (`<<Main>$>b__0_0`, `<Pay>g__Round|4_0`):
        // that method, unless the name is the member's own (`<Main>$`, top-level statements).
        while (members.Count == 0 && memberName.StartsWith('<') && InnerName(memberName) is { Length: > 0 } outer)
        {
            memberName = outer;
            members = type.Members.Where(m => Matches(m, memberName)).ToList();
        }

        string body;
        int? line = null;
        try
        {
            var tree = decompiler.DecompileType(type.FullTypeName);
            using var writer = new StringWriter();
            var tokens = TokenWriter.CreateWriterThatSetsLocationsInAST(writer, "\t");
            tree.AcceptVisitor(new CSharpOutputVisitor(tokens, Formatting));
            body = writer.ToString();
            var declaration = tree.Descendants.OfType<EntityDeclaration>()
                .FirstOrDefault(d => d.GetSymbol() is IMember symbol && members.Any(m => m.MetadataToken == symbol.MetadataToken));
            if (declaration is not null) line = declaration.NameToken.StartLocation.Line;
        }
        catch (Exception e) when (e is not RpcException and not OperationCanceledException)
        {
            throw Error("decompileFailed", type.ReflectionName, e.Message);
        }
        var header = Header(module, path);
        var offset = header.Count(c => c == '\n');
        return new FrameDocument(header + body, type.ReflectionName, members.FirstOrDefault()?.Name, line is { } at ? at + offset : null);
    }

    /// <summary>The decompiler's default C# layout, as <c>DecompileTypeAsString</c> writes it.</summary>
    private static readonly CSharpFormattingOptions Formatting = new DecompilerSettings().CSharpFormattingOptions;

    private static string Header(MetadataModule module, string path) =>
        $"#region Assembly {module.FullAssemblyName}\n// {path}\n// Decompiled with ICSharpCode.Decompiler {Version}\n#endregion\n\n";

    /// <summary><c>A.B&lt;int&gt;.C()</c> → <c>A</c>, <c>B</c>, <c>C</c>: the parameters dropped, generic arguments too.</summary>
    internal static List<string> FrameSegments(string frame)
    {
        var name = frame.Trim();
        // The parameter list (netcoredbg writes `()`), outside any `<…>`.
        var depth = 0;
        for (var i = 0; i < name.Length; i++)
        {
            if (name[i] == '<') depth++;
            else if (name[i] == '>') depth--;
            else if (name[i] == '(' && depth == 0)
            {
                name = name[..i];
                break;
            }
        }
        var segments = new List<string>();
        var start = 0;
        depth = 0;
        for (var i = 0; i <= name.Length; i++)
        {
            if (i < name.Length && name[i] == '<') depth++;
            else if (i < name.Length && name[i] == '>') depth--;
            else if (i == name.Length || name[i] == '.' && depth == 0)
            {
                var segment = name[start..i];
                if (segment.Length > 0) segments.Add(WithoutArguments(segment));
                start = i + 1;
            }
        }
        // `.ctor` and `.cctor` lose their dot when split.
        if (segments.Count >= 2 && segments[^1] is "ctor" or "cctor" && name.Contains($"..{segments[^1]}", StringComparison.Ordinal))
            segments[^1] = "." + segments[^1];
        return segments;
    }

    /// <summary><c>SelectListIterator&lt;int, int&gt;</c> → <c>SelectListIterator</c>; <c>&lt;&gt;c</c> stays.</summary>
    private static string WithoutArguments(string segment)
    {
        if (!segment.EndsWith('>') || segment.StartsWith('<')) return segment;
        var depth = 0;
        for (var i = segment.Length - 1; i >= 0; i--)
        {
            if (segment[i] == '>') depth++;
            else if (segment[i] == '<' && --depth == 0) return segment[..i];
        }
        return segment;
    }

    /// <summary>The name inside the first <c>&lt;…&gt;</c> of a compiler's name (<c>&lt;Pay&gt;d__4</c> → <c>Pay</c>).</summary>
    private static string InnerName(string name)
    {
        var depth = 0;
        for (var i = 0; i < name.Length; i++)
        {
            if (name[i] == '<') depth++;
            else if (name[i] == '>' && --depth == 0) return name[1..i];
        }
        return "";
    }

    /// <summary>Namespace and type names as a frame writes them: <c>System.Linq.Enumerable.SelectListIterator</c>.</summary>
    private static string DisplayPath(ITypeDefinition type)
    {
        var names = new Stack<string>();
        for (var current = type; current is not null; current = current.DeclaringTypeDefinition)
            names.Push(current.Name);
        var chain = string.Join('.', names);
        return string.IsNullOrEmpty(type.Namespace) ? chain : $"{type.Namespace}.{chain}";
    }

    private static bool Matches(IMember member, string name) =>
        member.Name == name
        || member is IProperty property && (property.Getter?.Name == name || property.Setter?.Name == name)
        || member is IEvent e && (e.AddAccessor?.Name == name || e.RemoveAccessor?.Name == name);

    private static string Disassemble(MetadataFile file, EntityHandle handle)
    {
        using var writer = new StringWriter();
        var output = new PlainTextOutput(writer);
        var disassembler = new ReflectionDisassembler(output, CancellationToken.None)
        {
            DetectControlStructure = true,
            ShowSequencePoints = false,
        };
        switch (handle.Kind)
        {
            case HandleKind.TypeDefinition:
                disassembler.DisassembleType(file, (TypeDefinitionHandle)handle);
                break;
            case HandleKind.MethodDefinition:
                disassembler.DisassembleMethod(file, (MethodDefinitionHandle)handle);
                break;
            case HandleKind.PropertyDefinition:
                disassembler.DisassembleProperty(file, (PropertyDefinitionHandle)handle);
                break;
            case HandleKind.FieldDefinition:
                disassembler.DisassembleField(file, (FieldDefinitionHandle)handle);
                break;
            case HandleKind.EventDefinition:
                disassembler.DisassembleEvent(file, (EventDefinitionHandle)handle);
                break;
        }
        return writer.ToString();
    }

    private CSharpDecompiler For(string path)
    {
        if (!File.Exists(path)) throw Error("notAnAssembly", path, "file not found");
        var written = File.GetLastWriteTimeUtc(path);
        lock (gate)
        {
            var found = cache.FindIndex(e => e.Path == path);
            if (found >= 0)
            {
                var entry = cache[found];
                cache.RemoveAt(found);
                if (entry.Written == written)
                {
                    cache.Insert(0, entry);
                    return entry.Decompiler;
                }
            }
        }
        CSharpDecompiler decompiler;
        try
        {
            var file = new ICSharpCode.Decompiler.Metadata.PEFile(path, PEStreamOptions.PrefetchEntireImage);
            var resolver = Resolver(path, file);
            decompiler = new CSharpDecompiler(file, resolver, new DecompilerSettings
            {
                ThrowOnAssemblyResolveErrors = false,
                ShowXmlDocumentation = true,
                RemoveDeadCode = false,
            });
        }
        catch (Exception e) when (e is BadImageFormatException or MetadataFileNotSupportedException or InvalidOperationException)
        {
            throw Error("notAnAssembly", path, e.Message);
        }
        lock (gate)
        {
            cache.Insert(0, new Entry(path, written, decompiler));
            while (cache.Count > MaxCached) cache.RemoveAt(cache.Count - 1);
        }
        return decompiler;
    }

    /// <summary>
    /// The decompiler's resolver for an assembly: its folder and the installed runtimes; for a
    /// .NET Framework assembly, also the reference assemblies NuGet restored
    /// (<c>microsoft.netframework.referenceassemblies.net4x</c>, what Baku's compile check uses):
    /// no GAC on Linux and macOS, and on Windows a machine without the targeting pack.
    /// </summary>
    private static UniversalAssemblyResolver Resolver(string path, MetadataFile file)
    {
        var framework = file.DetectTargetFrameworkId();
        var resolver = new UniversalAssemblyResolver(path, false, framework);
        foreach (var folder in ReferenceAssemblyFolders(framework))
            resolver.AddSearchDirectory(folder);
        return resolver;
    }

    /// <summary><c>.NETFramework,Version=v4.7.2</c> → the restored reference assemblies of that version, else the nearest newer one.</summary>
    internal static IEnumerable<string> ReferenceAssemblyFolders(string framework)
    {
        if (!framework.StartsWith(".NETFramework", StringComparison.Ordinal)) yield break;
        var version = framework.Split("Version=v", 2) is [_, var v] && System.Version.TryParse(v, out var parsed) ? parsed : new System.Version(4, 8);
        var packages = Environment.GetEnvironmentVariable("NUGET_PACKAGES") is { Length: > 0 } custom
            ? custom
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".nuget", "packages");
        if (!Directory.Exists(packages)) yield break;
        var candidates = Directory.EnumerateDirectories(packages, "microsoft.netframework.referenceassemblies.net4*")
            .SelectMany(Directory.EnumerateDirectories)
            .SelectMany(package => Directory.Exists(Path.Combine(package, "build", ".NETFramework"))
                ? Directory.EnumerateDirectories(Path.Combine(package, "build", ".NETFramework"), "v4*")
                : [])
            .Select(folder => (folder, version: System.Version.TryParse(Path.GetFileName(folder)[1..], out var found) ? found : null))
            .Where(c => c.version is not null && c.version >= version)
            .OrderBy(c => c.version)
            .ToList();
        if (candidates.Count == 0) yield break;
        var best = candidates[0].folder;
        yield return best;
        if (Directory.Exists(Path.Combine(best, "Facades"))) yield return Path.Combine(best, "Facades");
    }

    /// <summary>
    /// Types and members of assemblies whose name contains the query (case-insensitive), the
    /// compiler's own left out; at most <paramref name="limit"/> results.
    /// </summary>
    public IReadOnlyList<SearchHit> Search(IReadOnlyList<string> paths, string query, int limit)
    {
        var hits = new List<SearchHit>();
        if (query.Trim().Length < 2) return hits;
        var ambience = new CSharpAmbience
        {
            ConversionFlags = ConversionFlags.ShowParameterList | ConversionFlags.ShowReturnType
                | ConversionFlags.ShowTypeParameterList | ConversionFlags.ShowParameterModifiers,
        };
        foreach (var path in paths)
        {
            CSharpDecompiler decompiler;
            try
            {
                decompiler = For(path);
            }
            catch (RpcException)
            {
                continue;
            }
            foreach (var type in decompiler.TypeSystem.MainModule.TypeDefinitions)
            {
                if (IsCompilerGenerated(type)) continue;
                foreach (var member in type.Members)
                {
                    if (member.IsCompilerGenerated() && member.SymbolKind != SymbolKind.Constructor) continue;
                    if (member is IMethod { IsAccessor: true }) continue;
                    if (!member.Name.Contains(query, StringComparison.OrdinalIgnoreCase)) continue;
                    hits.Add(new SearchHit(
                        path,
                        new TypeInfo(type.ReflectionName, type.Namespace, DisplayName(type), Kind(type), Visibility(type.Accessibility), type.DeclaringTypeDefinition?.ReflectionName),
                        new MemberInfo(MetadataTokens.GetToken(member.MetadataToken), member.Name, ambience.ConvertSymbol(member), MemberKind(member), Visibility(member.Accessibility), member.IsStatic)));
                    if (hits.Count >= limit) return hits;
                }
            }
        }
        return hits;
    }

    /// <summary>
    /// The assembly decompiled as a project (ICSharpCode's <c>WholeProjectDecompiler</c>): a
    /// <c>.csproj</c> and a file per type, folders per namespace, into an empty folder or a new
    /// one; answers the project file.
    /// </summary>
    public string SaveProject(string path, string directory)
    {
        var decompiler = For(path);
        var file = decompiler.TypeSystem.MainModule.MetadataFile;
        if (Directory.Exists(directory) && Directory.EnumerateFileSystemEntries(directory).Any())
            throw Error("folderNotEmpty", directory);
        Directory.CreateDirectory(directory);
        try
        {
            var resolver = Resolver(path, file);
            var project = new ICSharpCode.Decompiler.CSharp.ProjectDecompiler.WholeProjectDecompiler(
                new DecompilerSettings { ThrowOnAssemblyResolveErrors = false, ShowXmlDocumentation = true },
                resolver,
                projectWriter: null,
                assemblyReferenceClassifier: new FrameworkReferences(resolver),
                debugInfoProvider: null);
            project.DecompileProject(file, directory, CancellationToken.None);
        }
        catch (Exception e) when (e is not RpcException and not OperationCanceledException)
        {
            throw Error("decompileFailed", Path.GetFileName(path), e.Message);
        }
        return Directory.EnumerateFiles(directory, "*.csproj").FirstOrDefault()
            ?? throw Error("decompileFailed", Path.GetFileName(path), "no project written");
    }

    /// <summary>Name of the manifest of a folder of generated symbols.</summary>
    public const string ManifestName = "symbols.json";

    private static readonly Guid EmbeddedSource = new("0e8a571b-6926-466e-b4ad-8ab04611f5fe");

    /// <summary>
    /// Debugging symbols for an assembly without its own (ADR 0015): a portable PDB of the
    /// assembly decompiled to C# (ICSharpCode's <c>PortablePdbWriter</c>, sources embedded),
    /// written next to the assembly under the name its CodeView entry gives (the only place
    /// netcoredbg looks for it), and its sources extracted into <paramref name="folder"/> with
    /// a manifest (<c>symbols.json</c>) that Baku's engine reads to translate the debugger's
    /// paths. Refused when the assembly names no PDB (<c>noDebugDirectory</c>), when a PDB Baku
    /// did not write is there (<c>symbolsExist</c>), or when its folder is read-only
    /// (<c>notWritable</c>).
    /// </summary>
    public SymbolsManifest Symbols(string path, string folder)
    {
        var module = For(path).TypeSystem.MainModule;
        if (module.MetadataFile is not ICSharpCode.Decompiler.Metadata.PEFile file)
            throw Error("notAnAssembly", path);
        var codeView = file.Reader.ReadDebugDirectory().FirstOrDefault(e => e.Type == DebugDirectoryEntryType.CodeView);
        if (codeView.DataSize == 0) throw Error("noDebugDirectory", Path.GetFileName(path));
        var pdbName = file.Reader.ReadCodeViewDebugDirectoryData(codeView).Path.Replace('\\', '/').Split('/')[^1];
        var full = Path.GetFullPath(path);
        var pdb = Path.Combine(Path.GetDirectoryName(full)!, pdbName);
        var manifestPath = Path.Combine(folder, ManifestName);
        if (File.Exists(pdb) && !WrittenByBaku(pdb, manifestPath)) throw Error("symbolsExist", pdb);
        var settings = new DecompilerSettings { ThrowOnAssemblyResolveErrors = false, RemoveDeadCode = false };
        var temporary = pdb + ".baku-tmp";
        try
        {
            var decompiler = new CSharpDecompiler(file, Resolver(path, file), settings);
            using (var stream = File.Create(temporary))
                new ICSharpCode.Decompiler.DebugInfo.PortablePdbWriter().WritePdb(file, decompiler, settings, stream);
            File.Move(temporary, pdb, overwrite: true);
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException)
        {
            TryDelete(temporary);
            throw Error("notWritable", Path.GetDirectoryName(pdb)!);
        }
        catch (Exception e) when (e is not RpcException and not OperationCanceledException)
        {
            TryDelete(temporary);
            throw Error("decompileFailed", Path.GetFileName(path), e.Message);
        }

        if (Directory.Exists(folder)) Directory.Delete(folder, recursive: true);
        Directory.CreateDirectory(folder);
        var types = new SortedDictionary<string, string>(StringComparer.Ordinal);
        var documents = 0;
        using (var provider = MetadataReaderProvider.FromPortablePdbStream(File.OpenRead(pdb)))
        {
            var reader = provider.GetMetadataReader();
            foreach (var handle in reader.CustomDebugInformation)
            {
                var information = reader.GetCustomDebugInformation(handle);
                if (information.Parent.Kind != HandleKind.Document || reader.GetGuid(information.Kind) != EmbeddedSource)
                    continue;
                var name = reader.GetString(reader.GetDocument((DocumentHandle)information.Parent).Name);
                if (SafeJoin(folder, name) is not { } target) continue;
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                File.WriteAllBytes(target, EmbeddedText(reader.GetBlobBytes(information.Value)));
                documents++;
            }
            // The document of each top-level type, from its methods' sequence points (a type
            // without code has none: the explorer decompiles it as usual).
            var metadata = file.Metadata;
            foreach (var handle in reader.MethodDebugInformation)
            {
                var debug = reader.GetMethodDebugInformation(handle);
                if (debug.Document.IsNil) continue;
                var type = metadata.GetMethodDefinition(handle.ToDefinitionHandle()).GetDeclaringType();
                for (var outer = metadata.GetTypeDefinition(type).GetDeclaringType(); !outer.IsNil; outer = metadata.GetTypeDefinition(type).GetDeclaringType())
                    type = outer;
                types.TryAdd(type.GetFullTypeName(metadata).ReflectionName, reader.GetString(reader.GetDocument(debug.Document).Name));
            }
        }
        var written = new FileInfo(pdb);
        var manifest = new SymbolsManifest(
            full,
            module.AssemblyName,
            module.AssemblyVersion.ToString(),
            pdb,
            written.Length,
            new DateTimeOffset(written.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
            $"ICSharpCode.Decompiler {Version}",
            documents,
            types);
        File.WriteAllText(manifestPath, System.Text.Json.JsonSerializer.Serialize(manifest, JsonRpcServer.Json));
        return manifest;
    }

    /// <summary>
    /// Line of a member in the generated sources: the first sequence point of a method (of a
    /// property's or an event's first accessor); none for a field or a member without code.
    /// </summary>
    public int? SymbolLine(string path, string pdb, int token)
    {
        var metadata = For(path).TypeSystem.MainModule.MetadataFile.Metadata;
        var handle = MetadataTokens.EntityHandle(token);
        MethodDefinitionHandle method = handle.Kind switch
        {
            HandleKind.MethodDefinition => (MethodDefinitionHandle)handle,
            HandleKind.PropertyDefinition => metadata.GetPropertyDefinition((PropertyDefinitionHandle)handle).GetAccessors() is var p
                ? (p.Getter.IsNil ? p.Setter : p.Getter) : default,
            HandleKind.EventDefinition => metadata.GetEventDefinition((EventDefinitionHandle)handle).GetAccessors().Adder,
            _ => default,
        };
        if (method.IsNil || !File.Exists(pdb)) return null;
        using var provider = MetadataReaderProvider.FromPortablePdbStream(File.OpenRead(pdb));
        var reader = provider.GetMetadataReader();
        var row = MetadataTokens.GetRowNumber(method);
        if (row > reader.MethodDebugInformation.Count) return null;
        foreach (var point in reader.GetMethodDebugInformation(method).GetSequencePoints())
            if (!point.IsHidden) return point.StartLine;
        return null;
    }

    /// <summary>A PDB this host wrote: the one its manifest names, unchanged since (size, time).</summary>
    private static bool WrittenByBaku(string pdb, string manifestPath)
    {
        try
        {
            var manifest = System.Text.Json.JsonSerializer.Deserialize<SymbolsManifest>(File.ReadAllText(manifestPath), JsonRpcServer.Json);
            var file = new FileInfo(pdb);
            return manifest is not null
                && string.Equals(Path.GetFullPath(manifest.Pdb), Path.GetFullPath(pdb), StringComparison.OrdinalIgnoreCase)
                && manifest.PdbSize == file.Length
                && Math.Abs(manifest.PdbWritten - new DateTimeOffset(file.LastWriteTimeUtc).ToUnixTimeMilliseconds()) <= 2000;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Text.Json.JsonException)
        {
            return false;
        }
    }

    /// <summary>A document's name joined to the folder, refused when it would leave it.</summary>
    private static string? SafeJoin(string folder, string name)
    {
        var relative = name.Replace('\\', '/');
        if (Path.IsPathRooted(relative) || relative.Split('/').Any(part => part is "" or "." or ".."))
            return null;
        return Path.Combine(folder, relative);
    }

    /// <summary>An embedded source blob: a 32-bit uncompressed size (0: stored as is), then deflate.</summary>
    private static byte[] EmbeddedText(byte[] blob)
    {
        var size = BitConverter.ToInt32(blob, 0);
        if (size == 0) return blob[4..];
        using var deflate = new System.IO.Compression.DeflateStream(new MemoryStream(blob, 4, blob.Length - 4), System.IO.Compression.CompressionMode.Decompress);
        var text = new MemoryStream(size);
        deflate.CopyTo(text);
        return text.ToArray();
    }

    private static void TryDelete(string path)
    {
        try
        {
            File.Delete(path);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            // Left behind: the next generation overwrites it.
        }
    }

    private static ITypeDefinition Type(CSharpDecompiler decompiler, string typeName) =>
        decompiler.TypeSystem.MainModule.GetTypeDefinition(new FullTypeName(typeName))
        ?? throw Error("typeNotFound", typeName);

    private static string TargetFramework(MetadataFile file)
    {
        try
        {
            return file.DetectTargetFrameworkId();
        }
        catch (Exception e) when (e is BadImageFormatException or InvalidOperationException)
        {
            return "";
        }
    }

    /// <summary>A type the compiler wrote (<c>&lt;&gt;c</c>, <c>&lt;PrivateImplementationDetails&gt;</c>), or nested in one.</summary>
    private static bool IsCompilerGenerated(ITypeDefinition type)
    {
        for (var current = type; current is not null; current = current.DeclaringTypeDefinition)
            if (current.Name.StartsWith('<')) return true;
        return false;
    }

    /// <summary><c>List&lt;T&gt;</c> rather than <c>List`1</c>.</summary>
    private static string DisplayName(ITypeDefinition type) =>
        type.TypeParameterCount == 0 || type.TypeParameters.Count == 0
            ? type.Name
            : $"{type.Name}<{string.Join(", ", type.TypeParameters.Skip(type.DeclaringTypeDefinition?.TypeParameterCount ?? 0).Select(p => p.Name))}>".Replace("<>", "", StringComparison.Ordinal);

    private static string Kind(ITypeDefinition type) => type.Kind switch
    {
        TypeKind.Interface => "interface",
        TypeKind.Struct => type.IsRecord ? "record-struct" : "struct",
        TypeKind.Enum => "enum",
        TypeKind.Delegate => "delegate",
        _ => type.IsRecord ? "record" : type.IsStatic ? "static-class" : "class",
    };

    private static string MemberKind(IMember member) => member.SymbolKind switch
    {
        SymbolKind.Constructor => "constructor",
        SymbolKind.Destructor => "method",
        SymbolKind.Operator => "operator",
        SymbolKind.Property => "property",
        SymbolKind.Indexer => "property",
        SymbolKind.Event => "event",
        SymbolKind.Field => member is IField { IsConst: true } ? "constant" : "field",
        _ => "method",
    };

    private static string Visibility(Accessibility accessibility) => accessibility switch
    {
        Accessibility.Public => "public",
        Accessibility.Protected or Accessibility.ProtectedOrInternal => "protected",
        Accessibility.Internal or Accessibility.ProtectedAndInternal => "internal",
        _ => "private",
    };

    private static RpcException Error(string code, string subject, string? detail = null) =>
        new(DiagnosticsMethods.DiagnosticsError, $"{code}: {subject}", new { code, subject, detail });
}

/// <summary>
/// A reference resolved in the .NET Framework reference assemblies is the framework's (a plain
/// <c>&lt;Reference Include="System.Data" /&gt;</c>), not a file of the NuGet cache to point at.
/// </summary>
internal sealed class FrameworkReferences(UniversalAssemblyResolver resolver) : AssemblyReferenceClassifier
{
    public override bool IsGacAssembly(IAssemblyReference reference) =>
        base.IsGacAssembly(reference)
        || resolver.FindAssemblyFile(reference) is { } file
            && file.Replace('\\', '/').Contains("/microsoft.netframework.referenceassemblies", StringComparison.OrdinalIgnoreCase);
}

internal sealed record AssemblyLoad(string Path);
internal sealed record FrameRequest(string Path, string Frame);
internal sealed record SearchRequest(IReadOnlyList<string> Paths, string Query, int Limit = 200);
internal sealed record SaveProjectRequest(string Path, string Directory);

/// <summary>A member found by <c>assembly/search</c>, with its assembly and type.</summary>
internal sealed record SearchHit(string Path, TypeInfo Type, MemberInfo Member);

/// <summary>A frame's type decompiled: its text (with the header), the type, the method found and its line.</summary>
internal sealed record FrameDocument(string Text, string Type, string? Member, int? Line);
internal sealed record TypeMembers(string Path, string Type);
internal sealed record SymbolsRequest(string Path, string Folder);
internal sealed record SymbolLineRequest(string Path, string Pdb, int Token);

/// <summary>
/// Symbols generated for an assembly (<c>symbols.json</c> of their folder): the assembly, the
/// PDB written next to it (size and time, to tell it from one rebuilt since), and the document
/// of each top-level type that has code (reflection name → name in the PDB).
/// </summary>
internal sealed record SymbolsManifest(
    string Assembly,
    string Name,
    string Version,
    string Pdb,
    long PdbSize,
    long PdbWritten,
    string Decompiler,
    int Documents,
    IReadOnlyDictionary<string, string> Types);
internal sealed record DecompileRequest(string Path, string Type, int? Member, string Language = "csharp");

internal sealed record AssemblyInfo(
    string Path,
    string Name,
    string Version,
    string FullName,
    string MetadataVersion,
    string TargetFramework,
    IReadOnlyList<string> References,
    IReadOnlyList<TypeInfo> Types);

/// <summary>A type: <c>FullName</c> is its reflection name (<c>A.B`1+C</c>), the key of the calls.</summary>
internal sealed record TypeInfo(string FullName, string Namespace, string Name, string Kind, string Visibility, string? DeclaringType);

internal sealed record MemberInfo(int Token, string Name, string Signature, string Kind, string Visibility, bool IsStatic);
