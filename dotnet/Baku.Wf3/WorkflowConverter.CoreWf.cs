// One workflow as CoreWF (ADR 0020, WF-M3, activity mapping): the activity tree as CoreWF
// activities built in C#, not XAML, so the compiler checks them (`<Name>.cs`: an `Activity` whose
// `Implementation` builds the tree; lambdas on the workflow's data, no expression compiler), the
// data class (`<Name>Data.cs`, from WorkflowConverter.cs), its rules, the names of the bookmarks of
// its events (`<Name>.Events.cs`), its host (`<Name>Host.cs`) and a class per custom activity.
// Handlers, conditions and rules stay methods of the data, called by small generic activities
// (CoreWfSupport.cs). Every manual step is a `// TODO(wf3): …` comment, as for plain C#.
using System.Globalization;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Baku.Wf3;

internal sealed partial class WorkflowConverter
{
    /// <summary>An activity as an expression, and the comments written before it.</summary>
    private sealed class Fragment
    {
        /// <summary>Comments and TODOs, written before the expression (or alone when there is none).</summary>
        public CodeWriter Before { get; } = new();

        /// <summary>The expression (`new Sequence { … }`), null when nothing is generated (the TODO says why).</summary>
        public CodeWriter? Activity { get; set; }

        public static Fragment Of(string expression)
        {
            var fragment = new Fragment { Activity = new CodeWriter() };
            fragment.Activity.Line(expression);
            return fragment;
        }
    }

    /// <summary>Helpers of the activity class the tree uses (only those are written).</summary>
    private bool usesCode, usesCodeValue, usesCall, usesEvent, usesWhen, usesValue, usesParallel;

    /// <summary>Locals declared before the tree is built (delegate arguments of fault handlers).</summary>
    private readonly List<string> declarations = [];

    /// <summary>Classes generated for the custom activities of this workflow (not shared with an earlier one).</summary>
    private readonly List<(string Name, CodeWriter Writer, string? Source)> customFiles = [];

    private string EventsClass => workflow.Name + "Events";

    /// <summary>The file of the data class: the code (code-beside) of the WF3 class.</summary>
    private string DataSource => workflow.CodeFile ?? mainFile;

    private static string Quote(string text) => CodeText.Literal(text, "string");

    private (List<Wf3GeneratedFile> Files, List<Wf3Todo> Todos) ConvertCoreWf()
    {
        PlanExposed();
        var files = new List<Wf3GeneratedFile>();
        var todos = new List<Wf3Todo>();
        void Add(CodeWriter writer, string fileName, Wf3FileKind kind, string? source)
        {
            var path = context.PathOf(context.FileName(fileName));
            files.Add(new Wf3GeneratedFile { Path = path, Text = writer.Text(), Kind = kind, Workflow = workflow.FullName, Source = source });
            todos.AddRange(writer.Todos(path));
        }
        locals = new HashSet<string>(StringComparer.Ordinal) { "data", "e", "context" };
        var activities = ActivityFile();
        Add(activities, workflow.Name + ".cs", Wf3FileKind.Workflow, workflow.File);
        Add(WorkflowFile(), className + ".cs", Wf3FileKind.Workflow, DataSource);
        if (workflow.RulesFile is not null)
            Add(RulesFile(), workflow.Name + ".Rules.cs", Wf3FileKind.Rules, workflow.RulesFile);
        if (events.Count > 0)
            Add(CoreWfEventsFile(), workflow.Name + ".Events.cs", Wf3FileKind.Events, null);
        Add(HostFile(), workflow.Name + "Host.cs", Wf3FileKind.Workflow, null);
        foreach (var (name, writer, source) in customFiles)
            Add(writer, name + ".cs", Wf3FileKind.Activity, source);
        return (files, todos);
    }

    /// <summary>The handlers and the bound members: the activities (another class) use them.</summary>
    private void PlanExposed()
    {
        foreach (var handler in handlers.Values.Where(h => h.Syntax is not null))
            exposed.Add(handler.Method);
        foreach (var property in workflow.Root.Descendants().SelectMany(a => a.Properties).Where(p => p.Kind == Wf3PropertyKind.Bind))
        {
            if (BindPath(property.Value) is { Length: > 0 } path)
                exposed.Add(new string([.. path.TakeWhile(c => c is not ('.' or '[' or '('))]));
        }
    }

    // ---- Files ---------------------------------------------------------------------------------

    private CodeWriter ActivityFile()
    {
        var build = new CodeWriter();
        if (stateMachine)
        {
            StateMachineTree(build);
        }
        else
        {
            var root = Node(workflow.Root);
            build.Append(root.Before);
            if (root.Activity is not null)
                build.Append(root.Activity, "return ").Suffix(";");
            else
                build.Line("return new Sequence();");
        }

        var w = new CodeWriter();
        w.Line(context.Header(Path.GetFileName(workflow.File)));
        w.Line();
        w.Line("using System.Activities;");
        if (usesWhen || usesValue)
            w.Line("using System.Activities.Expressions;");
        w.Line("using System.Activities.Statements;");
        foreach (var u in FileUsings())
            w.Line($"using {u};");
        if (usesParallel)
            w.Line("using Parallel = System.Activities.Statements.Parallel;");
        w.Line();
        w.Line($"namespace {context.Output.RootNamespace};");
        w.Line();
        var main = parts.FirstOrDefault(p => p.SyntaxTree.FilePath == mainFile) ?? parts.FirstOrDefault();
        var doc = main is null ? [] : CodeText.CommentLines(main);
        if (doc.Count > 0)
            w.Lines(doc);
        else
            w.Line($"/// <summary>The WF3 workflow {workflow.Name}.</summary>");
        w.Line("/// <remarks>");
        w.Line($"/// Its activities as CoreWF ones, in the same tree; its fields, handlers and rules are in <see cref=\"{className}\"/>.");
        w.Line($"/// Run it with <see cref=\"{workflow.Name}Host\"/>.");
        w.Line("/// </remarks>");
        w.Open($"public sealed class {workflow.Name} : Activity");
        w.Line("/// <summary>The workflow's data: given when it starts, returned when it completes.</summary>");
        w.Line("[RequiredArgument]");
        w.Line($"public InOutArgument<{className}> Data {{ get; set; }} = new();");
        w.Line();
        w.Line($"public {workflow.Name}() => Implementation = Build;");
        w.Line();
        w.Line($"/// <summary>The activities of the WF3 workflow ({(stateMachine ? "a state machine" : "a sequence")}).</summary>");
        w.Open("private Activity Build()");
        foreach (var declaration in declarations)
            w.Line(declaration);
        if (declarations.Count > 0)
            w.Line();
        w.Append(build);
        w.Close();
        Helpers(w);
        w.Close();
        return w;
    }

