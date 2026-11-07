// The members of the workflow class copied into the generated one: its state (fields,
// properties; dependency properties become auto-properties), its constructor (with the local
// services), its handlers (rewritten: no `sender`, conditions return their result, events take
// their arguments) and other methods. A member using WF3 is commented out with a TODO. For CoreWF
// the class is the workflow's data: no services, no RunAsync, and the members the activities use
// are internal.
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Baku.Wf3;

internal sealed partial class WorkflowConverter
{
    private void WriteMembers(CodeWriter w, CodeWriter? run)
    {
        var all = parts.SelectMany(p => p.Members).ToList();
        var originalConstructor = all.OfType<ConstructorDeclarationSyntax>()
            .FirstOrDefault(c => !c.Modifiers.Any(SyntaxKind.StaticKeyword) && c.ParameterList.Parameters.Count == 0);
        var dependencyProperties = cls?.DependencyProperties.Select(p => p.Name).ToHashSet(StringComparer.Ordinal) ?? [];
        var constructorWritten = false;
        var runWritten = false;
        var first = true;
        var previousField = false;
        // Fields stay together, unless a comment starts a new group.
        void Separate(bool field, bool comment = false)
        {
            if (!first && (!(field && previousField) || comment))
                Blank(w);
            first = false;
            previousField = field;
        }
        void ConstructorSlot(ConstructorDeclarationSyntax? original)
        {
            if (constructorWritten)
                return;
            constructorWritten = true;
            var constructor = new CodeWriter();
            if (WriteConstructor(constructor, original))
            {
                Separate(false);
                w.Append(constructor);
            }
            if (stateMachine && !coreWf)
            {
                Separate(false);
                var initial = workflow.Root.Property("InitialStateName") ?? LeafStates().FirstOrDefault()?.Name;
                w.Line("/// <summary>The current state: set it to resume an instance saved while it waited.</summary>");
                w.Line($"public {stateEnum} {stateProperty} {{ get; set; }}{(initial is null ? "" : $" = {stateEnum}.{initial};")}");
            }
        }
        void RunSlot()
        {
            ConstructorSlot(null);
            if (runWritten || run is null)
                return;
            runWritten = true;
            Separate(false);
            w.Append(run);
        }

        foreach (var member in all)
        {
            switch (member)
            {
                case FieldDeclarationSyntax field:
                    if (field.Declaration.Variables.All(v => activityNames.Contains(v.Identifier.Text) || IsDependencyRegistration(v)))
                        continue;
                    Separate(true, CodeText.CommentLines(field).Count > 0);
                    CopyOrComment(w, field, "The field");
                    break;
                case ConstructorDeclarationSyntax constructor when constructor == originalConstructor:
                    ConstructorSlot(constructor);
                    break;
                case ConstructorDeclarationSyntax constructor when constructor.Modifiers.Any(SyntaxKind.StaticKeyword):
                    if (originalConstructor is null)
                        ConstructorSlot(null);
                    Separate(false);
                    CopyOrComment(w, constructor, "The static constructor");
                    break;
                case ConstructorDeclarationSyntax constructor:
                    if (originalConstructor is null)
                        ConstructorSlot(null);
                    Separate(false);
                    CommentOut(w, constructor, constructor, "A constructor with parameters", "WF3 created workflows with the parameterless constructor");
                    break;
                case MethodDeclarationSyntax method:
                    RunSlot();
                    if (method.Identifier.Text == "InitializeComponent" && method.ParameterList.Parameters.Count == 0)
                        continue;
                    Separate(false);
                    if (handlers.TryGetValue(method.Identifier.Text, out var handler) && handler.Syntax == method)
                        WriteHandler(w, handler);
                    else
                        WriteMethod(w, method);
                    break;
                case PropertyDeclarationSyntax property when dependencyProperties.Contains(property.Identifier.Text):
                    if (originalConstructor is null)
                        ConstructorSlot(null);
                    Separate(false);
                    w.Lines(CodeText.CommentLines(property));
                    w.Line($"{Expose(property).Modifiers} {context.Stripper.Type(property.Type.ToString())} {property.Identifier.Text} {{ get; set; }}");
                    break;
                default:
                    if (originalConstructor is null)
                        ConstructorSlot(null);
                    Separate(false);
                    CopyOrComment(w, member, "The member");
                    break;
            }
        }
        RunSlot();
    }

