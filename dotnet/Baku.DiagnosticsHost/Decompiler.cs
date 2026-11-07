using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using ICSharpCode.Decompiler;
using ICSharpCode.Decompiler.CSharp;
using ICSharpCode.Decompiler.CSharp.OutputVisitor;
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
        return $"#region Assembly {module.FullAssemblyName}\n// {path}\n// Decompiled with ICSharpCode.Decompiler {Version}\n#endregion\n\n{body}";
    }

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
            var resolver = new UniversalAssemblyResolver(path, false, file.DetectTargetFrameworkId());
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

internal sealed record AssemblyLoad(string Path);
internal sealed record TypeMembers(string Path, string Type);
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