    private void Helpers(CodeWriter w)
    {
        var data = className;
        void Helper(string summary, params string[] lines)
        {
            w.Line();
            w.Line($"/// <summary>{summary}</summary>");
            foreach (var line in lines)
                w.Line(line);
        }
        if (usesCode)
        {
            Helper("Runs code on the data (a Code activity, a rule set, a handler).",
                $"private InvokeCode<{data}> Code(string name, Action<{data}> code) =>",
                "    new(code) { DisplayName = name, Data = CurrentData() };");
        }
        if (usesCodeValue)
        {
            Helper("Runs code on the data and a value (the exception a fault handler caught).",
                $"private InvokeCode<{data}, TValue> Code<TValue>(string name, InArgument<TValue> value, Action<{data}, TValue> code) =>",
                "    new(code) { DisplayName = name, Data = CurrentData(), Value = value };");
        }
        if (usesCall)
        {
            Helper("Calls a local service, an extension of the instance (a CallExternalMethod activity).",
                $"private CallService<TService, {data}> Call<TService>(string name, Action<TService, {data}> call)",
                "    where TService : class => new(call) { DisplayName = name, Data = CurrentData() };");
        }
        if (usesEvent)
        {
            Helper("Waits for an event of a local service: a bookmark the host resumes (a HandleExternalEvent activity).",
                $"private WaitForEvent<{data}, TArgs> Event<TArgs>(string name, string bookmarkName, Action<{data}, TArgs>? invoked = null) =>",
                "    new(bookmarkName, invoked) { DisplayName = name, Data = CurrentData() };");
        }
        if (usesWhen)
        {
            Helper("A condition on the data.",
                $"private LambdaValue<bool> When(Func<{data}, bool> condition) => new(context => condition(Data.Get(context)));");
        }
        if (usesValue)
        {
            Helper("A value read from the data.",
                $"private LambdaValue<T> Value<T>(Func<{data}, T> value) => new(context => value(Data.Get(context)));");
        }
        if (usesCode || usesCodeValue || usesCall || usesEvent)
        {
            Helper("The workflow's data, for the activities of the tree.",
                $"private InArgument<{data}> CurrentData() => new(context => Data.Get(context));");
        }
    }

    private CodeWriter CoreWfEventsFile()
    {
        var w = new CodeWriter();
        w.Line(context.Header(Path.GetFileName(mainFile)));
        w.Line();
        w.Line($"namespace {context.Output.RootNamespace};");
        w.Line();
        var interfaces = events.Values.Select(e => e.InterfaceType).Distinct(StringComparer.Ordinal).ToList();
        w.Line("/// <summary>");
        w.Line($"/// The events <see cref=\"{workflow.Name}\"/> waits for, raised by its local services ({string.Join(", ", interfaces)}): the");
        w.Line($"/// names of their bookmarks, which <see cref=\"{workflow.Name}Host\"/> resumes with the event's arguments.");
        w.Line("/// </summary>");
        w.Open($"public static class {EventsClass}");
        foreach (var plan in events.Values.Where(e => e.Problem is not null))
            w.Todo("local-service", plan.Problem!, null, $"{plan.Interface}.{plan.Event}");
        var first = true;
        foreach (var plan in events.Values)
        {
            if (!first)
                w.Line();
            first = false;
            w.Line($"/// <summary><c>{plan.InterfaceType}.{plan.Event}</c> (arguments: <c>{plan.Args}</c>).</summary>");
            w.Line($"public const string {plan.Name} = {Quote($"{plan.InterfaceType}.{plan.Event}")};");
        }
        w.Close();
        return w;
    }

    private CodeWriter HostFile()
    {
        var host = workflow.Name + "Host";
        var w = new CodeWriter();
        w.Line(context.Header(Path.GetFileName(mainFile)));
        w.Line();
        w.Line("using System.Activities;");
        w.Line("using System.Activities.Runtime.DurableInstancing;");
        w.Line();
        w.Line($"namespace {context.Output.RootNamespace};");
        w.Line();
        w.Line("/// <summary>");
        w.Line($"/// Runs <see cref=\"{workflow.Name}\"/> with CoreWF, where WF3's <c>WorkflowRuntime</c> ran it: its local services are");
        w.Line("/// extensions of every instance, their events resume its bookmarks, and with a store its idle instances are saved.");
        w.Line("/// </summary>");
        w.Open($"public sealed class {host} : WorkflowHost<{className}>");
        var parameters = SettableProperties();
        var serviceArguments = string.Join("", services.Values.Select(s => s.Field + ", "));
        var initializer = parameters.Count > 0 ? " { " + string.Join(", ", parameters.Select(p => p + " = …")) + " }" : "()";
        w.Todo("host",
            $"Start it with `new {host}({serviceArguments}new FileInstanceStore(folder)).Start(new {className}{initializer})` where the host called "
            + $"`WorkflowRuntime.CreateWorkflow(typeof({workflow.Name}){(parameters.Count > 0 ? ", parameters" : "")})`"
            + (parameters.Count > 0 ? " (the entries of its dictionary are these properties)" : "")
            + ", and call WakeTimers once when the host starts (the saved instances waiting in a Delay go on). Completed is the "
            + "WorkflowCompleted event (with the data), Terminated is WorkflowTerminated; WhenCompletedAsync waits for one instance.",
            null, workflow.FullName);
        foreach (var service in services.Values)
        {
            w.Todo("local-service",
                $"{service.Type} was a local service of WF3 (added to its ExternalDataExchangeService): pass the host's implementation "
                + "here; every instance gets it as an extension."
                + (service.Source is null ? $" {service.Type} is not in the sources of the project: declare it in the new one." : ""),
                null, service.Written);
        }
        w.Line($"/// <summary>A host of {workflow.Name}; without <paramref name=\"store\"/>, idle instances stay in memory.</summary>");
        var constructorParameters = services.Values.Select(s => $"{s.Type} {s.Field}").Append("InstanceStore? store = null");
        w.Line($"public {host}({string.Join(", ", constructorParameters)})");
        w.Line("    : base(store)");
        w.Line("{");
        foreach (var service in services.Values)
            w.Line($"    AddExtension({service.Field});");
        w.Line("}");
        w.Line();
        w.Line("/// <inheritdoc/>");
        w.Line($"protected override Activity CreateWorkflow() => new {workflow.Name}();");
        if (events.Count > 0)
        {
            w.Line();
            foreach (var iface in events.Values.Select(e => (e.Interface, e.InterfaceType)).Distinct())
            {
                var firstEvent = events.Values.First(e => e.Interface == iface.Interface);
                w.Todo("local-service",
                    $"The host must route the events of {iface.InterfaceType} here: where WF3's ExternalDataExchangeService delivered "
                    + $"{firstEvent.Event} to the instance (e.InstanceId), call Raise{firstEvent.Name}Async(e.InstanceId, e), and likewise "
                    + "for the other events.",
                    null, iface.Interface);
            }
            var first = true;
            foreach (var plan in events.Values)
            {
                if (!first)
                    w.Line();
                first = false;
                w.Line($"/// <summary>Raises <c>{plan.InterfaceType}.{plan.Event}</c> for an instance: resumes its bookmark, loading it when saved.</summary>");
                w.Line($"public Task Raise{plan.Name}Async(Guid instanceId, {plan.Args} args) => ResumeAsync(instanceId, {EventsClass}.{plan.Name}, args);");
            }
        }
        w.Close();
        return w;
    }

