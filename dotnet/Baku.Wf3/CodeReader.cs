// Code-only workflows: the `InitializeComponent()` the workflow designer writes, read statement
// by statement (syntax only). The designer's shape is regular:
//
//   this.x = new XxxActivity();                       an activity (a field of the class)
//   T helper = new T();                               a helper: ActivityBind, CodeCondition,
//                                                     RuleConditionReference, RuleSetReference,
//                                                     WorkflowParameterBinding
//   this.x.Name = "x";  this.x.Prop = value;          properties (`this.Prop`: the root's)
//   this.x.ExecuteCode += new EventHandler(this.M);   handlers
//   helper.Condition += new EventHandler<…>(this.M);  a code condition
//   this.x.SetBinding(T.PropProperty, (ActivityBind)helper);    a bind
//   this.x.ParameterBindings.Add(helper);             a parameter of a local service call
//   this.x.Activities.Add(this.y);                    the tree (`this.Activities`: the root's)
//
// Anything else is ignored (never guessed).
using System.Globalization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Baku.Wf3;

internal sealed class CodeReader(Types types)
{
    private sealed class Node
    {
        public required string Key { get; init; }
        public required Wf3Activity Activity { get; init; }
        public List<string> Children { get; } = [];
    }

    /// <summary>A helper object of `InitializeComponent`: its type and the members set on it.</summary>
    private sealed class Helper
    {
        public required string Type { get; init; }
        public Dictionary<string, string> Values { get; } = new(StringComparer.Ordinal);
        public string? Handler { get; set; }
        public Helper? Bind { get; set; }
        public string? BindValue => Values.TryGetValue("Name", out var name)
            ? Values.TryGetValue("Path", out var path) && path.Length > 0 ? $"{name}.{path}" : name
            : null;
    }

    private const string RootKey = "this";

    /// <summary>The workflow of a class whose designer file sets `CanModifyActivities`.</summary>
    public Wf3Workflow Read(SourceClass cls)
    {
        var (designerFile, method) = cls.Designer!.Value;
        var workflowBase = types.WorkflowBase(cls.BaseType, cls, 0);
        var rootType = cls.BaseType is null
            ? new ResolvedType("Activity", null, Wf3ActivityKind.Unknown)
            : types.Resolve(cls.BaseType, cls);
        var designerPart = cls.Parts.First(p => p.File == designerFile).Syntax;
        var root = new Node
        {
            Key = RootKey,
            Activity = new Wf3Activity
            {
                Name = cls.Name,
                Type = rootType.Type,
                FullType = rootType.FullType,
                Kind = rootType.Kind,
                Location = Location(designerFile, designerPart.Identifier),
            },
        };
        var nodes = new Dictionary<string, Node>(StringComparer.Ordinal) { [RootKey] = root };
        var helpers = new Dictionary<string, Helper>(StringComparer.Ordinal);
        var unknown = new List<Wf3Finding>();

        foreach (var statement in method.Body!.Statements)
        {
            switch (statement)
            {
                case LocalDeclarationStatementSyntax local:
                    foreach (var variable in local.Declaration.Variables)
                    {
                        if (Unwrap(variable.Initializer?.Value) is ObjectCreationExpressionSyntax creation)
                            helpers[variable.Identifier.Text] = new Helper { Type = Catalog.ShortName(creation.Type.ToString()) };
                    }
                    break;
                case ExpressionStatementSyntax { Expression: AssignmentExpressionSyntax assignment }:
                    Assign(assignment, cls, designerFile, nodes, helpers, unknown);
                    break;
                case ExpressionStatementSyntax { Expression: InvocationExpressionSyntax invocation }:
                    Invoke(invocation, nodes, helpers);
                    break;
            }
        }

        // The tree, from the root's `Activities.Add` calls; an activity added twice is kept once.
        var placed = new HashSet<string>(StringComparer.Ordinal);
        void Build(Node node)
        {
            foreach (var key in node.Children)
            {
                if (nodes.TryGetValue(key, out var child) && key != RootKey && placed.Add(key))
                {
                    node.Activity.Children.Add(child.Activity);
                    Build(child);
                }
            }
        }
        placed.Add(RootKey);
        Build(root);
        var name = root.Activity.Property("Name");
        if (name is not null)
        {
            root.Activity.Name = name;
            root.Activity.Properties.RemoveAll(p => p.Name == "Name");
        }

        var activityNames = new HashSet<string>(nodes.Keys, StringComparer.Ordinal);
        var workflow = new Wf3Workflow
        {
            Name = cls.Name,
            FullName = cls.FullName,
            Kind = Types.WorkflowKind(workflowBase),
            Source = Wf3Source.Code,
            File = designerFile,
            CodeFile = cls.Parts.Select(p => p.File).FirstOrDefault(f => f != designerFile),
            Root = root.Activity,
            Fields = Fields(cls, activityNames),
        };
        workflow.Findings.AddRange(unknown);
        return workflow;
    }

