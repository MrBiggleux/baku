// The activity tree as the statements of `RunAsync` (ADR 0020, activity mapping, plain C#).
using System.Globalization;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Baku.Wf3;

internal sealed partial class WorkflowConverter
{
    /// <summary>A `Delay` at least this long needs the process to stay up (decision W8).</summary>
    private static readonly TimeSpan LongDelay = TimeSpan.FromMinutes(1);

    /// <summary>`Task.Delay` cannot wait longer (about 49.7 days).</summary>
    private static readonly TimeSpan LongestDelay = TimeSpan.FromMilliseconds(uint.MaxValue - 1);

    /// <summary>Handlers called before the activity runs, after it, whatever its kind.</summary>
    private static readonly HashSet<string> BeforeHandlers = new(StringComparer.Ordinal) { "Initialized", "Executing" };
    private static readonly HashSet<string> AfterHandlers = new(StringComparer.Ordinal) { "Completed", "Closed" };

    private static IEnumerable<string> ConsumedHandlers(Wf3ActivityKind kind) => kind switch
    {
        Wf3ActivityKind.Code => ["ExecuteCode"],
        Wf3ActivityKind.CallExternalMethod => ["MethodInvoking"],
        Wf3ActivityKind.HandleExternalEvent => ["Invoked"],
        Wf3ActivityKind.Delay => ["InitializeTimeoutDuration"],
        Wf3ActivityKind.Replicator => ["Initialized", "Completed", "ChildInitialized", "ChildCompleted"],
        _ => [],
    };

    private CodeWriter RunAsync()
    {
        locals = new HashSet<string>(StringComparer.Ordinal) { Token };
        var body = new CodeWriter();
        if (stateMachine)
            StateMachine(body);
        else
            Activity(body, workflow.Root);
        var w = new CodeWriter();
        w.Line("/// <summary>Runs the workflow until it completes (it was <c>WorkflowInstance.Start</c>).</summary>");
        if (body.HasAwait)
        {
            w.Open($"public async Task RunAsync(CancellationToken {Token} = default)");
            w.Append(body);
        }
        else
        {
            w.Open($"public Task RunAsync(CancellationToken {Token} = default)");
            w.Append(body);
            w.Line("return Task.CompletedTask;");
        }
        w.Close();
        return w;
    }

    private void Activity(CodeWriter w, Wf3Activity activity)
    {
        var properties = activity.Properties.Where(p => p.Kind == Wf3PropertyKind.Handler).ToList();
        var consumed = ConsumedHandlers(activity.Kind).ToHashSet(StringComparer.Ordinal);
        foreach (var property in properties.Where(p => !consumed.Contains(p.Name) && BeforeHandlers.Contains(p.Name)))
            CallHandler(w, activity, property.Value);
        foreach (var property in properties.Where(p => !consumed.Contains(p.Name) && !BeforeHandlers.Contains(p.Name) && !AfterHandlers.Contains(p.Name)))
        {
            w.Todo("handler-body",
                $"The {property.Name} handler {property.Value} of {activity.Name} is not called: WF3 raised that event of the "
                + "activity, which has no equivalent here. Call it where it belongs.",
                activity.Name, property.Value);
        }
        Body(w, activity);
        foreach (var property in properties.Where(p => !consumed.Contains(p.Name) && AfterHandlers.Contains(p.Name)))
            CallHandler(w, activity, property.Value);
    }