    // ---- Activities ----------------------------------------------------------------------------

    /// <summary>An activity with the handlers WF3 raised before and after it.</summary>
    private Fragment Node(Wf3Activity activity)
    {
        var properties = activity.Properties.Where(p => p.Kind == Wf3PropertyKind.Handler).ToList();
        var consumed = ConsumedHandlers(activity.Kind).ToHashSet(StringComparer.Ordinal);
        var before = properties.Where(p => !consumed.Contains(p.Name) && BeforeHandlers.Contains(p.Name)).ToList();
        var after = properties.Where(p => !consumed.Contains(p.Name) && AfterHandlers.Contains(p.Name)).ToList();
        var others = properties.Where(p => !consumed.Contains(p.Name) && !BeforeHandlers.Contains(p.Name) && !AfterHandlers.Contains(p.Name));
        var body = Body(activity);
        if (before.Count == 0 && after.Count == 0)
        {
            var single = new Fragment { Activity = body.Activity };
            OtherHandlers(single.Before, activity, others);
            single.Before.Append(body.Before);
            return single;
        }
        var items = before.Select(p => HandlerCode(activity, p.Value, $"{activity.Name}.{p.Name}"))
            .Append(body)
            .Concat(after.Select(p => HandlerCode(activity, p.Value, $"{activity.Name}.{p.Name}")));
        var sequence = Sequence(activity.Name, items);
        OtherHandlers(sequence.Before, activity, others);
        return sequence;
    }

    private static void OtherHandlers(CodeWriter w, Wf3Activity activity, IEnumerable<Wf3Property> others)
    {
        foreach (var property in others)
        {
            w.Todo("handler-body",
                $"The {property.Name} handler {property.Value} of {activity.Name} is not called: WF3 raised that event of the "
                + "activity, which has no equivalent here. Call it where it belongs.",
                activity.Name, property.Value);
        }
    }

    private Fragment Body(Wf3Activity activity)
    {
        switch (activity.Kind)
        {
            case Wf3ActivityKind.SequentialWorkflow:
                return Composite(activity, workflow.Name);
            case Wf3ActivityKind.Sequence or Wf3ActivityKind.IfElseBranch or Wf3ActivityKind.EventDriven
                or Wf3ActivityKind.StateInitialization or Wf3ActivityKind.StateFinalization or Wf3ActivityKind.CancellationHandler
                or Wf3ActivityKind.FaultHandler:
                return Composite(activity, activity.Name);
            case Wf3ActivityKind.Code:
                return activity.Property("ExecuteCode") is { } handler ? HandlerCode(activity, handler, activity.Name) : new Fragment();
            case Wf3ActivityKind.IfElse:
                return IfElseTree(activity);
            case Wf3ActivityKind.While:
                return WhileTree(activity);
            case Wf3ActivityKind.Parallel:
            {
                usesParallel = true;
                var w = new CodeWriter();
                w.Open("new Parallel");
                w.Line($"DisplayName = {Quote(activity.Name)},");
                Collection(w, "Branches", activity.Children.Select(Node));
                w.Close();
                return new Fragment { Activity = w };
            }
            case Wf3ActivityKind.Replicator:
                return ReplicatorTree(activity);
            case Wf3ActivityKind.Delay:
            {
                var fragment = new Fragment();
                var w = new CodeWriter();
                w.Open("new Delay");
                w.Line($"DisplayName = {Quote(activity.Name)},");
                w.Line($"Duration = {DelayDuration(fragment.Before, activity)},");
                w.Close();
                fragment.Activity = w;
                if (activity.Property("InitializeTimeoutDuration") is not { } initialize)
                    return fragment;
                return Sequence(activity.Name, [HandlerCode(activity, initialize, $"{activity.Name}.InitializeTimeoutDuration"), fragment]);
            }
            case Wf3ActivityKind.Listen:
                return PickTree(activity);
            case Wf3ActivityKind.HandleExternalEvent:
                return EventTree(activity);
            case Wf3ActivityKind.CallExternalMethod:
                return CallTree(activity);
            case Wf3ActivityKind.Policy:
            {
                if (activity.Property("RuleSetReference") is { } ruleSet && ruleSetMethods.TryGetValue(ruleSet, out var method))
                {
                    usesCode = true;
                    return Fragment.Of($"Code({Quote(activity.Name)}, data => data.{method}())");
                }
                var fragment = new Fragment();
                fragment.Before.Todo("unsupported-activity", $"The rule set {activity.Property("RuleSetReference") ?? "(none)"} of {activity.Name} is not in the .rules file of the workflow.", activity.Name, activity.Property("RuleSetReference"));
                return fragment;
            }
            case Wf3ActivityKind.Terminate:
            {
                var fragment = new Fragment();
                var w = new CodeWriter();
                w.Open("new TerminateWorkflow");
                w.Line($"DisplayName = {Quote(activity.Name)},");
                var reason = activity.Properties.FirstOrDefault(p => p.Name == "Error") is { } error ? DataValue(fragment.Before, activity, error, "string") : null;
                w.Line($"Reason = {reason ?? Quote($"The workflow was terminated ({activity.Name}).")},");
                w.Close();
                fragment.Activity = w;
                return fragment;
            }
            case Wf3ActivityKind.Throw:
            {
                var fragment = new Fragment();
                string exception;
                if (activity.Properties.FirstOrDefault(p => p.Name == "Fault") is { Kind: Wf3PropertyKind.Bind } && ValueOf(fragment.Before, activity, "Fault", null) is { } fault)
                    exception = fault;
                else if (activity.Properties.FirstOrDefault(p => p.Name == "FaultType") is { Kind: Wf3PropertyKind.Type } faultType)
                    exception = $"new {context.Stripper.Type(TypeName(faultType.Value))}()";
                else
                    exception = $"new InvalidOperationException({Quote(activity.Name)})";
                usesValue = true;
                var w = new CodeWriter();
                w.Open("new Throw");
                w.Line($"DisplayName = {Quote(activity.Name)},");
                w.Line($"Exception = Value<Exception>(data => {exception}),");
                w.Close();
                fragment.Activity = w;
                return fragment;
            }
            case Wf3ActivityKind.SetState:
            {
                var fragment = new Fragment();
                fragment.Before.Todo("unsupported-activity",
                    $"{activity.Name} sets the state {activity.Property("TargetStateName") ?? "(none)"} here: CoreWF changes state only "
                    + "through a transition (its To). Add a transition to that state, with a Condition when it depends on the branch.",
                    activity.Name, activity.Property("TargetStateName"));
                return fragment;
            }
            case Wf3ActivityKind.Custom:
                return CustomTree(activity);
            case Wf3ActivityKind.FaultHandlers or Wf3ActivityKind.CompensationHandler:
                return new Fragment(); // Written by their parent (Composite).
            case Wf3ActivityKind.Unknown:
            {
                var fragment = new Fragment();
                fragment.Before.Todo("unknown-type", $"{activity.Name} is of a type Baku could not resolve ({activity.FullType ?? activity.Type}): convert it by hand.", activity.Name, activity.FullType ?? activity.Type);
                return fragment;
            }
            default:
                return UnsupportedTree(activity);
        }
    }

