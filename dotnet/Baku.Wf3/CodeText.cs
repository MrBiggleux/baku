// Helpers of the C# generator: source text copied from the WF3 projects (re-indented, regions
// and namespaces of the old projects removed), WF3 types it still uses, identifiers, literals.
using System.Globalization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Baku.Wf3;

internal static class CodeText
{
    /// <summary>
    /// Types and members of Windows Workflow Foundation 3 that code copied into the new project
    /// cannot use (beside the activity types of the catalog): base classes, event arguments,
    /// runtime services, and members a workflow inherits from `Activity`.
    /// </summary>
    private static readonly HashSet<string> WorkflowNames = new(StringComparer.Ordinal)
    {
        "Activity", "CompositeActivity", "ExternalDataEventArgs", "ConditionalEventArgs", "ActivityExecutionContext",
        "ActivityExecutionStatus", "ActivityExecutionStatusChangedEventArgs", "ActivityExecutionContextManager",
        "DependencyProperty", "DependencyObject", "ActivityBind", "WorkflowParameterBinding", "CodeCondition",
        "ActivityCondition", "RuleConditionReference", "RuleSetReference", "RuleSet", "RuleDefinitions",
        "RuleValidation", "RuleExecution", "WorkflowQueuingService", "WorkflowQueue", "QueueEventArgs",
        "WorkflowEnvironment", "WorkflowChanges", "WorkflowRuntime", "WorkflowInstance", "ExternalDataExchange",
        "ExternalDataExchangeAttribute", "ExternalDataExchangeService", "CorrelationParameter", "CorrelationInitializer",
        "CorrelationAlias", "ReplicatorChildEventArgs", "GetActivityByName", "WorkflowInstanceId", "EnabledActivities",
        "ExecutionStatus", "GetValue", "SetValue", "CanModifyActivities", "InitializeComponent", "ActivityValidator",
        "WorkflowTerminatedException",
    };

    /// <summary>Usings the SDK adds itself (`ImplicitUsings` of the generated project).</summary>
    public static readonly HashSet<string> ImplicitUsings = new(StringComparer.Ordinal)
    {
        "System", "System.Collections.Generic", "System.IO", "System.Linq", "System.Net.Http", "System.Threading",
        "System.Threading.Tasks",
    };

    /// <summary>WF3 names (types, inherited members, activity fields) `node` uses, in order, once each.</summary>
    public static List<string> WorkflowUses(SyntaxNode? node, IReadOnlySet<string> activityNames)
    {
        var found = new List<string>();
        if (node is null)
            return found;
        foreach (var name in node.DescendantNodesAndSelf().OfType<SimpleNameSyntax>())
        {
            var text = name.Identifier.Text;
            if ((WorkflowNames.Contains(text) || Catalog.TryGet(text, out _, out _) || activityNames.Contains(text)) && !found.Contains(text))
                found.Add(text);
        }
        foreach (var qualified in node.DescendantNodesAndSelf().Where(n => n is QualifiedNameSyntax or MemberAccessExpressionSyntax))
        {
            var text = Catalog.StripGlobal(qualified.ToString());
            if (text.StartsWith("System.Workflow", StringComparison.Ordinal) && !found.Contains("System.Workflow"))
                found.Add("System.Workflow");
        }
        return found;
    }

    /// <summary>`IdentifierName`s of `node` named `name` (a parameter, a local).</summary>
    public static bool Uses(SyntaxNode? node, string name) =>
        node is not null && node.DescendantNodesAndSelf().OfType<IdentifierNameSyntax>().Any(i => i.Identifier.Text == name);

    /// <summary>
    /// The full text of `node` (leading comments included, `#region` lines removed) as lines
    /// indented relative to its own line, trailing spaces and blank first and last lines removed.
    /// `original`: the node in its file, for the indentation of its line (`node` may be rewritten).
    /// </summary>
    public static List<string> LinesOf(SyntaxNode node, SyntaxNode original)
    {
        var column = IndentOf(original.GetFirstToken());
        var lines = new List<string>();
        foreach (var raw in node.ToFullString().Split('\n'))
        {
            if (IsRegion(raw))
                continue;
            var line = ExpandTabs(raw.TrimEnd('\r', ' ', '\t'));
            var spaces = line.Length - line.TrimStart(' ').Length;
            lines.Add(line[Math.Min(spaces, column)..]);
        }
        while (lines.Count > 0 && lines[0].Length == 0)
            lines.RemoveAt(0);
        while (lines.Count > 0 && lines[^1].Length == 0)
            lines.RemoveAt(lines.Count - 1);
        return lines;
    }