    private void Body(CodeWriter w, Wf3Activity activity)
    {
        switch (activity.Kind)
        {
            case Wf3ActivityKind.SequentialWorkflow or Wf3ActivityKind.Sequence or Wf3ActivityKind.IfElseBranch or Wf3ActivityKind.EventDriven
                or Wf3ActivityKind.StateInitialization or Wf3ActivityKind.StateFinalization or Wf3ActivityKind.CancellationHandler
                or Wf3ActivityKind.FaultHandler:
                Composite(w, activity);
                break;
            case Wf3ActivityKind.Code:
                if (activity.Property("ExecuteCode") is { } handler)
                    CallHandler(w, activity, handler);
                break;
            case Wf3ActivityKind.IfElse:
                IfElse(w, activity);
                break;
            case Wf3ActivityKind.While:
                While(w, activity);
                break;
            case Wf3ActivityKind.Parallel:
                Parallel(w, activity);
                break;
            case Wf3ActivityKind.Replicator:
                Replicator(w, activity);
                break;
            case Wf3ActivityKind.Delay:
                if (activity.Property("InitializeTimeoutDuration") is { } initialize)
                    CallHandler(w, activity, initialize);
                w.Line($"await Task.Delay({Duration(w, activity)}, {Token});");
                break;
            case Wf3ActivityKind.Listen:
                Listen(w, activity.Name, [.. activity.Children.Where(c => c.Kind == Wf3ActivityKind.EventDriven)], $"{activity.Name} (Listen)");
                break;
            case Wf3ActivityKind.HandleExternalEvent:
                if (Event(w, activity) is { } plan)
                {
                    Persistence(w, activity.Name, plan.Event);
                    CompleteEvent(w, activity, $"await {eventsField}.{plan.Name}Async({Token})");
                }
                break;
            case Wf3ActivityKind.CallExternalMethod:
                CallMethod(w, activity);
                break;
            case Wf3ActivityKind.Policy:
                if (activity.Property("RuleSetReference") is { } ruleSet && ruleSetMethods.TryGetValue(ruleSet, out var method))
                    w.Line($"{method}();");
                else
                    w.Todo("unsupported-activity", $"The rule set {activity.Property("RuleSetReference") ?? "(none)"} of {activity.Name} is not in the .rules file of the workflow.", activity.Name, activity.Property("RuleSetReference"));
                break;
            case Wf3ActivityKind.Terminate:
            {
                var error = ValueOf(w, activity, "Error", "string") ?? $"\"The workflow was terminated ({activity.Name}).\"";
                w.Line($"throw new InvalidOperationException({error});");
                break;
            }
            case Wf3ActivityKind.Throw:
                if (activity.Properties.FirstOrDefault(p => p.Name == "Fault") is { Kind: Wf3PropertyKind.Bind } && ValueOf(w, activity, "Fault", null) is { } fault)
                    w.Line($"throw {fault};");
                else if (activity.Properties.FirstOrDefault(p => p.Name == "FaultType") is { Kind: Wf3PropertyKind.Type } faultType)
                    w.Line($"throw new {context.Stripper.Type(TypeName(faultType.Value))}();");
                else
                    w.Line($"throw new InvalidOperationException(\"{activity.Name}\");");
                break;
            case Wf3ActivityKind.SetState:
                SetState(w, activity);
                break;
            case Wf3ActivityKind.Custom:
                Custom(w, activity);
                break;
            case Wf3ActivityKind.FaultHandlers or Wf3ActivityKind.CompensationHandler:
                break; // Written by their parent (Composite).
            case Wf3ActivityKind.Unknown:
                w.Todo("unknown-type", $"{activity.Name} is of a type Baku could not resolve ({activity.FullType ?? activity.Type}): convert it by hand.", activity.Name, activity.FullType ?? activity.Type);
                break;
            default:
                Unsupported(w, activity);
                break;
        }
    }

    /// <summary>The children of a sequence, in a `try` when it has fault or cancellation handlers.</summary>
    private void Composite(CodeWriter w, Wf3Activity activity)
    {
        var body = activity.Children.Where(c => c.Kind is not (Wf3ActivityKind.FaultHandlers or Wf3ActivityKind.CancellationHandler or Wf3ActivityKind.CompensationHandler)).ToList();
        var faults = activity.Children.Where(c => c.Kind == Wf3ActivityKind.FaultHandlers).SelectMany(c => c.Children).Where(c => c.Kind == Wf3ActivityKind.FaultHandler).ToList();
        var cancellation = activity.Children.FirstOrDefault(c => c.Kind == Wf3ActivityKind.CancellationHandler);
        foreach (var compensation in activity.Children.Where(c => c.Kind == Wf3ActivityKind.CompensationHandler))
        {
            w.Todo("compensation",
                $"The compensation handler {compensation.Name} of {activity.Name} is not converted: WF3 ran it to undo the activity "
                + "when a later step asked for compensation.",
                compensation.Name, activity.Name);
        }
        if (faults.Count == 0 && cancellation is null)
        {
            foreach (var child in body)
                Activity(w, child);
            return;
        }
        w.Open("try");
        foreach (var child in body)
            Activity(w, child);
        w.Close();
        if (cancellation is not null)
        {
            w.Open("catch (OperationCanceledException)");
            w.Comment($"{cancellation.Name} (CancellationHandler)");
            Activity(w, cancellation);
            w.Line("throw;");
            w.Close();
        }
        foreach (var fault in faults)
        {
            var type = fault.Properties.FirstOrDefault(p => p.Name == "FaultType" && p.Kind == Wf3PropertyKind.Type) is { } t
                ? context.Stripper.Type(TypeName(t.Value))
                : "Exception";
            var bound = fault.Properties.FirstOrDefault(p => p.Name == "Fault" && p.Kind == Wf3PropertyKind.Bind) is { } b ? BindExpression(b.Value) : null;
            if (bound is not null)
            {
                var name = CodeText.Unique(CodeText.Camel(fault.Name) + "Exception", locals);
                w.Open($"catch ({type} {name})");
                w.Line($"{bound} = {name};");
            }
            else
            {
                w.Open($"catch ({type})");
            }
            w.Comment($"{fault.Name} (FaultHandler)");
            Activity(w, fault);
            w.Close();
        }
    }

