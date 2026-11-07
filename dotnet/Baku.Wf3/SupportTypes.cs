// Types of the WF3 projects the converted workflows use (local service interfaces, event
// arguments, data classes): copied into the new project, in its namespace, so that it builds on
// its own. What came from WF3 is removed or replaced ([ExternalDataExchange], [Serializable],
// correlation attributes; `ExternalDataEventArgs` → `EventArgs`); a type still using WF3 is
// copied with a TODO.
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Baku.Wf3;

/// <summary>A type declared in the sources (class, struct, interface, enum, record or delegate), one part of it.</summary>
internal sealed class SourceType
{
    public required string Name { get; init; }
    public required string Namespace { get; init; }
    public required string File { get; init; }
    public required MemberDeclarationSyntax Declaration { get; init; }
    public required List<string> Usings { get; init; }
    public string FullName => Namespace.Length == 0 ? Name : $"{Namespace}.{Name}";
}

/// <summary>Every top-level type of the parsed sources, by full and short name.</summary>
internal sealed class TypeIndex
{
    private readonly Dictionary<string, List<SourceType>> byFullName = new(StringComparer.Ordinal);
    private readonly Dictionary<string, List<string>> byName = new(StringComparer.Ordinal);

    public HashSet<string> Namespaces { get; } = new(StringComparer.Ordinal);

    public TypeIndex(Sources sources)
    {
        foreach (var (file, unit) in sources.Units)
        {
            var unitUsings = UsingNames(unit.Usings);
            foreach (var declaration in unit.DescendantNodes(n => n is CompilationUnitSyntax or BaseNamespaceDeclarationSyntax)
                         .OfType<MemberDeclarationSyntax>()
                         .Where(d => d is BaseTypeDeclarationSyntax or DelegateDeclarationSyntax))
            {
                var names = new List<string>();
                var usings = new List<string>(unitUsings);
                for (var parent = declaration.Parent; parent is not null; parent = parent.Parent)
                {
                    if (parent is BaseNamespaceDeclarationSyntax ns)
                    {
                        names.Insert(0, ns.Name.ToString());
                        usings.AddRange(UsingNames(ns.Usings));
                    }
                }
                var name = declaration switch
                {
                    BaseTypeDeclarationSyntax t => t.Identifier.Text,
                    DelegateDeclarationSyntax d => d.Identifier.Text,
                    _ => "",
                };
                var type = new SourceType { Name = name, Namespace = string.Join('.', names), File = file, Declaration = declaration, Usings = usings };
                if (!byFullName.TryGetValue(type.FullName, out var parts))
                {
                    byFullName[type.FullName] = parts = [];
                    if (!byName.TryGetValue(name, out var fullNames))
                        byName[name] = fullNames = [];
                    fullNames.Add(type.FullName);
                }
                parts.Add(type);
                if (type.Namespace.Length > 0)
                    Namespaces.Add(type.Namespace);
            }
        }
    }

    private static IEnumerable<string> UsingNames(SyntaxList<UsingDirectiveSyntax> usings) =>
        usings.Where(u => u.Alias is null && u.StaticKeyword.IsKind(SyntaxKind.None) && u.Name is not null).Select(u => u.Name!.ToString());

    /// <summary>All parts of a type by full name (empty when unknown).</summary>
    public IReadOnlyList<SourceType> Parts(string fullName) => byFullName.TryGetValue(fullName, out var parts) ? parts : [];

    /// <summary>
    /// The type `written` names from code of `context` (its namespace and usings): its full
    /// name, then the enclosing namespaces and the usings, then a unique short name.
    /// </summary>
    public SourceType? Find(string written, string contextNamespace, IEnumerable<string> usings)
    {
        var name = Catalog.StripGlobal(written);
        var lt = name.IndexOf('<', StringComparison.Ordinal);
        if (lt >= 0)
            name = name[..lt];
        if (Parts(name) is [var exact, ..])
            return exact;
        for (var ns = contextNamespace; ns.Length > 0; ns = ns.Contains('.', StringComparison.Ordinal) ? ns[..ns.LastIndexOf('.')] : "")
        {
            if (Parts($"{ns}.{name}") is [var found, ..])
                return found;
        }
        foreach (var u in usings)
        {
            if (Parts($"{u}.{name}") is [var found, ..])
                return found;
        }
        if (name.Contains('.', StringComparison.Ordinal))
            return null;
        return byName.TryGetValue(name, out var candidates) ? Parts(candidates[0]) is [var only, ..] ? only : null : null;
    }