    /// <summary>`new Sequence { DisplayName, Activities = { … } }`.</summary>
    private static Fragment Sequence(string name, IEnumerable<Fragment> children)
    {
        var w = new CodeWriter();
        w.Open("new Sequence");
        w.Line($"DisplayName = {Quote(name)},");
        Collection(w, "Activities", children);
        w.Close();
        return new Fragment { Activity = w };
    }

    /// <summary>The only child as is, or the children in a sequence.</summary>
    private static Fragment Single(string name, List<Fragment> children) =>
        children is [var only] ? only : Sequence(name, children);

    /// <summary>`name = { item, item, },` (nothing when there are no items).</summary>
    private static void Collection(CodeWriter w, string name, IEnumerable<Fragment> items)
    {
        var list = items.ToList();
        if (list.Count == 0)
            return;
        w.Open(name + " =");
        foreach (var item in list)
        {
            w.Append(item.Before);
            if (item.Activity is not null)
                w.Append(item.Activity).Suffix(",");
        }
        w.Close("},");
    }

    /// <summary>`name = expression,` after the comments of the fragment; the comments alone when it has no expression.</summary>
    private static void Slot(CodeWriter w, string name, Fragment fragment)
    {
        w.Append(fragment.Before);
        if (fragment.Activity is not null)
            w.Append(fragment.Activity, name + " = ").Suffix(",");
    }

    /// <summary>The children of a sequence; in a `TryCatch` when it has fault handlers, a `CancellationScope` for a cancellation handler.</summary>
    private Fragment Composite(Wf3Activity activity, string name, bool single = false)
    {
        var body = activity.Children.Where(c => c.Kind is not (Wf3ActivityKind.FaultHandlers or Wf3ActivityKind.CancellationHandler or Wf3ActivityKind.CompensationHandler)).ToList();
        var faults = activity.Children.Where(c => c.Kind == Wf3ActivityKind.FaultHandlers).SelectMany(c => c.Children).Where(c => c.Kind == Wf3ActivityKind.FaultHandler).ToList();
        var cancellation = activity.Children.FirstOrDefault(c => c.Kind == Wf3ActivityKind.CancellationHandler);
        var children = body.Select(Node).ToList();
        var result = single ? Single(name, children) : Sequence(name, children);
        if (faults.Count > 0)
        {
            var w = new CodeWriter();
            w.Open("new TryCatch");
            w.Line($"DisplayName = {Quote(name)},");
            Slot(w, "Try", result);
            w.Open("Catches =");
            foreach (var fault in faults)
                Catch(w, fault);
            w.Close("},");
            w.Close();
            result = new Fragment { Activity = w };
        }
        if (cancellation is not null)
        {
            var w = new CodeWriter();
            w.Open("new CancellationScope");
            w.Line($"DisplayName = {Quote(name)},");
            Slot(w, "Body", result);
            w.Comment($"{cancellation.Name} (CancellationHandler)");
            Slot(w, "CancellationHandler", Composite(cancellation, cancellation.Name, true));
            w.Close();
            result = new Fragment { Activity = w };
        }
        foreach (var compensation in activity.Children.Where(c => c.Kind == Wf3ActivityKind.CompensationHandler))
        {
            result.Before.Todo("compensation",
                $"The compensation handler {compensation.Name} of {activity.Name} is not converted: WF3 ran it to undo the activity "
                + "when a later step asked for compensation (CoreWF has CompensableActivity).",
                compensation.Name, activity.Name);
        }
        return result;
    }

    private void Catch(CodeWriter w, Wf3Activity fault)
    {
        var type = fault.Properties.FirstOrDefault(p => p.Name == "FaultType" && p.Kind == Wf3PropertyKind.Type) is { } t
            ? context.Stripper.Type(TypeName(t.Value))
            : "Exception";
        var bound = fault.Properties.FirstOrDefault(p => p.Name == "Fault" && p.Kind == Wf3PropertyKind.Bind) is { } b ? BindExpression(b.Value) : null;
        var children = fault.Children.Select(Node).ToList();
        string? argument = null;
        if (bound is not null)
        {
            argument = CodeText.Unique(CodeText.Camel(fault.Name) + "Exception", locals);
            declarations.Add($"var {argument} = new DelegateInArgument<{type}>({Quote(argument)});");
            usesCodeValue = true;
            children.Insert(0, Fragment.Of($"Code({Quote(fault.Name)}, {argument}, (data, exception) => {bound} = exception)"));
        }
        w.Comment($"{fault.Name} (FaultHandler)");
        w.Open($"new Catch<{type}>");
        w.Open($"Action = new ActivityAction<{type}>");
        if (argument is not null)
            w.Line($"Argument = {argument},");
        Slot(w, "Handler", Single(fault.Name, children));
        w.Close("},");
        w.Close("},");
    }

    /// <summary>The condition of an activity on the data (`data.IsLargeOrder()`); null when there is none.</summary>
    private string? DataCondition(CodeWriter w, Wf3Activity activity, string name)
    {
        var property = activity.Properties.FirstOrDefault(p => p.Name == name && p.Kind is Wf3PropertyKind.CodeCondition or Wf3PropertyKind.RuleCondition);
        switch (property?.Kind)
        {
            case Wf3PropertyKind.CodeCondition:
                if (handlers.TryGetValue(property.Value, out var handler) && handler.Syntax is not null)
                    return "data." + handler.Call();
                MissingHandler(w, activity, property.Value);
                return "false";
            case Wf3PropertyKind.RuleCondition:
                if (conditionMethods.TryGetValue(property.Value, out var method))
                    return $"data.{method}()";
                w.Todo("unsupported-activity", $"The condition {property.Value} of {activity.Name} is not in the .rules file of the workflow.", activity.Name, property.Value);
                return "false";
            default:
                return null;
        }
    }