    private void IfElse(CodeWriter w, Wf3Activity activity)
    {
        var branches = activity.Children.Where(c => c.Kind == Wf3ActivityKind.IfElseBranch).ToList();
        if (branches.Count == 0)
            return;
        w.Comment($"{activity.Name} (IfElse)");
        for (var i = 0; i < branches.Count; i++)
        {
            var branch = branches[i];
            var condition = Condition(w, branch, "Condition");
            if (condition is null && i == 0)
            {
                w.Comment($"{branch.Name} has no condition: it always runs.");
                Activity(w, branch);
                return;
            }
            var header = condition is null
                ? "else"
                : i == 0 ? $"if ({condition})" : $"else if ({condition})";
            w.Open(header);
            Activity(w, branch);
            w.Close();
            if (condition is null)
                return;
        }
    }

    private void While(CodeWriter w, Wf3Activity activity)
    {
        var condition = Condition(w, activity, "Condition");
        if (condition is null)
        {
            w.Todo("unsupported-activity", $"{activity.Name} has no condition (WF3 refused it): write one.", activity.Name);
            condition = "false";
        }
        w.Comment($"{activity.Name} (While)");
        w.Open($"while ({condition})");
        Composite(w, activity);
        w.Close();
    }

    private void Parallel(CodeWriter w, Wf3Activity activity)
    {
        w.Comment($"{activity.Name} (Parallel): its branches run together; WF3 ran them on one thread, switching at their waits.");
        var calls = new List<string>();
        foreach (var branch in activity.Children)
        {
            var name = CodeText.Unique(CodeText.Pascal(branch.Name) + "Async", locals);
            var body = new CodeWriter();
            Activity(body, branch);
            if (body.HasAwait)
            {
                w.Open($"async Task {name}()");
                w.Append(body);
            }
            else
            {
                w.Open($"Task {name}()");
                w.Append(body);
                w.Line("return Task.CompletedTask;");
            }
            w.Close();
            w.Line();
            calls.Add($"{name}()");
        }
        w.Line($"await Task.WhenAll({string.Join(", ", calls)});");
    }

    private void Replicator(CodeWriter w, Wf3Activity activity)
    {
        var parallel = activity.Property("ExecutionType")?.EndsWith("Parallel", StringComparison.Ordinal) == true;
        var data = activity.Properties.FirstOrDefault(p => p.Name == "InitialChildData") is { Kind: Wf3PropertyKind.Bind } bind ? BindExpression(bind.Value) : null;
        if (data is null)
        {
            w.Todo("unsupported-activity", $"{activity.Name} (Replicator): its InitialChildData is not bound to a member of the workflow: give the list of items it runs its activity for.", activity.Name);
            data = "Array.Empty<object>()";
        }
        if (activity.Property("Initialized") is { } initialized)
            CallHandler(w, activity, initialized);
        if (activity.Property("ChildInitialized") is { } childInitialized)
        {
            w.Todo("handler-body",
                $"{activity.Name}: WF3 gave each run its item through {childInitialized} (ReplicatorChildEventArgs.InstanceData): use "
                + "the loop's item in the activity instead.",
                activity.Name, childInitialized);
        }
        var item = CodeText.Unique(CodeText.Camel(activity.Name) + "Item", locals);
        var body = new CodeWriter();
        foreach (var child in activity.Children)
            Activity(body, child);
        var until = Condition(w, activity, "UntilCondition");
        w.Comment($"{activity.Name} (Replicator, {(parallel ? "parallel" : "sequential")}): its activity once per item.");
        if (parallel)
        {
            if (until is not null)
                w.Todo("unsupported-activity", $"{activity.Name} stops when {until} is true: a parallel replicator cannot stop early here.", activity.Name);
            w.Open($"await Task.WhenAll({data}.Cast<object>().Select({(body.HasAwait ? "async " : "")}{item} =>");
            w.Append(body);
            if (!body.HasAwait)
                w.Line("return Task.CompletedTask;");
            w.Close("}));");
        }
        else
        {
            w.Open($"foreach (var {item} in {data})");
            w.Append(body);
            if (until is not null)
            {
                w.Open($"if ({until})");
                w.Line("break;");
                w.Close();
            }
            w.Close();
        }
        if (activity.Property("Completed") is { } completed)
            CallHandler(w, activity, completed);
    }

