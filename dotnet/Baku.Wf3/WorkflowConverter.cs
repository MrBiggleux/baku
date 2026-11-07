// One workflow as plain C# (decisions W1, W7, W8): `<Name>.cs` (the class: its state, a
// constructor taking its local services, `RunAsync` translating the activity tree, the handlers),
// `<Name>.Rules.cs` (rule sets and declarative conditions as methods) and `<Name>.Events.cs` (the
// events it waits for). For CoreWF (WF-M3), the class becomes `<Name>Data` (its state, handlers
// and rules, serialisable) and the activity tree CoreWF activities built in C#
// (WorkflowConverter.CoreWf.cs). Every manual step is a `// TODO(wf3): …` comment, also returned
// with its line. This part plans the names and writes the files; the activities are in
// WorkflowConverter.Activities.cs, the copied members in WorkflowConverter.Members.cs.
using System.Globalization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Baku.Wf3;

internal sealed partial class WorkflowConverter
{
    private const string Token = "cancellationToken";

    private enum HandlerRole { Plain, Condition, Invoked }

    /// <summary>A handler method of the class and how the generated code calls it.</summary>
    private sealed class Handler
    {
        public required string Method { get; init; }
        public required HandlerRole Role { get; init; }
        /// <summary>Invoked: the type of the event's arguments.</summary>
        public string? Args { get; init; }
        public MethodDeclarationSyntax? Syntax { get; set; }
        /// <summary>Invoked: it reads its arguments, so it takes them (`(OrderEventArgs e)`).</summary>
        public bool PassesArgument { get; set; }
        /// <summary>Plain: it reads its `EventArgs`, so it keeps them (`(EventArgs e)`).</summary>
        public bool PassesEventArgs { get; set; }
        /// <summary>Why its body is commented out (it uses WF3), or null.</summary>
        public string? Broken { get; set; }
        /// <summary>Condition: the body rewritten to return the result.</summary>
        public BlockSyntax? ConditionBody { get; set; }
        public string? ConditionExpression { get; set; }

        public string Call(string? argument = null) => Role switch
        {
            HandlerRole.Invoked when PassesArgument => $"{Method}({argument})",
            HandlerRole.Plain when PassesEventArgs => $"{Method}(EventArgs.Empty)",
            _ => $"{Method}()",
        };
    }

    /// <summary>A local service the workflow calls (`CallExternalMethodActivity`), injected.</summary>
    private sealed record Service(string Written, string Type, string Field, SourceType? Source);

    /// <summary>An event the workflow waits for (`HandleExternalEventActivity`).</summary>
    private sealed record EventPlan(string Interface, string InterfaceType, string Event, string Args, string Name, string Field, string? Problem);

    private readonly ConversionContext context;
    private readonly Wf3Workflow workflow;
    private readonly SourceClass? cls;
    private readonly List<ClassDeclarationSyntax> parts;
    private readonly string ns;
    private readonly List<string> usings;
    private readonly HashSet<string> activityNames;
    /// <summary>Members of the generated class (copied and generated), for unique names.</summary>
    private readonly HashSet<string> members = new(StringComparer.Ordinal);
    private readonly Dictionary<string, Service> services = new(StringComparer.Ordinal);
    private readonly Dictionary<(string Interface, string Event), EventPlan> events = [];
    private readonly Dictionary<string, Handler> handlers = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> conditionMethods = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> ruleSetMethods = new(StringComparer.Ordinal);
    /// <summary>Methods generated for custom activities, after the copied ones.</summary>
    private readonly List<CodeWriter> extraMethods = [];
    /// <summary>Locals of the method being generated.</summary>
    private HashSet<string> locals = new(StringComparer.Ordinal);
    private string eventsField = "events";
    private bool persistenceReported;
    private readonly bool stateMachine;
    private string stateEnum = "";
    private string stateProperty = "State";
    /// <summary>State machine: the state whose case is being written.</summary>
    private string? currentState;
    private readonly string mainFile;
    /// <summary>The CoreWF target: the class keeps the data, the activities are built apart.</summary>
    private readonly bool coreWf;
    /// <summary>The generated class holding the members: the workflow (C#) or its data (CoreWF).</summary>
    private readonly string className;
    /// <summary>CoreWF: members the activities use (handlers, bound members), made internal when private.</summary>
    private readonly HashSet<string> exposed = new(StringComparer.Ordinal);