    /// <summary>The constructor: the services and the events object, then the statements of the original one. False when there is none.</summary>
    private bool WriteConstructor(CodeWriter w, ConstructorDeclarationSyntax? original)
    {
        var dependencies = Dependencies();
        var statements = original?.Body?.Statements
            .Where(s => s is not ExpressionStatementSyntax { Expression: InvocationExpressionSyntax invocation }
                || invocation.Expression.ToString() is not ("InitializeComponent" or "this.InitializeComponent"))
            .ToList() ?? [];
        if (dependencies.Count == 0 && statements.Count == 0)
            return false;
        foreach (var service in services.Values.Where(_ => !coreWf))
        {
            w.Todo("local-service",
                $"{service.Type} was a local service of WF3 (added to its ExternalDataExchangeService): pass the host's implementation here."
                + (service.Source is null ? $" {service.Type} is not in the sources of the project: declare it in the new one." : ""),
                null, service.Written);
        }
        if (original is not null)
            w.Lines(CodeText.CommentLines(original));
        w.Open($"public {className}({string.Join(", ", dependencies.Select(d => $"{d.Type} {d.Field}"))})");
        foreach (var (_, field) in dependencies)
            w.Line($"this.{field} = {field};");
        foreach (var statement in statements)
        {
            var uses = CodeText.WorkflowUses(statement, activityNames);
            if (uses.Count > 0)
            {
                w.Todo("handler-body", $"This statement of the constructor uses Windows Workflow Foundation 3 ({string.Join(", ", uses)}): rewrite it.", null, string.Join(", ", uses));
                foreach (var line in CodeText.LinesOf(statement, statement))
                    w.Line("// " + line);
            }
            else
            {
                w.Lines(CodeText.LinesOf(context.Stripper.Strip(statement), statement));
            }
        }
        w.Close();
        return true;
    }