    /// <summary>
    /// The branches of a `Listen` (or the events of a state): each one's first activity (an
    /// event or a delay) is started, the first to finish wins, the others are cancelled, then
    /// the winning branch runs.
    /// </summary>
    private void Listen(CodeWriter w, string prefix, List<Wf3Activity> branches, string what)
    {
        if (branches.Count == 0)
            return;
        if (branches.Count == 1)
        {
            Activity(w, branches[0]);
            return;
        }
        var cancellation = CodeText.Unique(CodeText.Camel(prefix) + "Cancellation", locals);
        var tasks = new List<(Wf3Activity Branch, string Task, EventPlan? Plan, int Skip)>();
        if (branches.Select(b => b.Children.FirstOrDefault()).FirstOrDefault(f => f?.Kind == Wf3ActivityKind.HandleExternalEvent) is { } firstEvent)
            Persistence(w, firstEvent.Name, firstEvent.Property("EventName") ?? firstEvent.Name);
        w.Comment($"{what}: the branch whose first event comes first runs, the others are cancelled.");
        w.Open($"using (var {cancellation} = CancellationTokenSource.CreateLinkedTokenSource({Token}))");
        foreach (var branch in branches)
        {
            var task = CodeText.Unique(CodeText.Camel(branch.Name) + "Event", locals);
            var first = branch.Children.FirstOrDefault();
            EventPlan? plan = null;
            string start;
            var skip = 1;
            if (first?.Kind == Wf3ActivityKind.HandleExternalEvent && Event(w, first) is { } eventPlan)
            {
                plan = eventPlan;
                Persistence(w, first.Name, plan.Event);
                start = $"{eventsField}.{plan.Name}Async({cancellation}.Token)";
            }
            else if (first?.Kind == Wf3ActivityKind.Delay)
            {
                if (first.Property("InitializeTimeoutDuration") is { } initialize)
                    CallHandler(w, first, initialize);
                start = $"Task.Delay({Duration(w, first)}, {cancellation}.Token)";
            }
            else
            {
                w.Todo("unsupported-activity",
                    $"The branch {branch.Name} does not start with an event Baku converts ({first?.Type ?? "nothing"}): start the task it waits for here.",
                    branch.Name, first?.FullType ?? first?.Type);
                start = $"Task.Delay(Timeout.Infinite, {cancellation}.Token)";
                skip = 0;
            }
            w.Line($"var {task} = {start};");
            tasks.Add((branch, task, plan, skip));
        }
        var winner = CodeText.Unique(CodeText.Camel(prefix) + "First", locals);
        w.Line($"var {winner} = await Task.WhenAny({string.Join(", ", tasks.Select(t => t.Task))});");
        w.Line($"{cancellation}.Cancel();");
        for (var i = 0; i < tasks.Count; i++)
        {
            var (branch, task, plan, skip) = tasks[i];
            w.Open(i == 0 ? $"if ({winner} == {task})" : i == tasks.Count - 1 ? "else" : $"else if ({winner} == {task})");
            var children = branch.Children;
            if (plan is not null)
                CompleteEvent(w, children[0], $"await {task}");
            else
                w.Line($"await {task};");
            foreach (var child in children.Skip(skip))
                Activity(w, child);
            w.Close();
        }
        w.Close();
    }

    /// <summary>The event of a `HandleExternalEvent`, or null (with a TODO) when it has no interface or event name.</summary>
    private EventPlan? Event(CodeWriter w, Wf3Activity activity)
    {
        if (activity.Property("InterfaceType") is { } iface && activity.Property("EventName") is { } name && events.TryGetValue((iface, name), out var plan))
            return plan;
        w.Todo("local-service", $"{activity.Name} has no interface type or event name: Baku cannot tell which event it waits for.", activity.Name);
        return null;
    }