    private Fragment IfElseTree(Wf3Activity activity)
    {
        var branches = new List<(Wf3Activity Branch, string? Condition, CodeWriter Todos)>();
        foreach (var branch in activity.Children.Where(c => c.Kind == Wf3ActivityKind.IfElseBranch))
        {
            var todos = new CodeWriter();
            var condition = DataCondition(todos, branch, "Condition");
            branches.Add((branch, condition, todos));
            if (condition is null)
                break; // WF3 never ran the branches after one without a condition.
        }
        if (branches.Count == 0)
            return new Fragment();
        Fragment Branch(Wf3Activity branch) => Composite(branch, branch.Name, true);
        var last = branches[^1];
        Fragment result;
        if (last.Condition is null)
        {
            result = Branch(last.Branch);
            result.Before.Append(last.Todos);
            if (branches.Count == 1)
                result.Before.Comment($"{activity.Name} (IfElse): {last.Branch.Name} has no condition, it always runs.");
            branches.RemoveAt(branches.Count - 1);
        }
        else
        {
            result = new Fragment();
        }
        for (var i = branches.Count - 1; i >= 0; i--)
        {
            var (branch, condition, todos) = branches[i];
            usesWhen = true;
            var w = new CodeWriter();
            w.Open("new If");
            w.Line($"DisplayName = {Quote(i == 0 ? activity.Name : branch.Name)},");
            w.Line($"Condition = When(data => {condition}),");
            Slot(w, "Then", Branch(branch));
            if (result.Activity is not null || result.Before.LineCount > 0)
                Slot(w, "Else", result);
            w.Close();
            result = new Fragment { Activity = w };
            result.Before.Append(todos);
        }
        return result;
    }

    private Fragment WhileTree(Wf3Activity activity)
    {
        var fragment = new Fragment();
        var condition = DataCondition(fragment.Before, activity, "Condition");
        if (condition is null)
        {
            fragment.Before.Todo("unsupported-activity", $"{activity.Name} has no condition (WF3 refused it): write one.", activity.Name);
            condition = "false";
        }
        usesWhen = true;
        var w = new CodeWriter();
        w.Open("new While");
        w.Line($"DisplayName = {Quote(activity.Name)},");
        w.Line($"Condition = When(data => {condition}),");
        Slot(w, "Body", Composite(activity, activity.Name, true));
        w.Close();
        fragment.Activity = w;
        return fragment;
    }

    private Fragment ReplicatorTree(Wf3Activity activity)
    {
        var fragment = new Fragment();
        var parallel = activity.Property("ExecutionType")?.EndsWith("Parallel", StringComparison.Ordinal) == true;
        var data = activity.Properties.FirstOrDefault(p => p.Name == "InitialChildData") is { Kind: Wf3PropertyKind.Bind } bind ? BindExpression(bind.Value) : null;
        if (data is null)
        {
            fragment.Before.Todo("unsupported-activity", $"{activity.Name} (Replicator): its InitialChildData is not bound to a member of the workflow: give the list of items it runs its activity for.", activity.Name);
            data = "Array.Empty<object>()";
        }
        if (activity.Property("ChildInitialized") is { } childInitialized)
        {
            fragment.Before.Todo("handler-body",
                $"{activity.Name}: WF3 gave each run its item through {childInitialized} (ReplicatorChildEventArgs.InstanceData): pass "
                + "the item (the Argument of the ActivityAction, a DelegateInArgument) to the activity instead.",
                activity.Name, childInitialized);
        }
        var until = DataCondition(fragment.Before, activity, "UntilCondition");
        if (until is not null && !parallel)
        {
            fragment.Before.Todo("unsupported-activity",
                $"{activity.Name} stopped when {until} was true: ForEach has no such condition (ParallelForEach has CompletionCondition); "
                + "check it in the activity, or use a While.",
                activity.Name);
        }
        usesValue = true;
        var w = new CodeWriter();
        w.Open(parallel ? "new ParallelForEach<object>" : "new ForEach<object>");
        w.Line($"DisplayName = {Quote(activity.Name)},");
        w.Line($"Values = Value<IEnumerable<object>>(data => {data}.Cast<object>()),");
        if (until is not null && parallel)
        {
            usesWhen = true;
            w.Line($"CompletionCondition = When(data => {until}),");
        }
        w.Open("Body = new ActivityAction<object>");
        Slot(w, "Handler", Single(activity.Name, [.. activity.Children.Select(Node)]));
        w.Close("},");
        w.Close();
        fragment.Activity = w;
        var items = new List<Fragment>();
        if (activity.Property("Initialized") is { } initialized)
            items.Add(HandlerCode(activity, initialized, $"{activity.Name}.Initialized"));
        items.Add(fragment);
        if (activity.Property("Completed") is { } completed)
            items.Add(HandlerCode(activity, completed, $"{activity.Name}.Completed"));
        return items.Count == 1 ? fragment : Sequence(activity.Name, items);
    }

    /// <summary>A `Listen`: a `Pick` whose branches start with their event (or delay).</summary>
    private Fragment PickTree(Wf3Activity activity)
    {
        var w = new CodeWriter();
        w.Open("new Pick");
        w.Line($"DisplayName = {Quote(activity.Name)},");
        var branches = new List<Fragment>();
        foreach (var branch in activity.Children.Where(c => c.Kind == Wf3ActivityKind.EventDriven))
        {
            var (trigger, action) = TriggerAndAction(branch, branch.Children);
            var b = new CodeWriter();
            b.Open("new PickBranch");
            b.Line($"DisplayName = {Quote(branch.Name)},");
            Slot(b, "Trigger", trigger);
            if (action.Count > 0)
                Slot(b, "Action", Single(branch.Name, action));
            b.Close();
            branches.Add(new Fragment { Activity = b });
        }
        Collection(w, "Branches", branches);
        w.Close();
        return new Fragment { Activity = w };
    }

    /// <summary>The first activity of an event-driven branch (its event or delay), and the others.</summary>
    private (Fragment Trigger, List<Fragment> Action) TriggerAndAction(Wf3Activity branch, List<Wf3Activity> children)
    {
        var first = children.Count > 0 ? children[0] : null;
        if (first?.Kind is Wf3ActivityKind.HandleExternalEvent or Wf3ActivityKind.Delay)
            return (Node(first), [.. children.Skip(1).Select(Node)]);
        var trigger = Sequence(branch.Name, children.Select(Node));
        trigger.Before.Todo("unsupported-activity",
            $"The branch {branch.Name} does not start with an event Baku converts ({first?.Type ?? "nothing"}): its activities are the "
            + "trigger here, which completes at once; make the trigger what the branch waits for.",
            branch.Name, first?.FullType ?? first?.Type);
        return (trigger, []);
    }