    /// <summary>Full names of the types with this short name.</summary>
    public IReadOnlyList<string> FullNames(string name) => byName.TryGetValue(name, out var names) ? names : [];
}

internal sealed partial class SupportTypes(ConversionContext context)
{
    private sealed class Copied
    {
        public required string FullName { get; init; }
        public required string Owner { get; init; }
        public Wf3GeneratedFile? File { get; set; }
        public List<Wf3Todo> Todos { get; } = [];
    }

    private readonly Dictionary<string, Copied> copied = new(StringComparer.Ordinal);
    private readonly List<Copied> order = [];

    /// <summary>
    /// Copies the types `text` (generated C# of the workflow `owner`) names, and those they name
    /// in turn. `contextNamespace` and `usings`: where the workflow was declared, to resolve names.
    /// </summary>
    public void Collect(string text, string owner, string contextNamespace, IReadOnlyList<string> usings)
    {
        var queue = new Queue<(string Name, string Namespace, IReadOnlyList<string> Usings)>(
            Identifiers(CSharpSyntaxTree.ParseText(text).GetRoot()).Select(i => (i, contextNamespace, usings)));
        while (queue.Count > 0)
        {
            var (name, ns, nsUsings) = queue.Dequeue();
            if (context.GeneratedTypes.Contains(name) || context.Index.FullNames(name).Count == 0)
                continue;
            var type = context.Index.Find(name, ns, nsUsings);
            if (type is null || copied.ContainsKey(type.FullName) || context.ExcludedTypes.Contains(type.FullName) || IsActivity(type))
                continue;
            var entry = new Copied { FullName = type.FullName, Owner = owner };
            copied[type.FullName] = entry;
            order.Add(entry);
            var parts = context.Index.Parts(type.FullName);
            entry.File = Write(parts, entry.Todos);
            foreach (var part in parts)
            {
                foreach (var identifier in Identifiers(part.Declaration))
                    queue.Enqueue((identifier, part.Namespace, part.Usings));
            }
        }
    }

    /// <summary>The copied files, in the order they were met.</summary>
    public IEnumerable<Wf3GeneratedFile> Files => order.Where(c => c.File is not null).Select(c => c.File!);

    /// <summary>TODOs of the copied files, attached to the first workflow that uses them.</summary>
    public IEnumerable<Wf3Todo> TodosOf(string workflow) => order.Where(c => c.Owner == workflow).SelectMany(c => c.Todos);

    /// <summary>A class deriving from a WF3 activity (a workflow, a custom activity): never copied.</summary>
    private bool IsActivity(SourceType type) =>
        type.Declaration is ClassDeclarationSyntax cls && cls.BaseList?.Types.FirstOrDefault() is { } baseType
        && context.Read.Sources.Find(type.FullName) is { } source
        && context.Types.WorkflowBase(baseType.Type.ToString(), source, 0) is not null;

    private static IEnumerable<string> Identifiers(SyntaxNode node) =>
        node.DescendantNodesAndSelf().OfType<SimpleNameSyntax>().Select(n => n.Identifier.Text).Distinct(StringComparer.Ordinal);

    private Wf3GeneratedFile Write(IReadOnlyList<SourceType> parts, List<Wf3Todo> todos)
    {
        var first = parts[0];
        var fileName = context.FileName(first.Name + ".cs");
        var path = context.PathOf(fileName);
        var pending = new Queue<PendingTodo>();
        var bodies = new List<List<string>>();
        var uses = new List<string>();
        foreach (var part in parts)
        {
            var (lines, partUses) = Rewrite(part, pending);
            bodies.Add(lines);
            uses.AddRange(partUses.Where(u => !uses.Contains(u)));
        }

        var w = new CodeWriter();
        w.Line(context.Header(Path.GetFileName(first.File)));
        var usings = parts.SelectMany(p => p.Usings).Distinct(StringComparer.Ordinal).Where(context.KeepUsing).ToList();
        if (usings.Count > 0)
            w.Line();
        foreach (var u in usings)
            w.Line($"using {u};");
        w.Line();
        w.Line($"namespace {context.Output.RootNamespace};");
        w.Line();
        if (uses.Count > 0)
        {
            w.Todo("unknown-type",
                $"{first.Name} still uses Windows Workflow Foundation 3 ({string.Join(", ", uses)}), which the new project does not "
                + "reference: rewrite these parts.", null, first.FullName);
        }
        for (var i = 0; i < bodies.Count; i++)
        {
            if (i > 0)
                w.Line();
            w.Lines(bodies[i], pending);
        }
        todos.AddRange(w.Todos(path));
        return new Wf3GeneratedFile { Path = path, Text = w.Text(), Kind = Wf3FileKind.Support, Source = first.File };
    }