    /// <summary>After the event came (`awaited` is its awaited task): its `e` bind and its Invoked handler.</summary>
    private void CompleteEvent(CodeWriter w, Wf3Activity activity, string awaited)
    {
        var handler = activity.Property("Invoked") is { } invoked ? handlers.GetValueOrDefault(invoked) : null;
        var bound = activity.Properties.FirstOrDefault(p => p.Name == "e" && p.Kind == Wf3PropertyKind.Bind) is { } e ? BindExpression(e.Value) : null;
        if (handler is { Syntax: null })
        {
            MissingHandler(w, activity, handler.Method);
            handler = null;
        }
        if (bound is not null)
        {
            w.Line($"{bound} = {awaited};");
            if (handler is not null)
                w.Line(handler.Call(bound) + ";");
        }
        else if (handler is { PassesArgument: true })
        {
            w.Line(handler.Call(awaited) + ";");
        }
        else
        {
            w.Line(awaited + ";");
            if (handler is not null)
                w.Line(handler.Call() + ";");
        }
    }

    private void CallMethod(CodeWriter w, Wf3Activity activity)
    {
        if (activity.Property("InterfaceType") is not { } iface || activity.Property("MethodName") is not { } methodName || !services.TryGetValue(iface, out var service))
        {
            w.Todo("local-service", $"{activity.Name} has no interface type or method name: Baku cannot tell which method it calls.", activity.Name);
            return;
        }
        if (activity.Property("MethodInvoking") is { } invoking)
            CallHandler(w, activity, invoking);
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
                var value = Binding(w, activity, bindings.GetValueOrDefault(name), type);
                if (modifier is "out" or "ref")
                {
                    var local = CodeText.Unique(CodeText.Camel(activity.Name) + CodeText.Pascal(name), locals);
                    if (modifier == "ref")
                        w.Line($"var {local} = {value ?? "default!"};");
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
            w.Todo("local-service",
                $"The method {methodName} was not found in the sources of {service.Type}: check the arguments of the call (named after the bindings of {activity.Name}).",
                activity.Name, $"{iface}.{methodName}");
            foreach (var (name, binding) in bindings.Where(b => b.Key != "(ReturnValue)"))
                arguments.Add($"{name}: {Binding(w, activity, binding, null) ?? "default!"}");
            if (bindings.GetValueOrDefault("(ReturnValue)") is { Kind: Wf3PropertyKind.Bind } result)
                returned = BindExpression(result.Value);
        }
        var call = $"{service.Field}.{methodName}({string.Join(", ", arguments)})";
        w.Line(returned is null ? call + ";" : $"{returned} = {call};");
        foreach (var line in after)
            w.Line(line);
    }

    /// <summary>A parameter binding of a `CallExternalMethod` as an expression; null when unbound.</summary>
    private string? Binding(CodeWriter w, Wf3Activity activity, Wf3Property? binding, string? type)
    {
        switch (binding?.Kind)
        {
            case null:
                return null;
            case Wf3PropertyKind.Bind:
                if (BindExpression(binding.Value) is { } expression)
                    return expression;
                w.Todo("local-service", $"{binding.Name} of {activity.Name} is bound to another activity ({binding.Value}): pass that value.", activity.Name, binding.Value);
                return "default!";
            default:
                return CodeText.Literal(binding.Value, type);
        }
    }

    /// <summary>A property of an activity (a literal or a bind) as an expression of type `type`; null when absent.</summary>
    private string? ValueOf(CodeWriter w, Wf3Activity activity, string name, string? type) =>
        activity.Properties.FirstOrDefault(p => p.Name == name) is { } property ? Binding(w, activity, property, type) : null;

    /// <summary>
    /// `Workflow.Path` (an `ActivityBind` to the workflow itself) as `Path` (`data.Path` for CoreWF, in a lambda
    /// on the workflow's data); null for a bind to another activity.
    /// </summary>
    private string? BindExpression(string bind)
    {
        var path = BindPath(bind);
        if (path is null)
            return null;
        if (coreWf)
            return path.Length == 0 ? "data" : "data." + path;
        return path.Length == 0 ? "this" : path;
    }

