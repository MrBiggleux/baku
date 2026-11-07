// The C# compiler side of the scratch host. Loaded by Baku.Scratch in its own assembly load
// context (an application may bring another Roslyn), called by reflection: every method takes a
// JSON request and returns JSON (plus the emitted image for Compile), so no Roslyn type crosses
// the boundary. A scratch is compiled as a C# script: top-level statements, top-level await,
// `#r` refused, and its trailing expression (without a semicolon) as its value.
using System.Collections.Concurrent;
using System.Collections.Immutable;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Baku.Scratch.Compiler;

/// <summary>What the host asks: the scratch, what it is compiled with, a position.</summary>
internal sealed class CompileRequest
{
    /// <summary>The user's code.</summary>
    public string Code { get; set; } = "";

    /// <summary>Statements put before the code (the `db` variable), hidden from the user.</summary>
    public string Prologue { get; set; } = "";

    /// <summary>Assemblies the scratch sees (absolute paths).</summary>
    public string[] References { get; set; } = [];

    /// <summary>Namespaces imported as if by `using`.</summary>
    public string[] Usings { get; set; } = [];

    /// <summary>Offset in the user's code (completion, quick info).</summary>
    public int Position { get; set; }
}

internal sealed record DiagnosticInfo(
    string Severity,
    string Id,
    string Message,
    int Line,
    int Column,
    int EndLine,
    int EndColumn);

internal sealed record CompileResult(
    bool Success,
    IReadOnlyList<DiagnosticInfo> Diagnostics,
    string? EntryType,
    string? EntryMethod);

internal sealed record CompletionItem(string Label, string Kind, string? Detail, int Overloads);

internal sealed record QuickInfo(string Text, string? Documentation);

public static class CompilerEntry
{
    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    /// <summary>Metadata of each referenced file, read once (with its XML documentation).</summary>
    private static readonly ConcurrentDictionary<string, MetadataReference> References = new(StringComparer.Ordinal);

    private static readonly string[] Keywords =
    [
        "var", "new", "await", "async", "return", "if", "else", "foreach", "for", "while", "in", "using",
        "from", "where", "select", "orderby", "descending", "group", "by", "into", "join", "on", "equals",
        "let", "true", "false", "null", "is", "as", "typeof", "nameof", "switch", "case", "default", "try",
        "catch", "finally", "throw", "static", "class", "record", "struct", "public", "private", "string",
        "int", "long", "decimal", "double", "bool", "object", "void", "const", "readonly",
    ];

    /// <summary>Compiles the scratch; the image is set when it succeeded.</summary>
    public static string Compile(string request, Type? globals, out byte[]? image)
    {
        image = null;
        var input = Parse(request);
        var (compilation, _, offset) = Create(input, globals);
        using var stream = new MemoryStream();
        var emitted = compilation.Emit(stream);
        var diagnostics = Diagnostics(emitted.Diagnostics, offset);
        if (!emitted.Success)
            return JsonSerializer.Serialize(new CompileResult(false, diagnostics, null, null), Json);
        image = stream.ToArray();
        var entry = compilation.GetEntryPoint(CancellationToken.None);
        return JsonSerializer.Serialize(
            new CompileResult(true, diagnostics, entry?.ContainingType.MetadataName, entry?.MetadataName),
            Json);
    }

    /// <summary>The diagnostics of the scratch as it is typed (no emit).</summary>
    public static string Diagnose(string request, Type? globals)
    {
        var input = Parse(request);
        var (compilation, _, offset) = Create(input, globals);
        return JsonSerializer.Serialize(Diagnostics(compilation.GetDiagnostics(), offset), Json);
    }