    /// <summary>The declaration without what came from WF3, as lines; the WF3 names it still uses.</summary>
    private (List<string> Lines, List<string> Uses) Rewrite(SourceType part, Queue<PendingTodo> pending)
    {
        var declaration = context.Stripper.Strip(part.Declaration);
        string? instanceTodo = null;
        if (declaration is ClassDeclarationSyntax cls
            && cls.BaseList?.Types.FirstOrDefault(t => Catalog.ShortName(t.Type.ToString()) == "ExternalDataEventArgs") is { } external)
        {
            cls = cls.ReplaceNode(external, external.WithType(SyntaxFactory.IdentifierName("EventArgs").WithTriviaFrom(external.Type)));
            var dropped = false;
            cls = cls.ReplaceNodes(cls.Members.OfType<ConstructorDeclarationSyntax>().Where(c => c.Initializer?.ThisOrBaseKeyword.IsKind(SyntaxKind.BaseKeyword) == true),
                (_, ctor) =>
                {
                    var arguments = ctor.Initializer!.ArgumentList.Arguments;
                    dropped |= arguments.Count > 1;
                    var withoutBase = ctor.WithInitializer(null).WithParameterList(ctor.ParameterList.WithTrailingTrivia(SyntaxFactory.EndOfLine("\n")));
                    if (arguments.Count == 0 || withoutBase.Body is not { } body)
                        return withoutBase;
                    var indent = body.Statements.FirstOrDefault()?.GetLeadingTrivia()
                        ?? SyntaxFactory.TriviaList(SyntaxFactory.Whitespace(new string(' ', body.OpenBraceToken.LeadingTrivia.ToFullString().Length + 4)));
                    var assign = SyntaxFactory.ParseStatement($"InstanceId = {arguments[0].Expression};")
                        .WithLeadingTrivia(indent).WithTrailingTrivia(SyntaxFactory.EndOfLine("\n"));
                    return withoutBase.WithBody(body.WithStatements(body.Statements.Insert(0, assign)));
                });
            declaration = cls;
            instanceTodo = $"{part.Name} derived from ExternalDataEventArgs (WF3): it now derives from EventArgs and keeps only "
                + "InstanceId, the workflow instance the event is for; the host uses it to raise the event on "
                + (context.CoreWf ? "that instance (the Raise…Async methods of the workflow's host)." : "that instance's events object.")
                + (dropped ? " The other arguments given to ExternalDataEventArgs (work item, identity) are dropped." : "");
        }
        // CoreWF serialises what an instance holds when it is saved: `[Serializable]` stays.
        var lines = CodeText.LinesOf(declaration, part.Declaration)
            .Where(l => !WorkflowAttribute().IsMatch(l) || (context.CoreWf && SerializableAttribute().IsMatch(l)))
            .ToList();
        if (instanceTodo is not null)
        {
            var open = lines.FindIndex(l => l == "{");
            if (open >= 0)
            {
                lines.InsertRange(open + 1,
                [
                    .. CodeWriter.TodoLines(instanceTodo, 4).Select(l => "    " + l),
                    "    /// <summary>The workflow instance the event is for (it was <c>ExternalDataEventArgs.InstanceId</c>).</summary>",
                    "    public Guid InstanceId { get; }",
                    "",
                ]);
                pending.Enqueue(new PendingTodo("local-service", instanceTodo, null, part.FullName));
            }
        }
        var uses = CodeText.WorkflowUses(declaration, EmptySet)
            .Where(u => u is not ("ExternalDataExchange" or "ExternalDataExchangeAttribute" or "CorrelationParameter"
                or "CorrelationInitializer" or "CorrelationAlias"))
            .ToList();
        return (lines, uses);
    }

    private static readonly HashSet<string> EmptySet = [];

    /// <summary>A line holding only WF3's attributes (and `[Serializable]`, there for WF3's persistence).</summary>
    [GeneratedRegex(@"^\s*(\[\s*((System\.)?(Workflow\.Activities\.)?(ExternalDataExchange|Serializable|CorrelationParameter|CorrelationInitializer|CorrelationAlias)(Attribute)?(\([^)]*\))?\s*,?\s*)+\]\s*)+$")]
    private static partial Regex WorkflowAttribute();

    [GeneratedRegex(@"^\s*\[\s*(System\.)?Serializable(Attribute)?\s*\]\s*$")]
    private static partial Regex SerializableAttribute();
}