    /// <summary>The path of a bind to the workflow itself (empty for the workflow), null for a bind to another activity.</summary>
    private string? BindPath(string bind)
    {
        var dot = bind.IndexOf('.', StringComparison.Ordinal);
        var name = dot < 0 ? bind : bind[..dot];
        if (name != workflow.Root.Name && name != workflow.Name)
            return null;
        return dot < 0 ? "" : bind[(dot + 1)..];
    }

    /// <summary>A condition of an activity (`Condition`, `UntilCondition`) as an expression; null when there is none.</summary>
    private string? Condition(CodeWriter w, Wf3Activity activity, string name)
    {
        var property = activity.Properties.FirstOrDefault(p => p.Name == name && p.Kind is Wf3PropertyKind.CodeCondition or Wf3PropertyKind.RuleCondition);
        switch (property?.Kind)
        {
            case Wf3PropertyKind.CodeCondition:
                if (handlers.TryGetValue(property.Value, out var handler) && handler.Syntax is not null)
                    return handler.Call();
                MissingHandler(w, activity, property.Value);
                return "false";
            case Wf3PropertyKind.RuleCondition:
                if (conditionMethods.TryGetValue(property.Value, out var method))
                    return $"{method}()";
                w.Todo("unsupported-activity", $"The condition {property.Value} of {activity.Name} is not in the .rules file of the workflow.", activity.Name, property.Value);
                return "false";
            default:
                return null;
        }
    }

    /// <summary>The duration of a `Delay` (TODOs when it is long); `w` receives the TODOs.</summary>
    private string Duration(CodeWriter w, Wf3Activity delay)
    {
        var property = delay.Properties.FirstOrDefault(p => p.Name == "TimeoutDuration");
        if (property?.Kind == Wf3PropertyKind.Bind)
        {
            if (BindExpression(property.Value) is { } bound)
            {
                Persistence(w, delay.Name, property.Value);
                return bound;
            }
            w.Todo("long-delay", $"The duration of {delay.Name} is bound to another activity ({property.Value}): give it here.", delay.Name, property.Value);
            return "TimeSpan.Zero";
        }
        if (property is null || !TimeSpan.TryParse(property.Value, CultureInfo.InvariantCulture, out var span))
            return "TimeSpan.Zero";
        if (span >= LongDelay)
        {
            w.Todo("long-delay",
                $"{delay.Name} waits {Human(span)}: this process must stay up all that time"
                + (span > LongestDelay ? ", and Task.Delay cannot wait more than 49 days" : "")
                + ". For long waits, a scheduler (or the CoreWF target) fits better.",
                delay.Name, property.Value);
            Persistence(w, delay.Name, property.Value);
        }
        return CodeText.Duration(span);
    }

    private static string Human(TimeSpan span)
    {
        static string Unit(long n, string unit) => $"{n.ToString(CultureInfo.InvariantCulture)} {unit}{(n == 1 ? "" : "s")}";
        if (span.Ticks % TimeSpan.TicksPerDay == 0)
            return Unit(span.Ticks / TimeSpan.TicksPerDay, "day");
        if (span.Ticks % TimeSpan.TicksPerHour == 0)
            return Unit(span.Ticks / TimeSpan.TicksPerHour, "hour");
        if (span.Ticks % TimeSpan.TicksPerMinute == 0)
            return Unit(span.Ticks / TimeSpan.TicksPerMinute, "minute");
        return span.ToString("c", CultureInfo.InvariantCulture);
    }

    /// <summary>Once per workflow, at the first wait of a sequential workflow (a state machine has it at the top).</summary>
    private void Persistence(CodeWriter w, string activity, string detail)
    {
        if (persistenceReported || stateMachine)
            return;
        persistenceReported = true;
        w.Todo("persistence",
            $"WF3 could unload {workflow.Name} to its persistence store while it waited here; this code keeps it in memory only. "
            + "If the wait must survive a restart, save the workflow's fields and resume from them (instances already persisted by "
            + "WF3 cannot move: let the old host finish them).",
            activity, detail);
    }

    private void CallHandler(CodeWriter w, Wf3Activity activity, string method)
    {
        if (handlers.TryGetValue(method, out var handler) && handler.Syntax is not null)
            w.Line(handler.Call() + ";");
        else
            MissingHandler(w, activity, method);
    }

    private static void MissingHandler(CodeWriter w, Wf3Activity activity, string method) =>
        w.Todo("handler-body", $"The handler {method} of {activity.Name} was not found in the class: write it.", activity.Name, method);