    private Fragment EventTree(Wf3Activity activity)
    {
        var fragment = new Fragment();
        if (Event(fragment.Before, activity) is not { } plan)
            return fragment;
        var handler = activity.Property("Invoked") is { } invoked ? handlers.GetValueOrDefault(invoked) : null;
        if (handler is { Syntax: null })
        {
            MissingHandler(fragment.Before, activity, handler.Method);
            handler = null;
        }
        var bound = activity.Properties.FirstOrDefault(p => p.Name == "e" && p.Kind == Wf3PropertyKind.Bind) is { } e ? BindExpression(e.Value) : null;
        var statements = new List<string>();
        if (bound is not null)
            statements.Add($"{bound} = e");
        if (handler is not null)
            statements.Add("data." + handler.Call("e"));
        usesEvent = true;
        var call = $"Event<{plan.Args}>({Quote(activity.Name)}, {EventsClass}.{plan.Name}";
        var w = new CodeWriter();
        switch (statements.Count)
        {
            case 0:
                w.Line(call + ")");
                break;
            case 1:
                w.Line($"{call}, (data, e) => {statements[0]})");
                break;
            default:
                w.Line($"{call}, (data, e) =>");
                w.Line("{");
                foreach (var statement in statements)
                    w.Line("    " + statement + ";");
                w.Line("})");
                break;
        }
        fragment.Activity = w;
        return fragment;
    }

    private Fragment CallTree(Wf3Activity activity)
    {
        var fragment = new Fragment();
        var before = fragment.Before;
        if (activity.Property("InterfaceType") is not { } iface || activity.Property("MethodName") is not { } methodName || !services.TryGetValue(iface, out var service))
        {
            before.Todo("local-service", $"{activity.Name} has no interface type or method name: Baku cannot tell which method it calls.", activity.Name);
            return fragment;
        }
        var outer = locals;
        locals = new HashSet<string>(StringComparer.Ordinal) { "data", "e", "context" };
        var serviceName = locals.Contains(service.Field) ? CodeText.Unique("service", locals) : service.Field;
        locals.Add(serviceName);
        var statements = new List<string>();
        if (activity.Property("MethodInvoking") is { } invoking)
        {
            if (handlers.TryGetValue(invoking, out var handler) && handler.Syntax is not null)
                statements.Add("data." + handler.Call() + ";");
            else
                MissingHandler(before, activity, invoking);
        }
        var method = MethodOf(service.Source, methodName);
        var bindings = activity.Properties.Where(p => p.Name.StartsWith("ParameterBindings.", StringComparison.Ordinal))
            .ToDictionary(p => p.Name["ParameterBindings.".Length..], p => p, StringComparer.Ordinal);
        var arguments = new List<string>();
        var after = new List<string>();
        string? returned = null;
        if (method is not null)
        {
            foreach (var parameter in method.ParameterList.Parameters)
            {
                var name = parameter.Identifier.Text;
                var type = parameter.Type?.ToString();
                var modifier = parameter.Modifiers.FirstOrDefault(m => m.Text is "out" or "ref").Text;
                var value = Binding(before, activity, bindings.GetValueOrDefault(name), type);
                if (modifier is "out" or "ref")
                {
                    var local = CodeText.Unique(CodeText.Camel(name), locals);
                    if (modifier == "ref")
                        statements.Add($"var {local} = {value ?? "default!"};");
                    arguments.Add(modifier == "out" ? $"out var {local}" : $"ref {local}");
                    if (value is not null && bindings.GetValueOrDefault(name)?.Kind == Wf3PropertyKind.Bind)
                        after.Add($"{value} = {local};");
                }
                else
                {
                    arguments.Add(value ?? "default!");
                }
            }
            if (method.ReturnType.ToString() != "void" && bindings.GetValueOrDefault("(ReturnValue)") is { Kind: Wf3PropertyKind.Bind } result)
                returned = BindExpression(result.Value);
        }
        else
        {
            before.Todo("local-service",
                $"The method {methodName} was not found in the sources of {service.Type}: check the arguments of the call (named after the bindings of {activity.Name}).",
                activity.Name, $"{iface}.{methodName}");
            foreach (var (name, binding) in bindings.Where(b => b.Key != "(ReturnValue)"))
                arguments.Add($"{name}: {Binding(before, activity, binding, null) ?? "default!"}");
            if (bindings.GetValueOrDefault("(ReturnValue)") is { Kind: Wf3PropertyKind.Bind } result)
                returned = BindExpression(result.Value);
        }
        locals = outer;
        var invocation = $"{serviceName}.{methodName}({string.Join(", ", arguments)})";
        statements.Add((returned is null ? invocation : $"{returned} = {invocation}") + ";");
        statements.AddRange(after);
        usesCall = true;
        var w = new CodeWriter();
        var call = $"Call<{service.Type}>({Quote(activity.Name)}, ({serviceName}, data) =>";
        if (statements.Count == 1)
        {
            w.Line($"{call} {statements[0].TrimEnd(';')})");
        }
        else
        {
            w.Line(call);
            w.Line("{");
            foreach (var statement in statements)
                w.Line("    " + statement);
            w.Line("})");
        }
        fragment.Activity = w;
        return fragment;
    }

    /// <summary>A literal or bound property as a value of type `type` for an argument: the literal, or `Value&lt;T&gt;(data => …)`.</summary>
    private string? DataValue(CodeWriter w, Wf3Activity activity, Wf3Property property, string type)
    {
        if (property.Kind != Wf3PropertyKind.Bind)
            return Binding(w, activity, property, type);
        var value = Binding(w, activity, property, type);
        if (value is null or "default!")
            return value;
        usesValue = true;
        return $"Value<{type}>(data => {value})";
    }

    /// <summary>The duration of a `Delay`: durable with a store, so no TODO for a long one.</summary>
    private string DelayDuration(CodeWriter w, Wf3Activity delay)
    {
        var property = delay.Properties.FirstOrDefault(p => p.Name == "TimeoutDuration");
        if (property?.Kind == Wf3PropertyKind.Bind)
        {
            if (BindExpression(property.Value) is { } bound)
            {
                usesValue = true;
                return $"Value<TimeSpan>(data => {bound})";
            }
            w.Todo("long-delay", $"The duration of {delay.Name} is bound to another activity ({property.Value}): give it here.", delay.Name, property.Value);
            return "TimeSpan.Zero";
        }
        if (property is null || !TimeSpan.TryParse(property.Value, CultureInfo.InvariantCulture, out var span))
            return "TimeSpan.Zero";
        return CodeText.Duration(span);
    }

    /// <summary>A handler called as a `Code` activity.</summary>
    private Fragment HandlerCode(Wf3Activity activity, string method, string name)
    {
        if (handlers.TryGetValue(method, out var handler) && handler.Syntax is not null)
        {
            usesCode = true;
            return Fragment.Of($"Code({Quote(name)}, data => data.{handler.Call()})");
        }
        var fragment = new Fragment();
        MissingHandler(fragment.Before, activity, method);
        return fragment;
    }