    public WorkflowConverter(ConversionContext context, Wf3Workflow workflow)
    {
        this.context = context;
        this.workflow = workflow;
        cls = context.Read.Sources.Find(workflow.FullName);
        parts = cls?.Parts.Where(p => p.File != workflow.File).Select(p => p.Syntax).ToList() ?? [];
        ns = cls?.Namespace ?? "";
        usings = cls?.Usings.ToList() ?? [];
        activityNames = workflow.Root.Descendants().Skip(1).Select(a => a.Name).ToHashSet(StringComparer.Ordinal);
        stateMachine = workflow.Kind == Wf3WorkflowKind.StateMachine;
        mainFile = workflow.Source == Wf3Source.Xoml ? workflow.File : workflow.CodeFile ?? workflow.File;
        coreWf = context.CoreWf;
        className = coreWf ? workflow.Name + "Data" : workflow.Name;
        members.Add(workflow.Name);
        members.Add(className);
        foreach (var member in parts.SelectMany(p => p.Members))
        {
            foreach (var name in MemberNames(member))
                members.Add(name);
        }
    }

    private static IEnumerable<string> MemberNames(MemberDeclarationSyntax member) => member switch
    {
        BaseFieldDeclarationSyntax field => field.Declaration.Variables.Select(v => v.Identifier.Text),
        PropertyDeclarationSyntax property => [property.Identifier.Text],
        MethodDeclarationSyntax method => [method.Identifier.Text],
        EventDeclarationSyntax e => [e.Identifier.Text],
        BaseTypeDeclarationSyntax type => [type.Identifier.Text],
        DelegateDeclarationSyntax d => [d.Identifier.Text],
        _ => [],
    };

    public (List<Wf3GeneratedFile> Files, List<Wf3Todo> Todos) Convert()
    {
        PlanServicesAndEvents();
        PlanRules();
        PlanHandlers();
        if (coreWf)
            return ConvertCoreWf();
        if (stateMachine)
        {
            stateEnum = workflow.Name + "State";
            stateProperty = members.Contains("State") ? CodeText.Unique("CurrentState", members) : "State";
            members.Add(stateProperty);
        }

        var files = new List<Wf3GeneratedFile>();
        var todos = new List<Wf3Todo>();
        void Add(CodeWriter writer, string fileName, Wf3FileKind kind, string? source)
        {
            var path = context.PathOf(context.FileName(fileName));
            files.Add(new Wf3GeneratedFile { Path = path, Text = writer.Text(), Kind = kind, Workflow = workflow.FullName, Source = source });
            todos.AddRange(writer.Todos(path));
        }
        Add(WorkflowFile(), workflow.Name + ".cs", Wf3FileKind.Workflow, mainFile);
        if (workflow.RulesFile is not null)
            Add(RulesFile(), workflow.Name + ".Rules.cs", Wf3FileKind.Rules, workflow.RulesFile);
        if (events.Count > 0)
        {
            context.UsesWorkflowEvent = true;
            Add(EventsFile(), workflow.Name + ".Events.cs", Wf3FileKind.Events, null);
        }
        return (files, todos);
    }

    // ---- Planning ------------------------------------------------------------------------------