    /// <summary>Fields and dependency properties of the class, the designer's activity fields left out.</summary>
    public static List<Wf3Field> Fields(SourceClass? cls, IReadOnlySet<string> activityNames)
    {
        if (cls is null)
            return [];
        var fields = cls.Fields.Where(f => !activityNames.Contains(f.Name)).ToList();
        fields.AddRange(cls.DependencyProperties);
        return fields;
    }

    private void Assign(AssignmentExpressionSyntax assignment, SourceClass cls, string file,
        Dictionary<string, Node> nodes, Dictionary<string, Helper> helpers, List<Wf3Finding> unknown)
    {
        var target = Path(assignment.Left);
        if (target is null)
            return;
        var value = Unwrap(assignment.Right);

        // this.x = new XxxActivity();
        if (target.Count == 2 && target[0] == RootKey && value is ObjectCreationExpressionSyntax creation
            && assignment.IsKind(SyntaxKind.SimpleAssignmentExpression))
        {
            var written = creation.Type.ToString();
            var resolved = types.Resolve(written, cls);
            var key = target[1];
            nodes[key] = new Node
            {
                Key = key,
                Activity = new Wf3Activity
                {
                    Name = key,
                    Type = resolved.Type,
                    FullType = resolved.FullType,
                    Kind = resolved.Kind,
                    Location = Location(file, creation.NewKeyword),
                },
            };
            if (resolved.Kind == Wf3ActivityKind.Unknown)
                unknown.Add(new Wf3Finding(Wf3FindingCode.UnknownType, Wf3Severity.Warning, key, Catalog.StripGlobal(written)));
            return;
        }

        // Owner of the member: the root (`this.Prop`), an activity (`this.x.Prop`) or a helper.
        Node? node = null;
        Helper? helper = null;
        int memberStart;
        if (target[0] == RootKey && target.Count >= 3 && nodes.TryGetValue(target[1], out var activityNode))
        {
            node = activityNode;
            memberStart = 2;
        }
        else if (target[0] == RootKey && target.Count >= 2)
        {
            node = nodes[RootKey];
            memberStart = 1;
        }
        else if (helpers.TryGetValue(target[0], out var found) && target.Count >= 2)
        {
            helper = found;
            memberStart = 1;
        }
        else
        {
            return;
        }
        var member = string.Join('.', target.Skip(memberStart));

        if (assignment.IsKind(SyntaxKind.AddAssignmentExpression))
        {
            var handler = HandlerName(value);
            if (handler is null)
                return;
            if (helper is not null)
                helper.Handler = handler;
            else
                node!.Activity.Properties.Add(new Wf3Property(member, handler, Wf3PropertyKind.Handler));
            return;
        }
        if (!assignment.IsKind(SyntaxKind.SimpleAssignmentExpression))
            return;

        if (helper is not null)
        {
            helper.Values[member] = Literal(value) ?? value?.ToString() ?? "";
            return;
        }
        if (member == "CanModifyActivities" || value is null || value.IsKind(SyntaxKind.NullLiteralExpression))
            return;
        if (member == "Name" && node!.Key != RootKey && Literal(value) is { } activityName)
        {
            node.Activity.Name = activityName;
            return;
        }
        if (Property(member, value, helpers) is { } property)
            node!.Activity.Properties.Add(property);
    }