    private Fragment UnsupportedTree(Wf3Activity activity)
    {
        var code = Catalog.Unsupported(activity.Kind) is { } finding ? Json.Kebab(finding) : "unsupported-activity";
        var scope = activity.Kind is Wf3ActivityKind.TransactionScope or Wf3ActivityKind.CompensatableTransactionScope
            or Wf3ActivityKind.CompensatableSequence or Wf3ActivityKind.SynchronizationScope;
        if (scope)
        {
            var sequence = Composite(activity, activity.Name);
            var fragment = new Fragment { Activity = sequence.Activity };
            fragment.Before.Todo(code,
                $"{activity.Name} ({activity.Type}) is not converted: its activities are below, in order, but what the scope added "
                + "(transaction, compensation, synchronization) is to be written by hand (CoreWF has TransactionScope, "
                + "CompensableActivity, NoPersistScope).",
                activity.Name, activity.FullType ?? activity.Type);
            fragment.Before.Append(sequence.Before);
            return fragment;
        }
        var inside = activity.Descendants().Skip(1).Select(a => a.Name).ToList();
        var result = new Fragment();
        result.Before.Todo(code,
            $"{activity.Name} ({activity.Type}) is not converted"
            + (inside.Count > 0 ? $", nor the activities it holds ({string.Join(", ", inside)})" : "")
            + ": write what it did by hand.",
            activity.Name, activity.FullType ?? activity.Type);
        return result;
    }

    // ---- Custom activities ---------------------------------------------------------------------

    private Fragment CustomTree(Wf3Activity activity)
    {
        var type = activity.FullType ?? activity.Type;
        var info = context.Read.Result.CustomActivities.FirstOrDefault(c => c.FullName == activity.FullType);
        var name = CustomClass(type, info, activity.Name);
        var fragment = new Fragment();
        var skipped = new List<string>();
        var w = new CodeWriter();
        w.Open($"new {name}");
        w.Line($"DisplayName = {Quote(activity.Name)},");
        foreach (var property in activity.Properties.Where(p => p.Kind is Wf3PropertyKind.Literal or Wf3PropertyKind.Bind))
        {
            var propertyType = info?.Properties.FirstOrDefault(p => p.Name == property.Name)?.Type;
            var value = propertyType is null ? null : DataValue(fragment.Before, activity, property, context.Stripper.Type(propertyType));
            if (value is null or "default!")
            {
                skipped.Add($"{property.Name} = {property.Value}");
                continue;
            }
            w.Line($"{property.Name} = {value},");
        }
        w.Close();
        fragment.Activity = w;
        if (skipped.Count > 0)
        {
            fragment.Before.Todo("custom-activity",
                $"{activity.Name}: these properties are not passed to {name} (unknown type, or bound to another activity): {string.Join(", ", skipped)}.",
                activity.Name, type);
        }
        if (activity.Children.Count == 0)
            return fragment;
        // A composite custom activity: its children after it, as WF3 ran them from its Execute.
        return Sequence(activity.Name, [fragment, .. activity.Children.Select(Node)]);
    }

    /// <summary>The class generated for a custom activity (once per project): a CodeActivity stub with its arguments.</summary>
    private string CustomClass(string type, Wf3CustomActivity? info, string activityName)
    {
        if (context.CustomActivities.TryGetValue(type, out var existing))
            return existing;
        var shortName = Catalog.ShortName(type);
        var name = CodeText.Identifier(shortName);
        if (context.GeneratedTypes.Contains(name) || context.CustomActivities.ContainsValue(name))
            name = CodeText.Unique(name + "Activity", context.GeneratedTypes);
        context.GeneratedTypes.Add(name);
        context.CustomActivities[type] = name;

        var source = context.Read.Sources.Find(type);
        var declaration = source?.Parts.Select(p => p.Syntax).FirstOrDefault();
        var execute = source?.Parts.SelectMany(p => p.Syntax.Members).OfType<MethodDeclarationSyntax>()
            .FirstOrDefault(e => e.Identifier.Text == "Execute" && e.Modifiers.Any(k => k.Text == "override"));
        var w = new CodeWriter();
        var file = info?.File ?? source?.Parts.Select(p => p.File).FirstOrDefault() ?? info?.Assembly;
        w.Line(context.Header(file is null ? shortName : Path.GetFileName(file)));
        w.Line();
        w.Line("using System.Activities;");
        foreach (var u in source?.Usings.Distinct(StringComparer.Ordinal).Where(context.KeepUsing) ?? [])
            w.Line($"using {u};");
        w.Line();
        w.Line($"namespace {context.Output.RootNamespace};");
        w.Line();
        var doc = declaration is null ? [] : CodeText.CommentLines(declaration);
        if (doc.Count > 0)
            w.Lines(doc);
        else
            w.Line($"/// <summary>The custom activity {shortName} of WF3.</summary>");
        var example = info?.Properties.FirstOrDefault()?.Name;
        w.Line($"/// <remarks>A CoreWF activity: its properties are arguments (read with <c>{(example is null ? "" : example + ".")}Get(context)</c>).</remarks>");
        w.Open($"public sealed class {name} : CodeActivity");
        foreach (var property in info?.Properties ?? [])
        {
            var syntax = source?.Parts.SelectMany(p => p.Syntax.Members).OfType<PropertyDeclarationSyntax>().FirstOrDefault(p => p.Identifier.Text == property.Name);
            if (syntax is not null)
                w.Lines(CodeText.CommentLines(syntax));
            w.Line($"public InArgument<{context.Stripper.Type(property.Type)}> {property.Name} {{ get; set; }} = new();");
            w.Line();
        }
        w.Open("protected override void Execute(CodeActivityContext context)");
        var message = $"Write here what the custom activity {shortName} did: WF3 ran its Execute method"
            + (execute?.Body is not null ? " (copied below)" : info?.Assembly is not null ? $", read from {Path.GetFileName(info.Assembly)} (decompile it to see the code)" : "")
            + "; read its arguments with Get(context). If it was a composite activity, the workflow runs its children after it.";
        w.Todo("custom-activity", message, activityName, type);
        if (execute?.Body is { } executeBody)
        {
            foreach (var line in CodeText.InnerLines(executeBody))
                w.Line(line.Length == 0 ? "//" : "// " + line);
        }
        w.Close();
        w.Close();
        customFiles.Add((name, w, file is not null && info?.Assembly != file ? file : null));
        return name;
    }

    // ---- State machine -------------------------------------------------------------------------

    /// <summary>The `SetState` ending an activity list, if any.</summary>
    private static Wf3Activity? TrailingSetState(List<Wf3Activity> children) =>
        children.Count > 0 && children[^1].Kind == Wf3ActivityKind.SetState ? children[^1] : null;