    private void PlanServicesAndEvents()
    {
        foreach (var activity in workflow.Root.Descendants())
        {
            if (activity.Kind == Wf3ActivityKind.CallExternalMethod && activity.Property("InterfaceType") is { } written && !services.ContainsKey(written))
            {
                var source = context.Index.Find(TypeName(written), ns, usings);
                var type = source?.Name ?? Catalog.ShortName(TypeName(written));
                var field = CodeText.Camel(type);
                services[written] = new Service(written, type, members.Add(field) ? field : CodeText.Unique(field + "Service", members), source);
            }
        }
        foreach (var activity in workflow.Root.Descendants().Where(a => a.Kind == Wf3ActivityKind.HandleExternalEvent))
        {
            if (activity.Property("InterfaceType") is not { } written || activity.Property("EventName") is not { } eventName
                || events.ContainsKey((written, eventName)))
                continue;
            var source = context.Index.Find(TypeName(written), ns, usings);
            var interfaceType = source?.Name ?? Catalog.ShortName(TypeName(written));
            string? problem = null;
            var args = source is null ? null : EventArgsOf(source, eventName, 0);
            if (source is null)
                problem = $"{interfaceType} is not in the sources of the project: the type of {eventName}'s arguments is unknown.";
            else if (args is null)
                problem = $"The event {eventName} was not found in {interfaceType}, or its delegate is not an EventHandler: check the type of its arguments.";
            events[(written, eventName)] = new EventPlan(written, interfaceType, eventName, args ?? "EventArgs", CodeText.Pascal(eventName), "", problem);
        }
        if (events.Count > 0)
        {
            eventsField = CodeText.Unique("events", members);
            // Two interfaces with an event of the same name: the interface's name tells them apart.
            var names = new HashSet<string>(StringComparer.Ordinal);
            foreach (var key in events.Keys.ToList())
            {
                var plan = events[key];
                var name = events.Values.Count(e => e.Name == plan.Name) > 1 ? CodeText.Pascal(CodeText.Camel(plan.InterfaceType)) + plan.Name : plan.Name;
                name = CodeText.Unique(name, names);
                events[key] = plan with { Name = name, Field = CodeText.Camel(name) };
            }
        }
    }

    /// <summary>A type as the reader keeps it, without the XML prefix of a XOML `{x:Type p:Name}`.</summary>
    private static string TypeName(string written)
    {
        var colon = written.IndexOf(':', StringComparison.Ordinal);
        return colon > 0 && !written.Contains("::", StringComparison.Ordinal) ? written[(colon + 1)..].Trim() : written;
    }

    /// <summary>The type of the arguments of `eventName` declared in an interface (or one it extends).</summary>
    private string? EventArgsOf(SourceType iface, string eventName, int depth)
    {
        if (depth > 8 || iface.Declaration is not InterfaceDeclarationSyntax declaration)
            return null;
        foreach (var member in declaration.Members)
        {
            TypeSyntax? type = member switch
            {
                EventFieldDeclarationSyntax field when field.Declaration.Variables.Any(v => v.Identifier.Text == eventName) => field.Declaration.Type,
                EventDeclarationSyntax e when e.Identifier.Text == eventName => e.Type,
                _ => null,
            };
            if (type is null)
                continue;
            switch (type)
            {
                case GenericNameSyntax { Identifier.Text: "EventHandler", TypeArgumentList.Arguments: [var argument] }:
                    return context.Stripper.Type(argument.ToString());
                case IdentifierNameSyntax { Identifier.Text: "EventHandler" }:
                case QualifiedNameSyntax { Right.Identifier.Text: "EventHandler" } qualified when qualified.Right is IdentifierNameSyntax:
                    return "EventArgs";
            }
            if (context.Index.Find(type.ToString(), iface.Namespace, iface.Usings)?.Declaration is DelegateDeclarationSyntax { ParameterList.Parameters: [_, var args] } && args.Type is not null)
                return context.Stripper.Type(args.Type.ToString());
            return null;
        }
        foreach (var baseType in declaration.BaseList?.Types ?? [])
        {
            if (context.Index.Find(baseType.Type.ToString(), iface.Namespace, iface.Usings) is { } parent && EventArgsOf(parent, eventName, depth + 1) is { } found)
                return found;
        }
        return null;
    }

    /// <summary>The method of an interface (or one it extends) by name.</summary>
    private MethodDeclarationSyntax? MethodOf(SourceType? iface, string name, int depth = 0)
    {
        if (depth > 8 || iface?.Declaration is not InterfaceDeclarationSyntax declaration)
            return null;
        var method = declaration.Members.OfType<MethodDeclarationSyntax>().FirstOrDefault(m => m.Identifier.Text == name);
        if (method is not null)
            return method;
        foreach (var baseType in declaration.BaseList?.Types ?? [])
        {
            if (MethodOf(context.Index.Find(baseType.Type.ToString(), iface.Namespace, iface.Usings), name, depth + 1) is { } found)
                return found;
        }
        return null;
    }