    /// <summary>The statements of a block (its inner lines), indented relative to the first one.</summary>
    public static List<string> InnerLines(BlockSyntax block)
    {
        var lines = LinesOf(block.WithoutLeadingTrivia(), block);
        if (lines.Count >= 2)
        {
            lines.RemoveAt(0);
            lines.RemoveAt(lines.Count - 1);
        }
        var indent = lines.Where(l => l.Length > 0).Select(l => l.Length - l.TrimStart(' ').Length).DefaultIfEmpty(0).Min();
        return [.. lines.Select(l => l.Length == 0 ? "" : l[indent..])];
    }

    /// <summary>Leading comments of a member (its doc comment), re-indented, regions removed.</summary>
    public static List<string> CommentLines(SyntaxNode member)
    {
        var lines = new List<string>();
        foreach (var raw in member.GetLeadingTrivia().ToFullString().Split('\n'))
        {
            var line = raw.Trim();
            if (line.Length > 0 && !IsRegion(line))
                lines.Add(line);
        }
        return lines;
    }

    private static bool IsRegion(string line)
    {
        var trimmed = line.TrimStart();
        return trimmed.StartsWith("#region", StringComparison.Ordinal) || trimmed.StartsWith("#endregion", StringComparison.Ordinal);
    }

    private static int IndentOf(SyntaxToken token)
    {
        var text = token.SyntaxTree?.GetText();
        if (text is null)
            return 0;
        var line = text.Lines.GetLineFromPosition(token.SpanStart).ToString();
        var expanded = ExpandTabs(line);
        return expanded.Length - expanded.TrimStart(' ').Length;
    }

    private static string ExpandTabs(string line)
    {
        var tabs = 0;
        while (tabs < line.Length && (line[tabs] == '\t' || line[tabs] == ' '))
            tabs++;
        return tabs == 0 ? line : line[..tabs].Replace("\t", "    ", StringComparison.Ordinal) + line[tabs..];
    }

    /// <summary>`Name` as an identifier starting with a capital (`validateOrder` → `ValidateOrder`).</summary>
    public static string Pascal(string name)
    {
        var id = Identifier(name);
        return id.Length == 0 ? "Activity" : char.ToUpperInvariant(id[0]) + id[1..];
    }

    /// <summary>`Name` as an identifier starting with a small letter (`IOrderService` → `orderService`).</summary>
    public static string Camel(string name)
    {
        var id = Identifier(name);
        if (id.Length > 1 && id[0] == 'I' && char.IsUpper(id[1]))
            id = id[1..];
        var camel = id.Length == 0 ? "value" : char.ToLowerInvariant(id[0]) + id[1..];
        return SyntaxFacts.GetKeywordKind(camel) != SyntaxKind.None ? "@" + camel : camel;
    }

    /// <summary>Letters, digits and `_` of `name`, never starting with a digit.</summary>
    public static string Identifier(string name)
    {
        var chars = name.Where(c => char.IsLetterOrDigit(c) || c == '_').ToArray();
        var id = new string(chars);
        return id.Length > 0 && char.IsDigit(id[0]) ? "_" + id : id;
    }

    /// <summary>A name not in `used` (`name`, `name2`, `name3`…), added to it.</summary>
    public static string Unique(string name, ISet<string> used)
    {
        var candidate = name;
        for (var i = 2; !used.Add(candidate); i++)
            candidate = name + i.ToString(CultureInfo.InvariantCulture);
        return candidate;
    }