    private static void Invoke(InvocationExpressionSyntax invocation, Dictionary<string, Node> nodes, Dictionary<string, Helper> helpers)
    {
        var path = Path(invocation.Expression);
        if (path is null || path.Count < 2)
            return;
        var arguments = invocation.ArgumentList.Arguments.Select(a => Unwrap(a.Expression)).ToList();
        var methodName = path[^1];
        var owner = path.Take(path.Count - 1).ToList();

        // this.x.Activities.Add(this.y) / this.Activities.Add(this.y)
        if (methodName == "Add" && owner.Count >= 2 && owner[^1] == "Activities" && owner[0] == RootKey
            && arguments.Count == 1 && Path(arguments[0]) is [RootKey, var childKey])
        {
            var parentKey = owner.Count == 2 ? RootKey : owner[1];
            if (owner.Count <= 3 && nodes.TryGetValue(parentKey, out var parent))
                parent.Children.Add(childKey);
            return;
        }

        // this.x.ParameterBindings.Add(workflowparameterbinding1)
        if (methodName == "Add" && owner.Count == 3 && owner[0] == RootKey && owner[2] == "ParameterBindings"
            && nodes.TryGetValue(owner[1], out var callNode) && arguments.Count == 1
            && arguments[0] is IdentifierNameSyntax bindingName && helpers.TryGetValue(bindingName.Identifier.Text, out var binding))
        {
            var parameter = binding.Values.GetValueOrDefault("ParameterName", "");
            var name = $"ParameterBindings.{parameter}";
            if (binding.Bind?.BindValue is { } bound)
                callNode.Activity.Properties.Add(new Wf3Property(name, bound, Wf3PropertyKind.Bind));
            else if (binding.Values.TryGetValue("Value", out var literal))
                callNode.Activity.Properties.Add(new Wf3Property(name, literal, Wf3PropertyKind.Literal));
            return;
        }

        // x.SetBinding(T.PropProperty, (ActivityBind)activitybind1)
        if (methodName == "SetBinding" && arguments.Count == 2 && arguments[1] is IdentifierNameSyntax bindLocal
            && helpers.TryGetValue(bindLocal.Identifier.Text, out var bind))
        {
            var propertyField = Path(arguments[0])?[^1] ?? arguments[0]!.ToString();
            var propertyName = propertyField.EndsWith("Property", StringComparison.Ordinal) ? propertyField[..^"Property".Length] : propertyField;
            if (owner.Count == 1 && helpers.TryGetValue(owner[0], out var bindingOwner))
            {
                bindingOwner.Bind = bind;
            }
            else if (owner[0] == RootKey && bind.BindValue is { } value)
            {
                var node = owner.Count == 1 ? nodes[RootKey] : nodes.GetValueOrDefault(owner[1]);
                node?.Activity.Properties.Add(new Wf3Property(propertyName, value, Wf3PropertyKind.Bind));
            }
        }
    }

    /// <summary>A property value: a literal, a type, a condition, a rule set reference, a bind.</summary>
    private static Wf3Property? Property(string member, ExpressionSyntax value, Dictionary<string, Helper> helpers)
    {
        if (value is TypeOfExpressionSyntax typeOf)
            return new Wf3Property(member, Catalog.StripGlobal(typeOf.Type.ToString()), Wf3PropertyKind.Type);
        if (value is IdentifierNameSyntax identifier && helpers.TryGetValue(identifier.Identifier.Text, out var helper))
        {
            return helper.Type switch
            {
                "CodeCondition" when helper.Handler is not null => new Wf3Property(member, helper.Handler, Wf3PropertyKind.CodeCondition),
                "RuleConditionReference" when helper.Values.TryGetValue("ConditionName", out var condition) =>
                    new Wf3Property(member, condition, Wf3PropertyKind.RuleCondition),
                "RuleSetReference" when helper.Values.TryGetValue("RuleSetName", out var ruleSet) =>
                    new Wf3Property(member, ruleSet, Wf3PropertyKind.RuleSet),
                "ActivityBind" when helper.BindValue is { } bound => new Wf3Property(member, bound, Wf3PropertyKind.Bind),
                _ => null,
            };
        }
        return new Wf3Property(member, Literal(value) ?? value.ToString(), Wf3PropertyKind.Literal);
    }