    private void PlanRules()
    {
        foreach (var condition in workflow.Conditions)
            conditionMethods.TryAdd(condition.Name, MemberName(CodeText.Pascal(condition.Name), "Condition"));
        foreach (var ruleSet in workflow.RuleSets)
            ruleSetMethods.TryAdd(ruleSet.Name, MemberName(CodeText.Pascal(ruleSet.Name), "RuleSet"));
    }

    /// <summary>`wanted` when no member has that name yet, else `wanted` + `suffix` (made unique).</summary>
    private string MemberName(string wanted, string suffix) =>
        members.Add(wanted) ? wanted : CodeText.Unique(wanted + suffix, members);

    private void PlanHandlers()
    {
        foreach (var activity in workflow.Root.Descendants())
        {
            foreach (var property in activity.Properties)
            {
                var role = property.Kind switch
                {
                    Wf3PropertyKind.CodeCondition => HandlerRole.Condition,
                    Wf3PropertyKind.Handler when activity.Kind == Wf3ActivityKind.HandleExternalEvent && property.Name == "Invoked" => HandlerRole.Invoked,
                    Wf3PropertyKind.Handler => HandlerRole.Plain,
                    _ => (HandlerRole?)null,
                };
                if (role is null || handlers.ContainsKey(property.Value))
                    continue;
                string? args = null;
                if (role == HandlerRole.Invoked && activity.Property("InterfaceType") is { } iface && activity.Property("EventName") is { } eventName
                    && events.TryGetValue((iface, eventName), out var plan))
                    args = plan.Args;
                var handler = new Handler { Method = property.Value, Role = role.Value, Args = args ?? "EventArgs" };
                handler.Syntax = parts.SelectMany(p => p.Members).OfType<MethodDeclarationSyntax>()
                    .Where(m => m.Identifier.Text == property.Value)
                    .OrderBy(m => m.ParameterList.Parameters.Count == 2 ? 0 : 1)
                    .FirstOrDefault();
                if (handler.Syntax is not null)
                    Analyze(handler);
                handlers[property.Value] = handler;
            }
        }
    }

    // ---- Files ---------------------------------------------------------------------------------

    private CodeWriter WorkflowFile()
    {
        var run = coreWf ? null : RunAsync();
        var w = new CodeWriter();
        w.Line(context.Header(Path.GetFileName(coreWf ? DataSource : mainFile)));
        var fileUsings = FileUsings();
        if (fileUsings.Count > 0)
            w.Line();
        foreach (var u in fileUsings)
            w.Line($"using {u};");
        w.Line();
        w.Line($"namespace {context.Output.RootNamespace};");
        w.Line();
        if (stateMachine && !coreWf)
        {
            w.Line($"/// <summary>The states of <see cref=\"{workflow.Name}\"/> (its <c>StateActivity</c>s).</summary>");
            w.Open($"public enum {stateEnum}");
            foreach (var state in LeafStates())
                w.Line(state.Name + ",");
            w.Close();
            w.Line();
        }
        var main = parts.FirstOrDefault(p => p.SyntaxTree.FilePath == mainFile) ?? parts.FirstOrDefault();
        if (coreWf)
        {
            w.Line("/// <summary>");
            w.Line($"/// The data of <see cref=\"{workflow.Name}\"/>: the fields, properties, handlers and rules of the WF3 class. CoreWF");
            w.Line("/// saves it with the instance (serialised with its fields), the activities call its methods.");
            w.Line("/// </summary>");
            w.Line("[Serializable]");
        }
        else if (main is not null)
        {
            w.Lines(CodeText.CommentLines(main));
        }
        var bases = parts.SelectMany(p => p.BaseList?.Types ?? [])
            .Select(t => t.Type.ToString())
            .Where(t => context.Types.WorkflowBase(t, cls, 0) is null && !Catalog.IsWorkflowBase(t))
            .Select(context.Stripper.Type)
            .Distinct(StringComparer.Ordinal)
            .ToList();
        w.Open($"public sealed partial class {className}{(bases.Count > 0 ? " : " + string.Join(", ", bases) : "")}");
        if (!coreWf)
            HostTodo(w);
        if (stateMachine && !coreWf)
        {
            w.Todo("persistence",
                $"A state machine waits for events, often for days: WF3 kept {workflow.Name} in its persistence store between "
                + $"them. Save {stateProperty} and the fields when RunAsync waits, and set them back before calling RunAsync again "
                + "to resume (instances already persisted by WF3 cannot move: let the old host finish them).",
                null, stateProperty);
        }
        var dependencies = Dependencies();
        foreach (var (type, field) in dependencies)
            w.Line($"private readonly {type} {field};");
        if (dependencies.Count > 0)
            w.Line();
        WriteMembers(w, run);
        foreach (var method in extraMethods)
        {
            Blank(w);
            w.Append(method);
        }
        w.Close();
        return w;
    }