    /// <summary>Completions at the position: members after a dot, else what is in scope.</summary>
    public static string Complete(string request, Type? globals)
    {
        var input = Parse(request);
        var (compilation, tree, offset) = Create(input, globals);
        var model = compilation.GetSemanticModel(tree);
        var position = Math.Clamp(offset + input.Position, 0, tree.Length);
        var root = tree.GetRoot();
        var symbols = ImmutableArray<ISymbol>.Empty;
        var members = false;

        var token = position > 0 ? root.FindToken(position - 1) : default;
        // `order.` or `order.To|`: the expression before the dot.
        ExpressionSyntax? container = null;
        if (token.IsKind(SyntaxKind.DotToken) && token.Parent is MemberAccessExpressionSyntax dotted)
            container = dotted.Expression;
        else if (token.IsKind(SyntaxKind.IdentifierToken)
            && token.Parent?.Parent is MemberAccessExpressionSyntax access
            && access.Name == token.Parent)
            container = access.Expression;
        else if (token.IsKind(SyntaxKind.DotToken) && token.Parent is QualifiedNameSyntax qualified)
            container = qualified.Left;
        else if (token.IsKind(SyntaxKind.DotToken) && token.Parent?.Parent is ConditionalAccessExpressionSyntax conditional)
            container = conditional.Expression;

        if (container is not null)
        {
            members = true;
            var symbol = model.GetSymbolInfo(container).Symbol;
            var type = model.GetTypeInfo(container).Type;
            if (symbol is INamespaceSymbol ns)
                symbols = model.LookupNamespacesAndTypes(position, ns);
            else if (symbol is ITypeSymbol typeSymbol && type is null)
                symbols = model.LookupStaticMembers(position, typeSymbol);
            else if (type is not null)
                symbols = model.LookupSymbols(position, type, includeReducedExtensionMethods: true)
                    .Where(s => !s.IsStatic || s is IMethodSymbol { MethodKind: MethodKind.ReducedExtension })
                    .ToImmutableArray();
        }
        else
        {
            symbols = model.LookupSymbols(position);
        }

        var items = symbols
            .Where(s => s.CanBeReferencedByName && !s.Name.StartsWith("__", StringComparison.Ordinal))
            .Where(s => s.DeclaredAccessibility is Accessibility.Public or Accessibility.NotApplicable or Accessibility.Internal
                || s.Kind is SymbolKind.Local or SymbolKind.Parameter or SymbolKind.Namespace or SymbolKind.RangeVariable)
            .GroupBy(s => s.Name, StringComparer.Ordinal)
            .Select(g => new CompletionItem(
                g.Key,
                KindOf(g.First()),
                g.First().ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat),
                g.Count()))
            .OrderBy(i => i.Label, StringComparer.OrdinalIgnoreCase)
            .Take(2000)
            .ToList();
        if (!members)
            items.AddRange(Keywords.Select(k => new CompletionItem(k, "keyword", null, 1)));
        return JsonSerializer.Serialize(items, Json);
    }

    /// <summary>What the symbol at the position is, with its documentation summary.</summary>
    public static string QuickInfoAt(string request, Type? globals)
    {
        var input = Parse(request);
        var (compilation, tree, offset) = Create(input, globals);
        var model = compilation.GetSemanticModel(tree);
        var position = Math.Clamp(offset + input.Position, 0, Math.Max(0, tree.Length - 1));
        var token = tree.GetRoot().FindToken(position);
        if (token.Parent is not { } node)
            return "null";
        var symbol = model.GetSymbolInfo(node).Symbol
            ?? model.GetDeclaredSymbol(node)
            ?? model.GetSymbolInfo(node).CandidateSymbols.FirstOrDefault()
            ?? (ISymbol?)model.GetTypeInfo(node).Type;
        if (symbol is null)
            return "null";
        var text = symbol is ILocalSymbol local
            ? $"{local.Type.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat)} {local.Name}"
            : symbol.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat);
        return JsonSerializer.Serialize(new QuickInfo(text, Summary(symbol)), Json);
    }

    private static CompileRequest Parse(string request) =>
        JsonSerializer.Deserialize<CompileRequest>(request, Json) ?? new CompileRequest();

    /// <summary>The script compilation of a request; `offset`: where the user's code starts.</summary>
    internal static (CSharpCompilation Compilation, SyntaxTree Tree, int Offset) Create(CompileRequest input, Type? globals)
    {
        var prologue = string.IsNullOrEmpty(input.Prologue) ? "" : input.Prologue + "\n#line 1\n";
        var text = prologue + input.Code;
        var parse = new CSharpParseOptions(LanguageVersion.Latest, kind: SourceCodeKind.Script);
        var tree = CSharpSyntaxTree.ParseText(text, parse, path: "scratch.csx");
        var options = new CSharpCompilationOptions(
                OutputKind.DynamicallyLinkedLibrary,
                usings: input.Usings,
                optimizationLevel: OptimizationLevel.Debug,
                allowUnsafe: true,
                nullableContextOptions: NullableContextOptions.Disable)
            .WithMetadataImportOptions(MetadataImportOptions.Public);
        var compilation = CSharpCompilation.CreateScriptCompilation(
            $"Scratch{Guid.NewGuid():N}",
            tree,
            input.References.Where(File.Exists).Select(Reference),
            options,
            previousScriptCompilation: null,
            returnType: typeof(object),
            globalsType: globals);
        return (compilation, tree, prologue.Length);
    }

    private static MetadataReference Reference(string path) =>
        References.GetOrAdd(path, p =>
        {
            var xml = Path.ChangeExtension(p, ".xml");
            return MetadataReference.CreateFromFile(
                p,
                documentation: File.Exists(xml) ? new XmlDocs(xml) : null);
        });

    private static List<DiagnosticInfo> Diagnostics(IEnumerable<Diagnostic> diagnostics, int offset) =>
        diagnostics
            .Where(d => d.Severity is DiagnosticSeverity.Error or DiagnosticSeverity.Warning)
            // Hidden prologue: its own diagnostics are the host's business, not the user's.
            .Where(d => !d.Location.IsInSource || d.Location.SourceSpan.Start >= offset || d.Severity == DiagnosticSeverity.Error)
            .Select(d =>
            {
                var span = d.Location.IsInSource ? d.Location.GetMappedLineSpan() : default;
                var inPrologue = d.Location.IsInSource && d.Location.SourceSpan.Start < offset;
                return new DiagnosticInfo(
                    d.Severity == DiagnosticSeverity.Error ? "error" : "warning",
                    d.Id,
                    d.GetMessage(System.Globalization.CultureInfo.InvariantCulture),
                    inPrologue || !d.Location.IsInSource ? 0 : span.StartLinePosition.Line + 1,
                    inPrologue || !d.Location.IsInSource ? 0 : span.StartLinePosition.Character + 1,
                    inPrologue || !d.Location.IsInSource ? 0 : span.EndLinePosition.Line + 1,
                    inPrologue || !d.Location.IsInSource ? 0 : span.EndLinePosition.Character + 1);
            })
            .ToList();

    private static string KindOf(ISymbol symbol) => symbol switch
    {
        IMethodSymbol { MethodKind: MethodKind.ReducedExtension } => "extension",
        IMethodSymbol => "method",
        IPropertySymbol => "property",
        IFieldSymbol { IsConst: true } => "constant",
        IFieldSymbol field when field.ContainingType?.TypeKind == TypeKind.Enum => "enumMember",
        IFieldSymbol => "field",
        IEventSymbol => "event",
        ILocalSymbol or IRangeVariableSymbol => "variable",
        IParameterSymbol => "variable",
        INamespaceSymbol => "namespace",
        INamedTypeSymbol { TypeKind: TypeKind.Interface } => "interface",
        INamedTypeSymbol { TypeKind: TypeKind.Enum } => "enum",
        INamedTypeSymbol { TypeKind: TypeKind.Struct } => "struct",
        INamedTypeSymbol => "class",
        _ => "text",
    };

    /// <summary>The `summary` of a symbol's XML documentation, as plain text.</summary>
    private static string? Summary(ISymbol symbol)
    {
        var xml = symbol.GetDocumentationCommentXml(System.Globalization.CultureInfo.InvariantCulture);
        if (string.IsNullOrWhiteSpace(xml))
            return null;
        try
        {
            var doc = System.Xml.Linq.XElement.Parse(xml);
            var summary = doc.Element("summary");
            if (summary is null)
                return null;
            foreach (var reference in summary.Descendants().Where(e => e.Name == "see" || e.Name == "paramref").ToList())
            {
                var name = (string?)reference.Attribute("cref") ?? (string?)reference.Attribute("name") ?? (string?)reference.Attribute("langword") ?? "";
                reference.ReplaceWith(name.Contains(':', StringComparison.Ordinal) ? name[(name.IndexOf(':', StringComparison.Ordinal) + 1)..] : name);
            }
            var text = string.Join(" ", summary.Value.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
            return text.Length == 0 ? null : text;
        }
        catch (System.Xml.XmlException)
        {
            return null;
        }
    }
}

/// <summary>The XML documentation file next to an assembly, read on first use.</summary>
internal sealed class XmlDocs(string path) : DocumentationProvider
{
    private Dictionary<string, string>? members;

    protected override string? GetDocumentationForSymbol(
        string documentationMemberID,
        System.Globalization.CultureInfo preferredCulture,
        CancellationToken cancellationToken = default)
    {
        if (members is null)
        {
            var read = new Dictionary<string, string>(StringComparer.Ordinal);
            try
            {
                var doc = System.Xml.Linq.XDocument.Load(path);
                foreach (var member in doc.Descendants("member"))
                {
                    if ((string?)member.Attribute("name") is { } name)
                        read[name] = member.ToString();
                }
            }
            catch (Exception e) when (e is IOException or System.Xml.XmlException or UnauthorizedAccessException)
            {
                // No documentation: quick info shows the signature alone.
            }
            members = read;
        }
        return members.GetValueOrDefault(documentationMemberID);
    }

    public override bool Equals(object? obj) => obj is XmlDocs other && other.Path == Path;

    public override int GetHashCode() => StringComparer.Ordinal.GetHashCode(Path);

    private string Path => path;
}
