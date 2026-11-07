// The classes of C# sources, parsed by Roslyn (syntax only: no compilation, no binding; types
// are matched by name, as written). Partial classes are merged by full name.
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Baku.Wf3;

/// <summary>A class of the sources, all its partial parts together.</summary>
internal sealed class SourceClass
{
    public required string Name { get; init; }
    public required string Namespace { get; init; }
    public string FullName => Namespace.Length == 0 ? Name : $"{Namespace}.{Name}";
    public List<(string File, ClassDeclarationSyntax Syntax)> Parts { get; } = [];
    /// <summary>First type of the base list, as written (an interface when the class has no base class).</summary>
    public string? BaseType { get; set; }
    public HashSet<string> Usings { get; } = new(StringComparer.Ordinal);
    public List<Wf3Field> Fields { get; } = [];
    public List<Wf3Field> DependencyProperties { get; } = [];
    public HashSet<string> Methods { get; } = new(StringComparer.Ordinal);
    public bool OverridesExecute { get; set; }
    public bool UsesWorkflowChanges { get; set; }
    /// <summary>`InitializeComponent` written by the workflow designer (it sets `CanModifyActivities`).</summary>
    public (string File, MethodDeclarationSyntax Method)? Designer { get; set; }

    /// <summary>The file of the class itself: the part with the base list that is not the designer file.</summary>
    public string MainFile =>
        Parts.Select(p => p.File).FirstOrDefault(f => f != Designer?.File && !IsDesignerFile(f))
        ?? Parts[0].File;

    public static bool IsDesignerFile(string file) =>
        file.EndsWith(".designer.cs", StringComparison.OrdinalIgnoreCase);
}

internal sealed class Sources
{
    private readonly Dictionary<string, SourceClass> byFullName = new(StringComparer.Ordinal);
    private readonly Dictionary<string, List<SourceClass>> byName = new(StringComparer.Ordinal);

    public IEnumerable<SourceClass> Classes => byFullName.Values;

    /// <summary>The parsed files, in the order they were added (the converter reads their other types).</summary>
    public List<(string File, CompilationUnitSyntax Unit)> Units { get; } = [];

    /// <summary>Parses the files (C# only); a file that cannot be read becomes a problem.</summary>
    public void Add(IEnumerable<string> files, List<Wf3Problem> problems)
    {
        var options = CSharpParseOptions.Default
            .WithLanguageVersion(LanguageVersion.Latest)
            .WithDocumentationMode(DocumentationMode.None);
        foreach (var file in files)
        {
            if (!file.EndsWith(".cs", StringComparison.OrdinalIgnoreCase))
                continue;
            string text;
            try
            {
                text = File.ReadAllText(file);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                problems.Add(new Wf3Problem(file, e.Message));
                continue;
            }
            var tree = CSharpSyntaxTree.ParseText(text, options, file);
            Units.Add((file, tree.GetCompilationUnitRoot()));
            AddTree(file, tree.GetCompilationUnitRoot());
        }
    }

    private void AddTree(string file, CompilationUnitSyntax unit)
    {
        var usings = unit.Usings.Where(u => u.Alias is null && u.Name is not null).Select(u => u.Name!.ToString()).ToList();
        foreach (var declaration in unit.DescendantNodes().OfType<ClassDeclarationSyntax>())
        {
            var names = new List<string>();
            var localUsings = new List<string>(usings);
            for (SyntaxNode? parent = declaration.Parent; parent is not null; parent = parent.Parent)
            {
                if (parent is BaseNamespaceDeclarationSyntax ns)
                {
                    names.Insert(0, ns.Name.ToString());
                    localUsings.AddRange(ns.Usings.Where(u => u.Alias is null && u.Name is not null).Select(u => u.Name!.ToString()));
                }
                else if (parent is TypeDeclarationSyntax outer)
                {
                    names.Insert(0, outer.Identifier.Text);
                }
            }
            var name = declaration.Identifier.Text;
            var namespaceName = string.Join('.', names);
            var fullName = namespaceName.Length == 0 ? name : $"{namespaceName}.{name}";
            if (!byFullName.TryGetValue(fullName, out var cls))
            {
                cls = new SourceClass { Name = name, Namespace = namespaceName };
                byFullName[fullName] = cls;
                if (!byName.TryGetValue(name, out var list))
                    byName[name] = list = [];
                list.Add(cls);
            }
            cls.Parts.Add((file, declaration));
            foreach (var u in localUsings)
                cls.Usings.Add(u);
            if (cls.BaseType is null && declaration.BaseList?.Types.FirstOrDefault() is { } first)
                cls.BaseType = first.Type.ToString();
            ReadMembers(cls, file, declaration);
        }
    }