    /// <summary>The injected services, then the events object (none for CoreWF: the host has them).</summary>
    private List<(string Type, string Field)> Dependencies()
    {
        if (coreWf)
            return [];
        var list = services.Values.Select(s => (s.Type, s.Field)).ToList();
        if (events.Count > 0)
            list.Add((workflow.Name + "Events", eventsField));
        return list;
    }

    private void HostTodo(CodeWriter w)
    {
        var arguments = string.Join(", ", Dependencies().Select(d => d.Field));
        var parameters = SettableProperties();
        var initializer = parameters.Count > 0 ? " { " + string.Join(", ", parameters.Select(p => p + " = …")) + " }" : "";
        w.Todo("host",
            $"Start it with `new {workflow.Name}{(arguments.Length > 0 || initializer.Length == 0 ? $"({arguments})" : "")}{initializer}.RunAsync()` where the host called "
            + $"`WorkflowRuntime.CreateWorkflow(typeof({workflow.Name}){(parameters.Count > 0 ? ", parameters" : "")})`"
            + (parameters.Count > 0 ? " (the entries of its dictionary are these properties)" : "")
            + "; RunAsync ending is the WorkflowCompleted event, an exception is WorkflowTerminated.",
            null, workflow.FullName);
    }

    /// <summary>Public properties with a public setter: what `CreateWorkflow`'s dictionary could set.</summary>
    private List<string> SettableProperties()
    {
        var dependencyProperties = cls?.DependencyProperties.Select(p => p.Name).ToHashSet(StringComparer.Ordinal) ?? [];
        return [.. parts.SelectMany(p => p.Members).OfType<PropertyDeclarationSyntax>()
            .Where(p => p.Modifiers.Any(SyntaxKind.PublicKeyword) && !p.Modifiers.Any(SyntaxKind.StaticKeyword)
                && (dependencyProperties.Contains(p.Identifier.Text)
                    || p.AccessorList?.Accessors.Any(a => a.IsKind(SyntaxKind.SetAccessorDeclaration) && a.Modifiers.Count == 0) == true))
            .Select(p => p.Identifier.Text)
            .Distinct(StringComparer.Ordinal)];
    }

    /// <summary>Usings of the class's files the new code keeps.</summary>
    private List<string> FileUsings()
    {
        var list = new List<string>();
        foreach (var part in parts)
        {
            var unit = part.SyntaxTree.GetCompilationUnitRoot();
            var all = unit.Usings.AsEnumerable();
            for (var parent = part.Parent; parent is not null; parent = parent.Parent)
            {
                if (parent is BaseNamespaceDeclarationSyntax nsDeclaration)
                    all = all.Concat(nsDeclaration.Usings);
            }
            foreach (var u in all)
            {
                var text = u.Alias is null && u.StaticKeyword.IsKind(SyntaxKind.None) ? u.Name?.ToString() : u.ToString()["using ".Length..].TrimEnd(';');
                if (text is not null && context.KeepUsing(text) && !text.Contains("System.Workflow", StringComparison.Ordinal) && !list.Contains(text))
                    list.Add(text);
            }
        }
        return list;
    }