    private void Unsupported(CodeWriter w, Wf3Activity activity)
    {
        var code = Catalog.Unsupported(activity.Kind) is { } finding ? Json.Kebab(finding) : "unsupported-activity";
        var scope = activity.Kind is Wf3ActivityKind.TransactionScope or Wf3ActivityKind.CompensatableTransactionScope
            or Wf3ActivityKind.CompensatableSequence or Wf3ActivityKind.SynchronizationScope;
        if (scope)
        {
            w.Todo(code,
                $"{activity.Name} ({activity.Type}) is not converted: its activities are below, in order, but what the scope added "
                + "(transaction, compensation, synchronization) is to be written by hand.",
                activity.Name, activity.FullType ?? activity.Type);
            Composite(w, activity);
            return;
        }
        var inside = activity.Descendants().Skip(1).Select(a => a.Name).ToList();
        w.Todo(code,
            $"{activity.Name} ({activity.Type}) is not converted"
            + (inside.Count > 0 ? $", nor the activities it holds ({string.Join(", ", inside)})" : "")
            + ": write what it did by hand.",
            activity.Name, activity.FullType ?? activity.Type);
    }

    private void Custom(CodeWriter w, Wf3Activity activity)
    {
        var info = context.Read.Result.CustomActivities.FirstOrDefault(c => c.FullName == activity.FullType);
        var method = CodeText.Unique(CodeText.Pascal(activity.Name) + "Async", members);
        var parameters = new List<string>();
        var arguments = new List<string>();
        var skipped = new List<string>();
        foreach (var property in activity.Properties.Where(p => p.Kind is Wf3PropertyKind.Literal or Wf3PropertyKind.Bind))
        {
            var propertyType = info?.Properties.FirstOrDefault(p => p.Name == property.Name)?.Type;
            var value = property.Kind == Wf3PropertyKind.Bind ? BindExpression(property.Value) : propertyType is null ? null : CodeText.Literal(property.Value, propertyType);
            if (propertyType is null || value is null)
            {
                skipped.Add($"{property.Name} = {property.Value}");
                continue;
            }
            parameters.Add($"{context.Stripper.Type(propertyType)} {CodeText.Camel(property.Name)}");
            arguments.Add(value);
        }
        parameters.Add($"CancellationToken {Token}");
        arguments.Add(Token);
        w.Line($"await {method}({string.Join(", ", arguments)});");

        var m = new CodeWriter();
        var type = activity.FullType ?? activity.Type;
        m.Line($"/// <summary>The custom activity <c>{activity.Name}</c> ({Catalog.ShortName(type)}).</summary>");
        var outerLocals = locals;
        locals = new HashSet<string>(StringComparer.Ordinal) { Token };
        var body = new CodeWriter();
        var source = context.Read.Sources.Find(type);
        var execute = source?.Parts.SelectMany(p => p.Syntax.Members).OfType<MethodDeclarationSyntax>()
            .FirstOrDefault(e => e.Identifier.Text == "Execute" && e.Modifiers.Any(k => k.Text == "override"));
        var message = $"Write here what the custom activity {Catalog.ShortName(type)} did: WF3 ran its Execute method"
            + (execute?.Body is not null ? " (copied below)" : info?.Assembly is not null ? $", read from {Path.GetFileName(info.Assembly)} (decompile it to see the code)" : "")
            + (parameters.Count > 1 ? "; its properties are the parameters" : "")
            + (skipped.Count > 0 ? $"; not passed: {string.Join(", ", skipped)}" : "")
            + ".";
        body.Todo("custom-activity", message, activity.Name, type);
        if (execute?.Body is { } executeBody)
        {
            foreach (var line in CodeText.InnerLines(executeBody))
                body.Line(line.Length == 0 ? "//" : "// " + line);
        }
        foreach (var child in activity.Children)
            Activity(body, child);
        if (body.HasAwait)
        {
            m.Open($"private async Task {method}({string.Join(", ", parameters)})");
            m.Append(body);
        }
        else
        {
            m.Open($"private Task {method}({string.Join(", ", parameters)})");
            m.Append(body);
            m.Line("return Task.CompletedTask;");
        }
        m.Close();
        locals = outerLocals;
        extraMethods.Add(m);
    }

    // ---- State machine -------------------------------------------------------------------------