    private static bool IsDependencyRegistration(VariableDeclaratorSyntax variable) =>
        variable.Initializer?.Value is InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax access }
        && access.Name.Identifier.Text is "Register" or "RegisterAttached"
        && Catalog.ShortName(access.Expression.ToString()) == "DependencyProperty";

    /// <summary>The member as is (old namespaces removed), or commented out when it uses WF3.</summary>
    private void CopyOrComment(CodeWriter w, MemberDeclarationSyntax member, string what)
    {
        var uses = CodeText.WorkflowUses(member, activityNames);
        if (uses.Count == 0)
            w.Lines(CodeText.LinesOf(context.Stripper.Strip(Expose(member)), member));
        else
            CommentOut(w, member, member, what, $"it uses Windows Workflow Foundation 3 ({string.Join(", ", uses)})");
    }

    private static void CommentOut(CodeWriter w, MemberDeclarationSyntax member, SyntaxNode original, string what, string why)
    {
        var name = MemberNames(member).FirstOrDefault() ?? (member as ConstructorDeclarationSyntax)?.Identifier.Text ?? "";
        w.Todo("handler-body", $"{what} {name} is commented out below: {why}. Rewrite it.", null, name);
        foreach (var line in CodeText.LinesOf(member, original))
            w.Line(line.Length == 0 ? "//" : "// " + line);
    }

    /// <summary>A method that is not a handler: as is, or its body commented out when it uses WF3.</summary>
    private void WriteMethod(CodeWriter w, MethodDeclarationSyntax method)
    {
        var signature = CodeText.WorkflowUses(method.ReturnType, activityNames)
            .Concat(CodeText.WorkflowUses(method.ParameterList, activityNames))
            .Distinct(StringComparer.Ordinal)
            .ToList();
        if (method.Modifiers.Any(SyntaxKind.OverrideKeyword))
        {
            CommentOut(w, method, method, "The override", "it overrides a method of the WF3 base class, which the new class does not have");
            return;
        }
        if (signature.Count > 0)
        {
            CommentOut(w, method, method, "The method", $"its signature uses Windows Workflow Foundation 3 ({string.Join(", ", signature)})");
            return;
        }
        var uses = CodeText.WorkflowUses((SyntaxNode?)method.Body ?? method.ExpressionBody, activityNames);
        if (uses.Count == 0)
        {
            w.Lines(CodeText.LinesOf(context.Stripper.Strip(Expose(method)), method));
            return;
        }
        BrokenBody(w, Expose(method), method, $"{method.Identifier.Text} uses Windows Workflow Foundation 3 ({string.Join(", ", uses)})", null);
    }

    /// <summary>The signature of `modified`, then a body made of a TODO, the original body as comments and a `throw`.</summary>
    private void BrokenBody(CodeWriter w, MethodDeclarationSyntax modified, MethodDeclarationSyntax original, string why, string? activity)
    {
        var header = modified.WithBody(null).WithExpressionBody(null).WithSemicolonToken(default);
        var lines = CodeText.LinesOf(context.Stripper.Strip(header), original);
        w.Lines(lines.Take(lines.Count - 1));
        w.Open(lines[^1]);
        w.Todo("handler-body", $"{why}: its original body is commented out below; rewrite it.", activity, original.Identifier.Text);
        if (original.Body is { } body)
        {
            foreach (var line in CodeText.InnerLines(body))
                w.Line(line.Length == 0 ? "//" : "// " + line);
        }
        else if (original.ExpressionBody is { } arrow)
        {
            w.Line("// " + arrow.ToString());
        }
        w.Line($"throw new NotImplementedException(\"{original.Identifier.Text}: see the TODO above.\");");
        w.Close();
    }

    /// <summary>What a handler reads and whether it can be rewritten (see <see cref="Handler"/>).</summary>
    private void Analyze(Handler handler)
    {
        var method = handler.Syntax!;
        var parameters = method.ParameterList.Parameters;
        var sender = parameters.Count > 0 ? parameters[0].Identifier.Text : null;
        var e = parameters.Count > 1 ? parameters[1].Identifier.Text : null;
        SyntaxNode? body = (SyntaxNode?)method.Body ?? method.ExpressionBody;
        var uses = CodeText.WorkflowUses(body, activityNames);
        var usesE = e is not null && CodeText.Uses(body, e);
        if (method.Modifiers.Any(SyntaxKind.OverrideKeyword))
            handler.Broken = $"{handler.Method} overrides a method of the WF3 base class";
        else if (uses.Count > 0)
            handler.Broken = $"{handler.Method} uses Windows Workflow Foundation 3 ({string.Join(", ", uses)})";
        else if (sender is not null && CodeText.Uses(body, sender))
            handler.Broken = $"{handler.Method} reads its sender, the WF3 activity that raised the event";
        if (handler.Broken is not null)
            return;
        switch (handler.Role)
        {
            case HandlerRole.Plain when usesE:
                var type = parameters[1].Type?.ToString();
                if (type is "EventArgs" or "System.EventArgs")
                    handler.PassesEventArgs = true;
                else
                    handler.Broken = $"{handler.Method} reads its {type} arguments, which came from WF3";
                break;
            case HandlerRole.Invoked:
                handler.PassesArgument = usesE;
                break;
            case HandlerRole.Condition:
                if (!RewriteCondition(handler, e))
                    handler.Broken = $"{handler.Method} uses its ConditionalEventArgs otherwise than setting Result";
                break;
        }
    }

    /// <summary>`e.Result = X;` becomes `return X;`; other bodies setting `e.Result` use a local `result`.</summary>
    private static bool RewriteCondition(Handler handler, string? e)
    {
        var method = handler.Syntax!;
        static bool IsResult(ExpressionSyntax expression, string? e) =>
            expression is MemberAccessExpressionSyntax { Expression: IdentifierNameSyntax target, Name.Identifier.Text: "Result" } && target.Identifier.Text == e;
        if (e is null)
            return false;
        if (method.ExpressionBody is { Expression: AssignmentExpressionSyntax arrow } && arrow.IsKind(SyntaxKind.SimpleAssignmentExpression)
            && IsResult(arrow.Left, e) && !CodeText.Uses(arrow.Right, e))
        {
            handler.ConditionExpression = arrow.Right.ToString();
            return true;
        }
        if (method.Body is not { } block)
            return false;
        if (block.Statements is [ExpressionStatementSyntax { Expression: AssignmentExpressionSyntax assignment } single]
            && assignment.IsKind(SyntaxKind.SimpleAssignmentExpression) && IsResult(assignment.Left, e) && !CodeText.Uses(assignment.Right, e))
        {
            handler.ConditionBody = block.ReplaceNode(single, SyntaxFactory.ParseStatement($"return {assignment.Right};").WithTriviaFrom(single));
            return true;
        }
        var references = block.DescendantNodes().OfType<IdentifierNameSyntax>().Where(i => i.Identifier.Text == e).ToList();
        if (references.Any(r => r.Parent is not MemberAccessExpressionSyntax { Name.Identifier.Text: "Result" } access || access.Expression != r))
            return false;
        var result = CodeText.Uses(block, "result") ? "conditionResult" : "result";
        var returns = block.DescendantNodes(n => n is not (LambdaExpressionSyntax or AnonymousMethodExpressionSyntax or LocalFunctionStatementSyntax))
            .OfType<ReturnStatementSyntax>().Where(r => r.Expression is null);
        var rewritten = block.ReplaceNodes(
            references.Select(r => (SyntaxNode)r.Parent!).Concat(returns),
            (original, _) => original is ReturnStatementSyntax
                ? SyntaxFactory.ParseStatement($"return {result};").WithTriviaFrom(original)
                : SyntaxFactory.IdentifierName(result).WithTriviaFrom(original));
        var indent = rewritten.Statements.FirstOrDefault()?.GetLeadingTrivia()
            ?? SyntaxFactory.TriviaList(SyntaxFactory.Whitespace(new string(' ', rewritten.CloseBraceToken.LeadingTrivia.ToFullString().Length + 4)));
        var statements = rewritten.Statements.Insert(0,
            SyntaxFactory.ParseStatement($"bool {result} = false;").WithLeadingTrivia(indent).WithTrailingTrivia(SyntaxFactory.EndOfLine("\n")));
        if (statements[^1] is not (ReturnStatementSyntax or ThrowStatementSyntax))
            statements = statements.Add(SyntaxFactory.ParseStatement($"return {result};").WithLeadingTrivia(indent).WithTrailingTrivia(SyntaxFactory.EndOfLine("\n")));
        handler.ConditionBody = rewritten.WithStatements(statements);
        return true;
    }

    private void WriteHandler(CodeWriter w, Handler handler)
    {
        var method = handler.Syntax!;
        var e = method.ParameterList.Parameters.Count > 1 ? method.ParameterList.Parameters[1].Identifier.Text : "e";
        var parameters = handler.Role switch
        {
            HandlerRole.Plain when handler.PassesEventArgs => $"EventArgs {e}",
            HandlerRole.Invoked when handler.PassesArgument => $"{handler.Args} {e}",
            _ => "",
        };
        var modified = Expose(method).WithParameterList(SyntaxFactory.ParseParameterList($"({parameters})").WithTriviaFrom(method.ParameterList));
        if (handler.Role == HandlerRole.Condition)
            modified = modified.WithReturnType(SyntaxFactory.ParseTypeName("bool").WithTriviaFrom(method.ReturnType));
        var activity = workflow.Root.Descendants().FirstOrDefault(a => a.Properties.Any(p => p.Value == handler.Method && p.Kind is Wf3PropertyKind.Handler or Wf3PropertyKind.CodeCondition))?.Name;
        if (handler.Broken is not null)
        {
            BrokenBody(w, modified, method, handler.Broken, activity);
            return;
        }
        if (handler.ConditionBody is not null)
            modified = modified.WithBody(handler.ConditionBody);
        else if (handler.ConditionExpression is not null)
            modified = modified.WithExpressionBody(method.ExpressionBody!.WithExpression(SyntaxFactory.ParseExpression(handler.ConditionExpression).WithTriviaFrom(method.ExpressionBody.Expression)));
        w.Lines(CodeText.LinesOf(context.Stripper.Strip(modified), method));
    }

    /// <summary>
    /// CoreWF: a private member the activities use (a handler, a bound field) made internal, since the activities
    /// are another class. Unchanged otherwise.
    /// </summary>
    private T Expose<T>(T member)
        where T : MemberDeclarationSyntax
    {
        if (!coreWf || !MemberNames(member).Any(exposed.Contains))
            return member;
        var modifiers = member.Modifiers;
        if (modifiers.Any(m => m.Kind() is SyntaxKind.PublicKeyword or SyntaxKind.InternalKeyword or SyntaxKind.ProtectedKeyword))
            return member;
        var internalKeyword = SyntaxFactory.Token(SyntaxKind.InternalKeyword);
        if (modifiers.FirstOrDefault(m => m.IsKind(SyntaxKind.PrivateKeyword)) is { RawKind: not 0 } privateKeyword)
            return (T)member.WithModifiers(modifiers.Replace(privateKeyword, internalKeyword.WithTriviaFrom(privateKeyword)));
        // No modifier: `internal` takes the leading trivia (comments, indentation) of the member.
        var trivia = member.GetLeadingTrivia();
        var bare = member.WithoutLeadingTrivia();
        return (T)bare.WithModifiers(bare.Modifiers.Insert(0, internalKeyword.WithTrailingTrivia(SyntaxFactory.Space))).WithLeadingTrivia(trivia);
    }
}