    private CodeWriter EventsFile()
    {
        var name = workflow.Name + "Events";
        var w = new CodeWriter();
        w.Line(context.Header(Path.GetFileName(mainFile)));
        w.Line();
        w.Line($"namespace {context.Output.RootNamespace};");
        w.Line();
        var interfaces = events.Values.Select(e => e.InterfaceType).Distinct(StringComparer.Ordinal).ToList();
        w.Line("/// <summary>");
        w.Line($"/// The events <see cref=\"{workflow.Name}\"/> waits for, raised by its local services ({string.Join(", ", interfaces)}): the");
        w.Line("/// host raises them on the object given to the instance, the workflow awaits them.");
        w.Line("/// </summary>");
        w.Open($"public sealed class {name}");
        foreach (var iface in interfaces)
        {
            var first = events.Values.First(e => e.InterfaceType == iface);
            w.Todo("local-service",
                $"The host must route the events of {iface} here: where WF3's ExternalDataExchangeService delivered "
                + $"{first.Event} to the instance (e.InstanceId), call Raise{first.Name} on the {name} given to that instance, "
                + "and likewise for the other events.",
                null, first.Interface);
        }
        foreach (var plan in events.Values.Where(e => e.Problem is not null))
            w.Todo("local-service", plan.Problem!, null, $"{plan.Interface}.{plan.Event}");
        foreach (var plan in events.Values)
            w.Line($"private readonly WorkflowEvent<{plan.Args}> {plan.Field} = new();");
        foreach (var plan in events.Values)
        {
            w.Line();
            w.Line($"/// <summary>Waits for <c>{plan.InterfaceType}.{plan.Event}</c>.</summary>");
            w.Line($"public Task<{plan.Args}> {plan.Name}Async(CancellationToken cancellationToken = default) => {plan.Field}.WaitAsync(cancellationToken);");
            w.Line();
            w.Line($"/// <summary>Raises <c>{plan.InterfaceType}.{plan.Event}</c> for this workflow instance.</summary>");
            w.Line($"public void Raise{plan.Name}({plan.Args} args) => {plan.Field}.Raise(args);");
        }
        w.Close();
        return w;
    }

    private CodeWriter RulesFile()
    {
        var w = new CodeWriter();
        var rulesName = Path.GetFileName(workflow.RulesFile!);
        w.Line(context.Header(rulesName));
        w.Line();
        w.Line($"namespace {context.Output.RootNamespace};");
        w.Line();
        w.Line($"/// <summary>The rules of {rulesName}: declarative conditions and rule sets (<c>Policy</c>) as methods.</summary>");
        w.Open($"partial class {className}");
        var first = true;
        foreach (var condition in workflow.Conditions)
        {
            if (!first)
                w.Line();
            first = false;
            var method = conditionMethods[condition.Name];
            w.Line($"/// <summary>Condition <c>{condition.Name}</c>.</summary>");
            if (condition.Expression.Contains("/* unsupported", StringComparison.Ordinal))
            {
                w.Open($"{RuleAccess} bool {method}()");
                w.Todo("unsupported-activity", $"The condition {condition.Name} uses CodeDOM Baku cannot print: rewrite it from {rulesName}.", null, condition.Name);
                w.Line($"// return {condition.Expression};");
                w.Line($"throw new NotImplementedException(\"Condition {condition.Name}: see the TODO.\");");
                w.Close();
            }
            else
            {
                w.Line($"{RuleAccess} bool {method}() => {condition.Expression};");
            }
        }
        foreach (var ruleSet in workflow.RuleSets)
        {
            if (!first)
                w.Line();
            first = false;
            RuleSet(w, ruleSet, rulesName);
        }
        w.Close();
        return w;
    }