    /// <summary>A literal property value of a WF3 activity as a C# expression of type `type` (as written).</summary>
    public static string Literal(string value, string? type)
    {
        var shortType = type is null ? null : Catalog.ShortName(type).TrimEnd('?');
        var invariant = CultureInfo.InvariantCulture;
        switch (shortType)
        {
            case "string" or "String":
                return SymbolDisplay.FormatLiteral(value, true);
            case "char" or "Char" when value.Length == 1:
                return SymbolDisplay.FormatLiteral(value[0], true);
            case "bool" or "Boolean" when bool.TryParse(value, out var b):
                return b ? "true" : "false";
            case "decimal" or "Decimal" when decimal.TryParse(value, NumberStyles.Number, invariant, out _):
                return value + "m";
            case "double" or "Double" when double.TryParse(value, NumberStyles.Float, invariant, out _):
                return value.Contains('.', StringComparison.Ordinal) ? value : value + ".0";
            case "float" or "Single" when float.TryParse(value, NumberStyles.Float, invariant, out _):
                return value + "f";
            case "long" or "Int64" when long.TryParse(value, NumberStyles.Integer, invariant, out _):
                return value + "L";
            case "int" or "Int32" or "short" or "Int16" or "byte" or "Byte" when long.TryParse(value, NumberStyles.Integer, invariant, out _):
                return value;
            case "TimeSpan" when TimeSpan.TryParse(value, invariant, out var span):
                return Duration(span);
        }
        if (shortType is null && (long.TryParse(value, NumberStyles.Integer, invariant, out _) || value is "true" or "false"))
            return value;
        // An enum member (`Type.Member`) as the reader keeps it, for an enum-typed property.
        if (shortType is not null && value.Split('.') is [var owner, var member] && SyntaxFacts.IsValidIdentifier(owner) && SyntaxFacts.IsValidIdentifier(member))
            return value;
        return SymbolDisplay.FormatLiteral(value, true);
    }

    /// <summary>A duration as the most readable `TimeSpan` expression (`TimeSpan.FromDays(2)`).</summary>
    public static string Duration(TimeSpan span)
    {
        var invariant = CultureInfo.InvariantCulture;
        if (span == TimeSpan.Zero)
            return "TimeSpan.Zero";
        if (span.Ticks % TimeSpan.TicksPerDay == 0)
            return $"TimeSpan.FromDays({(span.Ticks / TimeSpan.TicksPerDay).ToString(invariant)})";
        if (span.Ticks % TimeSpan.TicksPerHour == 0)
            return $"TimeSpan.FromHours({(span.Ticks / TimeSpan.TicksPerHour).ToString(invariant)})";
        if (span.Ticks % TimeSpan.TicksPerMinute == 0)
            return $"TimeSpan.FromMinutes({(span.Ticks / TimeSpan.TicksPerMinute).ToString(invariant)})";
        if (span.Ticks % TimeSpan.TicksPerSecond == 0)
            return $"TimeSpan.FromSeconds({(span.Ticks / TimeSpan.TicksPerSecond).ToString(invariant)})";
        if (span.Ticks % TimeSpan.TicksPerMillisecond == 0)
            return $"TimeSpan.FromMilliseconds({(span.Ticks / TimeSpan.TicksPerMillisecond).ToString(invariant)})";
        return $"TimeSpan.Parse({SymbolDisplay.FormatLiteral(span.ToString("c", invariant), true)}, System.Globalization.CultureInfo.InvariantCulture)";
    }
}

/// <summary>
/// Removes the namespaces of the WF3 projects from qualified names
/// (`Contoso.Orders.Activities.OrderEventArgs` → `OrderEventArgs`): the types they name are
/// copied into the new project's namespace.
/// </summary>
internal sealed class NamespaceStripper(IReadOnlySet<string> namespaces) : CSharpSyntaxRewriter
{
    private bool IsStripped(SyntaxNode left) => namespaces.Contains(Catalog.StripGlobal(left.ToString().Replace(" ", "", StringComparison.Ordinal)));

    public override SyntaxNode? VisitQualifiedName(QualifiedNameSyntax node) =>
        IsStripped(node.Left) ? Visit(node.Right)!.WithTriviaFrom(node) : base.VisitQualifiedName(node);

    public override SyntaxNode? VisitMemberAccessExpression(MemberAccessExpressionSyntax node) =>
        IsStripped(node.Expression) ? Visit(node.Name)!.WithTriviaFrom(node) : base.VisitMemberAccessExpression(node);

    public T Strip<T>(T node) where T : SyntaxNode => (T)Visit(node)!;

    /// <summary>A type as written, without the old namespaces.</summary>
    public string Type(string written)
    {
        var type = SyntaxFactory.ParseTypeName(written);
        return Strip(type).ToString();
    }
}