    private void StateMachineTree(CodeWriter w)
    {
        var states = LeafStates();
        var completed = workflow.Root.Property("CompletedStateName");
        var initial = workflow.Root.Property("InitialStateName") ?? states.FirstOrDefault()?.Name;
        var names = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var state in states)
            names[state.Name] = CodeText.Unique(CodeText.Camel(state.Name), locals);
        // A WF3 event that leaves the state unchanged runs neither its finalization nor its initialization; a CoreWF
        // transition back to the state runs Exit and Entry: `staying` skips them.
        var stays = states.Where(s => s.Name != completed && EventsOf(s).Any(e => TrailingSetState(e.Children) is null)
            && s.Children.Any(c => c.Kind is Wf3ActivityKind.StateInitialization or Wf3ActivityKind.StateFinalization)).ToHashSet();
        var staying = stays.Count > 0 ? CodeText.Unique("staying", locals) : null;
        var final = new HashSet<string>(StringComparer.Ordinal);
        if (completed is not null && names.ContainsKey(completed))
            final.Add(completed);

        var bodies = new List<(Wf3Activity State, CodeWriter Body, bool Waits)>();
        foreach (var state in states)
        {
            var body = new CodeWriter();
            var waits = StateBody(body, state, names, staying, stays.Contains(state), state.Name == completed);
            bodies.Add((state, body, waits));
        }
        foreach (var (state, _, waits) in bodies)
        {
            if (!waits && state.Name != completed)
                final.Add(state.Name);
        }

        foreach (var state in states)
            w.Line($"var {names[state.Name]} = new State {{ DisplayName = {Quote(state.Name)}{(final.Contains(state.Name) ? ", IsFinal = true" : "")} }};");
        if (staying is not null)
        {
            w.Comment("An event that leaves the state as it is: WF3 ran neither the state's finalization nor its initialization again.");
            w.Line($"var {staying} = new Variable<bool>({Quote(staying)});");
        }
        if (completed is null || !names.ContainsKey(completed))
        {
            w.Todo("unsupported-activity",
                $"{workflow.Name} has no completed state (CompletedStateName): CoreWF ends a state machine in a final state; mark one with IsFinal.",
                null, completed);
        }
        foreach (var (state, body, waits) in bodies)
        {
            w.Line();
            w.Comment($"{state.Name} (State)");
            if (!waits && state.Name != completed)
            {
                w.Todo("unsupported-activity",
                    $"{state.Name} waits for nothing (WF3 left the instance idle there): a CoreWF state needs a transition, or is final; "
                    + "it is final here.",
                    state.Name, state.Name);
            }
            w.Append(body);
        }
        w.Line();
        w.Open("return new StateMachine");
        w.Line($"DisplayName = {Quote(workflow.Name)},");
        if (initial is not null && names.TryGetValue(initial, out var initialName))
            w.Line($"InitialState = {initialName},");
        w.Line($"States = {{ {string.Join(", ", states.Select(s => names[s.Name]))} }},");
        if (staying is not null)
            w.Line($"Variables = {{ {staying} }},");
        w.Close("};");
    }

    /// <summary>The entry, exit and transitions of a state; false when it waits for nothing (no transition).</summary>
    private bool StateBody(CodeWriter w, Wf3Activity state, Dictionary<string, string> names, string? staying, bool stays, bool isCompleted)
    {
        var local = names[state.Name];
        var initialization = state.Children.FirstOrDefault(c => c.Kind == Wf3ActivityKind.StateInitialization);
        var finalization = state.Children.FirstOrDefault(c => c.Kind == Wf3ActivityKind.StateFinalization);
        var transitions = 0;
        if (initialization is not null)
        {
            var setState = TrailingSetState(initialization.Children);
            var children = initialization.Children.Where(c => c != setState).Select(Node).ToList();
            var entry = Single(initialization.Name, children);
            if (stays && staying is not null)
                entry = StayGuard(entry, staying, true);
            w.Comment($"{initialization.Name} (StateInitialization)");
            if (entry.Activity is not null || entry.Before.LineCount > 0)
                Assignment(w, $"{local}.Entry", entry);
            if (setState is not null && !isCompleted && Target(w, setState, names) is { } target)
            {
                // A transition with no trigger: taken as soon as the entry completes.
                w.Line($"{local}.Transitions.Add(new Transition {{ DisplayName = {Quote(setState.Name)}, To = {target} }});");
                transitions++;
            }
        }
        if (finalization is not null)
        {
            var exit = Single(finalization.Name, [.. finalization.Children.Select(Node)]);
            if (stays && staying is not null)
                exit = StayGuard(exit, staying, false);
            w.Comment($"{finalization.Name} (StateFinalization)");
            Assignment(w, $"{local}.Exit", exit);
        }
        if (isCompleted)
            return true;
        foreach (var eventDriven in EventsOf(state))
        {
            var setState = TrailingSetState(eventDriven.Children);
            var children = eventDriven.Children.Where(c => c != setState).ToList();
            var (trigger, action) = TriggerAndAction(eventDriven, children);
            string to;
            if (setState is null)
            {
                to = local;
                if (stays && staying is not null)
                    action.Add(Fragment.Of($"new Assign<bool> {{ To = {staying}, Value = true }}"));
            }
            else
            {
                to = Target(trigger.Before, setState, names) ?? local;
            }
            var t = new CodeWriter();
            t.Open("new Transition");
            t.Line($"DisplayName = {Quote(eventDriven.Name)},");
            Slot(t, "Trigger", trigger);
            if (action.Count > 0)
                Slot(t, "Action", Single(eventDriven.Name, action));
            t.Line($"To = {to},");
            t.Close();
            if (setState is null)
                w.Comment($"{eventDriven.Name} (EventDriven) leaves the state as it is.");
            Assignment(w, $"{local}.Transitions.Add", new Fragment { Activity = t }, call: true);
            transitions++;
        }
        return transitions > 0;
    }

    /// <summary>The local of the state a `SetState` goes to, or null (with a TODO) when it is not a state of the machine.</summary>
    private static string? Target(CodeWriter w, Wf3Activity setState, Dictionary<string, string> names)
    {
        if (setState.Property("TargetStateName") is { } target && names.TryGetValue(target, out var local))
            return local;
        w.Todo("unsupported-activity", $"{setState.Name} sets the state {setState.Property("TargetStateName") ?? "(none)"}, which is not a state of this state machine.", setState.Name, setState.Property("TargetStateName"));
        return null;
    }

    /// <summary>The entry (or exit) of a state skipped when an event left the state as it is; the entry clears the flag.</summary>
    private static Fragment StayGuard(Fragment activity, string staying, bool entry)
    {
        var w = new CodeWriter();
        w.Open("new If");
        w.Line($"Condition = {staying},");
        if (entry)
            w.Line($"Then = new Assign<bool> {{ To = {staying}, Value = false }},");
        Slot(w, "Else", activity);
        w.Close();
        return new Fragment { Activity = w };
    }

    /// <summary>`target = expression;` (or `target(expression);`) after the fragment's comments.</summary>
    private static void Assignment(CodeWriter w, string target, Fragment fragment, bool call = false)
    {
        w.Append(fragment.Before);
        if (fragment.Activity is null)
            return;
        w.Append(fragment.Activity, call ? target + "(" : target + " = ").Suffix(call ? ");" : ";");
    }
}