    private void RuleSet(CodeWriter w, Wf3RuleSet ruleSet, string rulesName)
    {
        w.Line("/// <summary>");
        w.Line($"/// Rule set <c>{ruleSet.Name}</c> (chaining: {Json.Kebab(ruleSet.Chaining)}): its rules by priority, highest first (WF3");
        w.Line("/// ran rules of the same priority by name).");
        w.Line("/// </summary>");
        w.Open($"{RuleAccess} void {ruleSetMethods[ruleSet.Name]}()");
        var policy = workflow.Root.Descendants().FirstOrDefault(a => a.Kind == Wf3ActivityKind.Policy && a.Property("RuleSetReference") == ruleSet.Name);
        var chaining = workflow.Findings.FirstOrDefault(f => f.Code == Wf3FindingCode.ForwardChaining && f.Detail?.StartsWith(ruleSet.Name + ":", StringComparison.Ordinal) == true);
        if (chaining is not null)
        {
            var member = chaining.Detail![(ruleSet.Name.Length + 1)..].Trim();
            w.Todo("forward-chaining",
                $"{ruleSet.Name} chains forward (ChainingBehavior Full): when a rule wrote {member}, WF3 evaluated again the rules "
                + "whose condition reads it. This code runs each rule once, by priority: check that the result is the same, or loop "
                + "until nothing changes.",
                policy?.Name, chaining.Detail);
        }
        else if (ruleSet.Chaining != Wf3Chaining.None && ruleSet.Rules.Any(r => r.Then.Concat(r.Else).Any(a => a.StartsWith("Update(", StringComparison.Ordinal))))
        {
            w.Todo("forward-chaining",
                $"{ruleSet.Name} has Update actions: WF3 evaluated again the rules reading what they name. This code runs each rule "
                + "once, by priority: check that the result is the same.",
                policy?.Name, ruleSet.Name);
        }
        var rules = ruleSet.Rules.OrderByDescending(r => r.Priority).ThenBy(r => r.Name, StringComparer.Ordinal).ToList();
        for (var i = 0; i < rules.Count; i++)
        {
            var rule = rules[i];
            if (i > 0)
                w.Line();
            if (!rule.Active)
            {
                w.Comment($"{rule.Name} (priority {rule.Priority.ToString(CultureInfo.InvariantCulture)}) is not active: not run.");
                continue;
            }
            w.Comment($"{rule.Name} (priority {rule.Priority.ToString(CultureInfo.InvariantCulture)})");
            if (rule.Condition.Contains("/* unsupported", StringComparison.Ordinal))
            {
                w.Todo("unsupported-activity", $"The condition of the rule {rule.Name} uses CodeDOM Baku cannot print: rewrite it from {rulesName}.", policy?.Name, rule.Name);
                w.Open("if (false)");
            }
            else
            {
                w.Open($"if ({rule.Condition})");
            }
            RuleActions(w, rule.Then, rule, policy, rulesName);
            w.Close();
            if (rule.Else.Count > 0)
            {
                w.Open("else");
                RuleActions(w, rule.Else, rule, policy, rulesName);
                w.Close();
            }
        }
        w.Close();
    }

    private static void RuleActions(CodeWriter w, List<string> actions, Wf3Rule rule, Wf3Activity? policy, string rulesName)
    {
        foreach (var action in actions)
        {
            if (action == "Halt();")
                w.Line("return; // Halt()");
            else if (action.StartsWith("Update(", StringComparison.Ordinal))
                w.Line($"// {action.TrimEnd(';')} dropped: it only told WF3's forward chaining what changed.");
            else if (action.Contains("/* unsupported", StringComparison.Ordinal))
            {
                w.Todo("unsupported-activity", $"An action of the rule {rule.Name} uses CodeDOM Baku cannot print: rewrite it from {rulesName}.", policy?.Name, rule.Name);
                w.Line("// " + action);
            }
            else
                w.Line(action);
        }
    }

    /// <summary>Rule methods: called by the activities for CoreWF, so not private.</summary>
    private string RuleAccess => coreWf ? "internal" : "private";

    /// <summary>A blank line unless there is one already.</summary>
    private static void Blank(CodeWriter w)
    {
        if (!w.EndsWithBlank)
            w.Line();
    }
}