    /// <summary>The states that can be current (with no child state), in order.</summary>
    private List<Wf3Activity> LeafStates() =>
        [.. workflow.Root.Descendants().Where(a => a.Kind == Wf3ActivityKind.State && !a.Children.Any(c => c.Kind == Wf3ActivityKind.State))];

    /// <summary>The event-driven activities of a state and of the states holding it (WF3 nested states).</summary>
    private List<Wf3Activity> EventsOf(Wf3Activity state)
    {
        var list = new List<Wf3Activity>();
        bool Walk(Wf3Activity node)
        {
            if (node == state)
            {
                list.InsertRange(0, node.Children.Where(c => c.Kind == Wf3ActivityKind.EventDriven));
                return true;
            }
            foreach (var child in node.Children)
            {
                if (Walk(child))
                {
                    if (node.Kind == Wf3ActivityKind.State)
                        list.AddRange(node.Children.Where(c => c.Kind == Wf3ActivityKind.EventDriven));
                    return true;
                }
            }
            return false;
        }
        Walk(workflow.Root);
        return list;
    }

    private void StateMachine(CodeWriter w)
    {
        var states = LeafStates();
        var completed = workflow.Root.Property("CompletedStateName");
        var hasInitialization = states.Any(s => s.Children.Any(c => c.Kind == Wf3ActivityKind.StateInitialization));
        if (hasInitialization)
        {
            w.Comment("The state whose initialization ran last: it runs again only when the workflow enters a state.");
            w.Line($"{stateEnum}? entered = null;");
            locals.Add("entered");
            locals.Add("entering");
        }
        w.Open(completed is not null && states.Any(s => s.Name == completed) ? $"while ({stateProperty} != {stateEnum}.{completed})" : "while (true)");
        if (hasInitialization)
        {
            w.Line($"var entering = {stateProperty} != entered;");
            w.Line($"entered = {stateProperty};");
        }
        w.Open($"switch ({stateProperty})");
        foreach (var state in states.Where(s => s.Name != completed))
        {
            currentState = state.Name;
            w.Line($"case {stateEnum}.{state.Name}:");
            var section = new CodeWriter();
            var initialization = state.Children.FirstOrDefault(c => c.Kind == Wf3ActivityKind.StateInitialization);
            var finalization = state.Children.FirstOrDefault(c => c.Kind == Wf3ActivityKind.StateFinalization);
            var eventDriven = EventsOf(state);
            if (initialization is not null)
            {
                section.Open("if (entering)");
                section.Comment($"{initialization.Name} (StateInitialization)");
                Activity(section, initialization);
                section.Close();
            }
            var initializationMoves = initialization?.Descendants().Any(a => a.Kind == Wf3ActivityKind.SetState) == true;
            var waits = new CodeWriter();
            if (eventDriven.Count > 0)
            {
                Listen(waits, state.Name, eventDriven, string.Join(", ", eventDriven.Select(e => e.Name)) + " (EventDriven)");
            }
            else if (!initializationMoves)
            {
                waits.Comment($"{state.Name} waits for nothing: WF3 left the instance idle there.");
                waits.Line($"await Task.Delay(Timeout.Infinite, {Token});");
            }
            if (waits.LineCount > 0 && initializationMoves)
            {
                section.Open($"if ({stateProperty} == {stateEnum}.{state.Name})");
                section.Append(waits);
                section.Close();
            }
            else
            {
                section.Append(waits);
            }
            if (finalization is not null)
            {
                section.Open($"if ({stateProperty} != {stateEnum}.{state.Name})");
                section.Comment($"{finalization.Name} (StateFinalization)");
                Activity(section, finalization);
                section.Close();
            }
            section.Line("break;");
            w.Indented(section);
        }
        currentState = null;
        w.Close();
        w.Close();
    }

    private void SetState(CodeWriter w, Wf3Activity activity)
    {
        var target = activity.Property("TargetStateName");
        if (!stateMachine || target is null || !LeafStates().Any(s => s.Name == target))
        {
            w.Todo("unsupported-activity", $"{activity.Name} sets the state {target ?? "(none)"}, which is not a state of this state machine.", activity.Name, target);
            return;
        }
        w.Line($"{stateProperty} = {stateEnum}.{target};");
        if (target == currentState && workflow.Root.Descendants().Any(a => a.Kind == Wf3ActivityKind.StateInitialization))
            w.Line("entered = null; // The state is entered again: its initialization runs again.");
    }
}