    /// <summary>
    /// The text of a literal value: a string, a number, `true`, `TimeSpan.Parse("…")`, an enum
    /// member (`Type.Member`, without its namespace).
    /// </summary>
    private static string? Literal(ExpressionSyntax? value)
    {
        switch (Unwrap(value))
        {
            case LiteralExpressionSyntax literal:
                return literal.Token.Value switch
                {
                    string s => s,
                    bool b => b ? "true" : "false",
                    IFormattable f => f.ToString(null, CultureInfo.InvariantCulture),
                    _ => literal.Token.ValueText,
                };
            case PrefixUnaryExpressionSyntax { RawKind: (int)SyntaxKind.UnaryMinusExpression } negative when Literal(negative.Operand) is { } number:
                return "-" + number;
            case InvocationExpressionSyntax invocation
                when invocation.Expression is MemberAccessExpressionSyntax { Name.Identifier.Text: "Parse" } parse
                     && Catalog.ShortName(parse.Expression.ToString()) == "TimeSpan"
                     && invocation.ArgumentList.Arguments.Count == 1:
                return Literal(invocation.ArgumentList.Arguments[0].Expression);
            case MemberAccessExpressionSyntax access when Path(access) is { Count: >= 2 } path && path[0] != RootKey:
                return $"{path[^2]}.{path[^1]}";
            default:
                return null;
        }
    }

    /// <summary>`new EventHandler(this.M)`, `new EventHandler<T>(this.M)`, `this.M` or `M`: `M`.</summary>
    private static string? HandlerName(ExpressionSyntax? value) => Unwrap(value) switch
    {
        ObjectCreationExpressionSyntax { ArgumentList.Arguments: [var argument] } => HandlerName(argument.Expression),
        MemberAccessExpressionSyntax access => access.Name.Identifier.Text,
        IdentifierNameSyntax identifier => identifier.Identifier.Text,
        _ => null,
    };

    /// <summary>`this.a.b` as [this, a, b]; null for anything but names and member accesses.</summary>
    private static List<string>? Path(ExpressionSyntax? expression)
    {
        switch (Unwrap(expression))
        {
            case ThisExpressionSyntax:
                return [RootKey];
            case IdentifierNameSyntax identifier:
                return [identifier.Identifier.Text];
            case AliasQualifiedNameSyntax alias:
                return [alias.Name.Identifier.Text];
            case MemberAccessExpressionSyntax access when Path(access.Expression) is { } left:
                left.Add(access.Name.Identifier.Text);
                return left;
            default:
                return null;
        }
    }

    /// <summary>Parentheses and casts removed: `((ActivityBind)(x))` is `x`.</summary>
    private static ExpressionSyntax? Unwrap(ExpressionSyntax? expression)
    {
        while (true)
        {
            switch (expression)
            {
                case ParenthesizedExpressionSyntax parenthesized:
                    expression = parenthesized.Expression;
                    continue;
                case CastExpressionSyntax cast:
                    expression = cast.Expression;
                    continue;
                default:
                    return expression;
            }
        }
    }

    private static Wf3Location Location(string file, SyntaxToken token)
    {
        var position = token.GetLocation().GetLineSpan().StartLinePosition;
        return new Wf3Location(file, position.Line + 1, position.Character + 1);
    }
}