    private static void ReadMembers(SourceClass cls, string file, ClassDeclarationSyntax declaration)
    {
        foreach (var member in declaration.Members)
        {
            switch (member)
            {
                case FieldDeclarationSyntax field:
                    var type = field.Declaration.Type.ToString();
                    foreach (var variable in field.Declaration.Variables)
                    {
                        if (DependencyProperty(variable) is { } dp)
                            cls.DependencyProperties.Add(dp);
                        else if (!field.Modifiers.Any(SyntaxKind.ConstKeyword) && !field.Modifiers.Any(SyntaxKind.StaticKeyword))
                            cls.Fields.Add(new Wf3Field(variable.Identifier.Text, type));
                    }
                    break;
                case MethodDeclarationSyntax method:
                    cls.Methods.Add(method.Identifier.Text);
                    if (method.Identifier.Text == "Execute" && method.Modifiers.Any(SyntaxKind.OverrideKeyword))
                        cls.OverridesExecute = true;
                    if (method.Identifier.Text == "InitializeComponent" && method.ParameterList.Parameters.Count == 0
                        && method.Body is not null
                        && method.Body.DescendantNodes().OfType<IdentifierNameSyntax>().Any(i => i.Identifier.Text == "CanModifyActivities"))
                        cls.Designer = (file, method);
                    break;
            }
        }
        if (declaration.DescendantNodes().OfType<IdentifierNameSyntax>().Any(i => i.Identifier.Text == "WorkflowChanges"))
            cls.UsesWorkflowChanges = true;
    }

    /// <summary>`static readonly DependencyProperty XProperty = DependencyProperty.Register("X", typeof(T), …)`.</summary>
    private static Wf3Field? DependencyProperty(VariableDeclaratorSyntax variable)
    {
        if (variable.Initializer?.Value is not InvocationExpressionSyntax invocation
            || invocation.Expression is not MemberAccessExpressionSyntax access
            || access.Name.Identifier.Text is not ("Register" or "RegisterAttached")
            || Catalog.ShortName(access.Expression.ToString()) != "DependencyProperty")
            return null;
        var arguments = invocation.ArgumentList.Arguments;
        var name = arguments.ElementAtOrDefault(0)?.Expression switch
        {
            LiteralExpressionSyntax literal when literal.IsKind(SyntaxKind.StringLiteralExpression) => literal.Token.ValueText,
            InvocationExpressionSyntax { Expression: IdentifierNameSyntax { Identifier.Text: "nameof" } } nameOf =>
                Catalog.ShortName(nameOf.ArgumentList.Arguments[0].Expression.ToString()),
            _ => variable.Identifier.Text.EndsWith("Property", StringComparison.Ordinal)
                ? variable.Identifier.Text[..^"Property".Length]
                : variable.Identifier.Text,
        };
        var type = arguments.ElementAtOrDefault(1)?.Expression is TypeOfExpressionSyntax typeOf ? typeOf.Type.ToString() : "object";
        return new Wf3Field(name, type, true);
    }

    /// <summary>
    /// The class a type name written in `context` (or anywhere when null) refers to: its full
    /// name, then its namespace, enclosing namespaces and usings, then a unique short name.
    /// </summary>
    public SourceClass? Find(string written, SourceClass? context = null)
    {
        var name = Catalog.StripGlobal(written);
        var lt = name.IndexOf('<', StringComparison.Ordinal);
        if (lt >= 0)
            name = name[..lt];
        if (byFullName.TryGetValue(name, out var exact))
            return exact;
        if (context is not null)
        {
            for (var ns = context.Namespace; ns.Length > 0; ns = ns.Contains('.', StringComparison.Ordinal) ? ns[..ns.LastIndexOf('.')] : "")
            {
                if (byFullName.TryGetValue($"{ns}.{name}", out var found))
                    return found;
            }
            foreach (var u in context.Usings)
            {
                if (byFullName.TryGetValue($"{u}.{name}", out var found))
                    return found;
            }
        }
        if (name.Contains('.', StringComparison.Ordinal))
            return null;
        return byName.TryGetValue(name, out var candidates) && candidates.Count == 1 ? candidates[0] : null;
    }
}
