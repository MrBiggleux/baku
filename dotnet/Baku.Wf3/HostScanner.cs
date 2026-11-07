// Finds the WF3 host code of a solution (ADR 0020, WF-M4, decision W8), statically (W3): the
// project files as written (ProjectFile), their C# parsed by Roslyn (Sources) and their `.config`
// files (HostConfig). No compilation: types are matched by name (`WorkflowRuntime` or
// `System.Workflow.Runtime.WorkflowRuntime`, aliases followed), with a light "semantic" help
// that is cheap and enough for host code: the declared type of a local, parameter, field or
// property, or the type of its initializer (`var runtime = new WorkflowRuntime()`), of a cast,
// of `GetService<T>()`, and `CreateWorkflow(…)` / `GetWorkflow(…)` giving a `WorkflowInstance`.
// Runtime code is only looked for in files that name `System.Workflow` or `WorkflowServiceHost`
// (every project of the solution is scanned, WF3 or not); the local services (classes
// implementing an `[ExternalDataExchange]` interface) everywhere.
using System.Xml;
using System.Xml.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Baku.Wf3;

internal static class HostScanner
{
    /// <summary>Referenced projects followed at most (transitively) for the type index.</summary>
    private const int MaxReferencedProjects = 64;

    private const string Runtime = "WorkflowRuntime";
    private const string Instance = "WorkflowInstance";
    private const string Exchange = "ExternalDataExchangeService";
    private const string SqlPersistence = "SqlWorkflowPersistenceService";
    private const string SqlTracking = "SqlTrackingService";

    private static readonly HashSet<string> Schedulers = new(StringComparer.Ordinal)
    {
        "ManualWorkflowSchedulerService", "DefaultWorkflowSchedulerService",
    };

    private static readonly HashSet<string> Wcf = new(StringComparer.Ordinal)
    {
        "WorkflowServiceHost", "WorkflowRuntimeBehavior",
    };

    /// <summary>Services reported where they are created (`new`), not where they are added.</summary>
    private static readonly HashSet<string> CreatedServices = new(StringComparer.Ordinal)
    {
        Exchange, SqlPersistence, SqlTracking, "ManualWorkflowSchedulerService", "DefaultWorkflowSchedulerService",
    };

    private static readonly HashSet<string> InstanceControl = new(StringComparer.Ordinal)
    {
        "Suspend", "Resume", "Terminate", "Abort", "Unload", "TryUnload", "Load", "GetWorkflowDefinition",
        "EnqueueItem", "EnqueueItemOnIdle",
    };

    private static readonly HashSet<string> RuntimeEvents = new(StringComparer.Ordinal)
    {
        "WorkflowAborted", "WorkflowCompleted", "WorkflowCreated", "WorkflowIdled", "WorkflowLoaded",
        "WorkflowPersisted", "WorkflowResumed", "WorkflowStarted", "WorkflowSuspended", "WorkflowTerminated",
        "WorkflowUnloaded", "ServicesExceptionNotHandled", "Started", "Stopped",
    };

    public static Wf3HostsResult Scan(Wf3HostsRequest request)
    {
        var started = System.Diagnostics.Stopwatch.StartNew();
        var result = new Wf3HostsResult();
        var projects = new List<ProjectFile>();
        foreach (var path in request.Projects.Select(Path.GetFullPath).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            try
            {
                var project = ProjectFile.Read(path);
                if (project.IsVisualBasic)
                    result.Problems.Add(new Wf3Problem(path, "Visual Basic host code is not read yet."));
                projects.Add(project);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or XmlException)
            {
                result.Problems.Add(new Wf3Problem(path, e.Message));
            }
        }

        // One index of the solution's sources (the request and the projects it references): the
        // workflows of `typeof(X)` and the `[ExternalDataExchange]` interfaces of other projects.
        var sources = new Sources();
        var indexed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var project in projects)
            sources.Add(project.Compile.Where(indexed.Add), result.Problems);
        foreach (var project in Referenced(projects))
            sources.Add(project.Compile.Where(indexed.Add), []);
        var index = new Index(sources);

        var persistence = new Wf3Persistence();
        var sql = false;
        foreach (var project in projects)
        {
            var configs = new List<(string File, XDocument Document)>();
            foreach (var file in project.Configs.Distinct(StringComparer.OrdinalIgnoreCase))
            {
                try
                {
                    configs.Add((file, HostConfig.Load(file)));
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException or XmlException)
                {
                    result.Problems.Add(new Wf3Problem(file, e.Message));
                }
            }
            var named = HostConfig.ConnectionStrings(configs.Select(c => c.Document));
            var scan = new FileScan(project, index, named, result.Usages, persistence.ConnectionStrings);
            foreach (var file in project.IsVisualBasic ? [] : project.Compile)
            {
                if (index.Unit(file) is { } unit)
                    scan.Scan(file, unit);
            }
            foreach (var (file, document) in configs)
            {
                var lines = File.ReadAllLines(file);
                foreach (var entry in HostConfig.Sections(document))
                {
                    var code = entry.Line <= lines.Length ? HostConfig.MaskSecrets(lines[entry.Line - 1].Trim()) : "";
                    result.Usages.Add(new Wf3HostUsage(Wf3HostKind.Config, project.Path, file, entry.Line, entry.Column, code, Detail: entry.Detail));
                    if (entry.ServiceType is not (SqlPersistence or SqlTracking))
                        continue;
                    sql = true;
                    if (entry.ServiceType == SqlPersistence)
                        persistence.Persistence = true;
                    else
                        persistence.Tracking = true;
                    if (entry.ConnectionString is { } connection)
                        AddName(persistence.ConnectionStrings, NameOfLiteral(connection, named));
                }
            }
        }

        result.Usages.Sort((a, b) =>
        {
            var c = string.CompareOrdinal(a.Project, b.Project);
            if (c == 0)
                c = string.CompareOrdinal(a.File, b.File);
            if (c == 0)
                c = a.Line.CompareTo(b.Line);
            if (c == 0)
                c = a.Column.CompareTo(b.Column);
            return c != 0 ? c : a.Kind.CompareTo(b.Kind);
        });
        foreach (var usage in result.Usages)
        {
            if (usage.Kind == Wf3HostKind.SqlPersistence)
                persistence.Persistence = true;
            else if (usage.Kind == Wf3HostKind.SqlTracking)
                persistence.Tracking = true;
        }
        if (sql || persistence.Persistence || persistence.Tracking)
            result.Persistence = persistence;
        result.DurationMs = started.ElapsedMilliseconds;
        return result;
    }

    private static void AddName(List<string> names, string name)
    {
        if (!names.Contains(name, StringComparer.Ordinal))
            names.Add(name);
    }

    /// <summary>The name of a literal connection string: the `.config` entry with this value, or `literal:` and its catalog.</summary>
    private static string NameOfLiteral(string value, Dictionary<string, string> named)
    {
        foreach (var (name, text) in named)
        {
            if (string.Equals(text.Trim(), value.Trim(), StringComparison.OrdinalIgnoreCase))
                return name;
        }
        return HostConfig.LiteralName(value);
    }

    private static List<ProjectFile> Referenced(List<ProjectFile> projects)
    {
        var seen = new HashSet<string>(projects.Select(p => p.Path), StringComparer.OrdinalIgnoreCase);
        var queue = new Queue<string>(projects.SelectMany(p => p.ProjectReferences));
        var found = new List<ProjectFile>();
        while (queue.Count > 0 && found.Count < MaxReferencedProjects)
        {
            var path = queue.Dequeue();
            if (!seen.Add(path) || !File.Exists(path))
                continue;
            try
            {
                var referenced = ProjectFile.Read(path);
                found.Add(referenced);
                foreach (var next in referenced.ProjectReferences)
                    queue.Enqueue(next);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or XmlException)
            {
                // Only an index for type names: the project is reported where it is scanned.
            }
        }
        return found;
    }

    /// <summary>An `[ExternalDataExchange]` interface of the sources.</summary>
    private sealed record ExchangeInterface(string Name, string FullName, HashSet<string> Events);

    /// <summary>The parsed files and what the scan resolves across projects.</summary>
    private sealed class Index
    {
        private readonly Dictionary<string, CompilationUnitSyntax> units = new(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, ExchangeInterface> interfaces = new(StringComparer.Ordinal);
        private readonly Dictionary<string, List<ExchangeInterface>> interfacesByName = new(StringComparer.Ordinal);

        public Sources Sources { get; }

        public Index(Sources sources)
        {
            Sources = sources;
            foreach (var (file, unit) in sources.Units)
            {
                units.TryAdd(file, unit);
                foreach (var declaration in unit.DescendantNodes().OfType<InterfaceDeclarationSyntax>())
                {
                    if (!declaration.AttributeLists.SelectMany(l => l.Attributes)
                            .Any(a => Catalog.ShortName(a.Name.ToString()) is "ExternalDataExchange" or "ExternalDataExchangeAttribute"))
                        continue;
                    var events = new HashSet<string>(StringComparer.Ordinal);
                    foreach (var member in declaration.Members)
                    {
                        if (member is EventFieldDeclarationSyntax field)
                            events.UnionWith(field.Declaration.Variables.Select(v => v.Identifier.Text));
                        else if (member is EventDeclarationSyntax evt)
                            events.Add(evt.Identifier.Text);
                    }
                    var exchange = new ExchangeInterface(declaration.Identifier.Text, FullName(declaration), events);
                    if (interfaces.TryAdd(exchange.FullName, exchange))
                    {
                        if (!interfacesByName.TryGetValue(exchange.Name, out var list))
                            interfacesByName[exchange.Name] = list = [];
                        list.Add(exchange);
                    }
                }
            }
        }

        public CompilationUnitSyntax? Unit(string file) => units.GetValueOrDefault(file);

        /// <summary>The `[ExternalDataExchange]` interface a type name written in a class refers to.</summary>
        public ExchangeInterface? Interface(string written, SourceClass? context)
        {
            var name = Catalog.StripGlobal(written);
            var lt = name.IndexOf('<', StringComparison.Ordinal);
            if (lt >= 0)
                name = name[..lt];
            if (interfaces.TryGetValue(name, out var exact))
                return exact;
            if (context is not null)
            {
                for (var ns = context.Namespace; ns.Length > 0; ns = ns.Contains('.', StringComparison.Ordinal) ? ns[..ns.LastIndexOf('.')] : "")
                {
                    if (interfaces.TryGetValue($"{ns}.{name}", out var found))
                        return found;
                }
                foreach (var u in context.Usings)
                {
                    if (interfaces.TryGetValue($"{u}.{name}", out var found))
                        return found;
                }
            }
            if (name.Contains('.', StringComparison.Ordinal))
                return null;
            return interfacesByName.TryGetValue(name, out var candidates) && candidates.Count == 1 ? candidates[0] : null;
        }

        /// <summary>The `[ExternalDataExchange]` interfaces a class of the sources implements.</summary>
        public List<ExchangeInterface> Implemented(SourceClass cls) =>
            cls.Parts.SelectMany(p => p.Syntax.BaseList?.Types ?? default)
                .Select(t => Interface(t.Type.ToString(), cls))
                .OfType<ExchangeInterface>()
                .Distinct()
                .ToList();
    }

    /// <summary>The full name of a type declaration: its namespaces and enclosing types.</summary>
    private static string FullName(BaseTypeDeclarationSyntax declaration)
    {
        var names = new List<string> { declaration.Identifier.Text };
        for (var parent = declaration.Parent; parent is not null; parent = parent.Parent)
        {
            if (parent is BaseNamespaceDeclarationSyntax ns)
                names.Insert(0, ns.Name.ToString());
            else if (parent is BaseTypeDeclarationSyntax outer)
                names.Insert(0, outer.Identifier.Text);
        }
        return string.Join('.', names);
    }

    /// <summary>What a name means in a type: its declared type as written, or its initializer.</summary>
    private sealed record Symbol(string? Type, ExpressionSyntax? Initializer);

    /// <summary>The scan of the files of one project.</summary>
    private sealed class FileScan(
        ProjectFile project, Index index, Dictionary<string, string> named, List<Wf3HostUsage> usages, List<string> connectionNames)
    {
        private readonly Dictionary<SyntaxNode, Dictionary<string, Symbol>> scopes = [];
        private Dictionary<string, string> aliases = new(StringComparer.Ordinal);
        private string file = "";
        private SourceText text = null!;

        public void Scan(string path, CompilationUnitSyntax unit)
        {
            file = path;
            text = new SourceText(unit.SyntaxTree);
            aliases = unit.Usings.Where(u => u.Alias is not null && u.Name is not null)
                .GroupBy(u => u.Alias!.Name.Identifier.Text, StringComparer.Ordinal)
                .ToDictionary(g => g.Key, g => Catalog.ShortName(g.First().Name!.ToString()), StringComparer.Ordinal);
            var source = unit.SyntaxTree.ToString();
            if (source.Contains("System.Workflow", StringComparison.Ordinal) || source.Contains("WorkflowServiceHost", StringComparison.Ordinal))
                ScanRuntime(unit);
            ScanLocalServices(unit);
        }

        // ---- Runtime, instances, services ----------------------------------------------------

        private void ScanRuntime(CompilationUnitSyntax unit)
        {
            foreach (var node in unit.DescendantNodes())
            {
                switch (node)
                {
                    case BaseObjectCreationExpressionSyntax creation:
                        Creation(creation);
                        break;
                    case InvocationExpressionSyntax invocation:
                        Invocation(invocation);
                        break;
                    case AssignmentExpressionSyntax { RawKind: (int)SyntaxKind.AddAssignmentExpression } assignment:
                        Subscription(assignment);
                        break;
                    case UsingStatementSyntax statement:
                        if (statement.Declaration is { } declaration ? IsRuntime(declaration) : statement.Expression is { } e && TypeOf(e) == Runtime)
                            Add(Wf3HostKind.StopRuntime, statement.UsingKeyword, detail: "using");
                        break;
                    case LocalDeclarationStatementSyntax { UsingKeyword.RawKind: (int)SyntaxKind.UsingKeyword } local:
                        if (IsRuntime(local.Declaration))
                            Add(Wf3HostKind.StopRuntime, local.UsingKeyword, detail: "using");
                        break;
                }
            }
        }

        private bool IsRuntime(VariableDeclarationSyntax declaration) =>
            Short(declaration.Type.ToString()) == Runtime
            || declaration.Variables.Any(v => v.Initializer?.Value is { } value && TypeOf(value) == Runtime);

        private void Creation(BaseObjectCreationExpressionSyntax creation)
        {
            var type = TypeOf(creation);
            if (type is null)
                return;
            var arguments = creation.ArgumentList?.Arguments ?? default;
            var token = creation.NewKeyword;
            switch (type)
            {
                case Runtime:
                    // `new WorkflowRuntime("section")`: the configuration section it reads.
                    Add(Wf3HostKind.Runtime, token, detail: arguments.FirstOrDefault()?.Expression is LiteralExpressionSyntax literal
                        && literal.IsKind(SyntaxKind.StringLiteralExpression) ? literal.Token.ValueText : null);
                    break;
                case Exchange:
                    Add(Wf3HostKind.ExternalDataExchange, token, detail: Exchange);
                    break;
                case SqlPersistence or SqlTracking:
                    var connection = arguments.FirstOrDefault()?.Expression is { } first ? Connection(first, 0) : null;
                    if (connection?.Name is { } name && !connectionNames.Contains(name, StringComparer.Ordinal))
                        connectionNames.Add(name);
                    Add(type == SqlPersistence ? Wf3HostKind.SqlPersistence : Wf3HostKind.SqlTracking, token, detail: connection?.Detail);
                    break;
                case "WorkflowChanges":
                    Add(Wf3HostKind.DynamicUpdate, token, detail: type);
                    break;
                default:
                    if (Schedulers.Contains(type))
                        Add(Wf3HostKind.Scheduler, token, detail: type);
                    else if (Wcf.Contains(type))
                        Add(Wf3HostKind.WcfWorkflow, token, detail: type);
                    break;
            }
        }

        private void Invocation(InvocationExpressionSyntax invocation)
        {
            if (Member(invocation) is not var (receiver, name))
            {
                // `Find<WorkflowRuntimeBehavior>()` on a service description.
                if (invocation.Expression is GenericNameSyntax generic && generic.TypeArgumentList.Arguments.Any(a => Wcf.Contains(Short(a.ToString()))))
                    Add(Wf3HostKind.WcfWorkflow, generic.Identifier, detail: Short(generic.TypeArgumentList.Arguments[0].ToString()));
                return;
            }
            var arguments = invocation.ArgumentList.Arguments;
            var type = TypeOf(receiver);
            var token = name.Identifier;
            var method = token.Text;
            var runtimeOrUnknown = type is null or Runtime;
            switch (method)
            {
                case "StartRuntime" when runtimeOrUnknown:
                    Add(Wf3HostKind.StartRuntime, token);
                    break;
                case "StopRuntime" when runtimeOrUnknown:
                    Add(Wf3HostKind.StopRuntime, token);
                    break;
                case "Dispose" when type == Runtime:
                    Add(Wf3HostKind.StopRuntime, token, detail: "Dispose");
                    break;
                case "CreateWorkflow" when runtimeOrUnknown && arguments.Count > 0:
                    var first = arguments[0].Expression;
                    if (first is TypeOfExpressionSyntax typeOf)
                        Add(Wf3HostKind.CreateWorkflow, token, workflow: Workflow(typeOf.Type, invocation));
                    else if (TypeOf(first) is "XmlReader" or "XmlTextReader")
                        Add(Wf3HostKind.CreateWorkflow, token, detail: "xoml");
                    else
                        Add(Wf3HostKind.CreateWorkflow, token);
                    break;
                case "Start" when arguments.Count == 0 && type == Instance:
                    Add(Wf3HostKind.StartInstance, token);
                    break;
                case "ApplyWorkflowChanges" when type is null or Instance:
                    Add(Wf3HostKind.DynamicUpdate, token, detail: method);
                    break;
                case "AddService" when arguments.Count == 1:
                    AddService(type, arguments[0].Expression, token);
                    break;
                default:
                    if (type == Instance && InstanceControl.Contains(method))
                        Add(Wf3HostKind.InstanceControl, token, detail: method);
                    break;
            }
        }

        private void AddService(string? receiverType, ExpressionSyntax service, SyntaxToken token)
        {
            var type = TypeOf(service);
            if (receiverType == Exchange)
            {
                Add(Wf3HostKind.ExternalDataExchange, token, detail: LocalServiceType(service, type));
                return;
            }
            if (receiverType is not (null or Runtime))
                return;
            if (type is not null && CreatedServices.Contains(type))
            {
                // Reported at its `new` when it is created in sight; otherwise here.
                if (Created(service))
                    return;
                var kind = type switch
                {
                    Exchange => Wf3HostKind.ExternalDataExchange,
                    SqlPersistence => Wf3HostKind.SqlPersistence,
                    SqlTracking => Wf3HostKind.SqlTracking,
                    _ => Wf3HostKind.Scheduler,
                };
                Add(kind, token, detail: kind is Wf3HostKind.SqlPersistence or Wf3HostKind.SqlTracking ? null : type);
                return;
            }
            Add(Wf3HostKind.AddService, token, detail: type ?? Catalog.StripGlobal(service.ToString()));
        }

        /// <summary>Whether a service is a `new` expression, or a name initialized by one.</summary>
        private bool Created(ExpressionSyntax service) => Unwrap(service) switch
        {
            BaseObjectCreationExpressionSyntax => true,
            var e when NameOf(e) is { } n && Lookup(e, n)?.Initializer is { } init => Unwrap(init) is BaseObjectCreationExpressionSyntax,
            _ => false,
        };

        /// <summary>A local service added to the exchange: its `[ExternalDataExchange]` interfaces when known, else its type.</summary>
        private string LocalServiceType(ExpressionSyntax service, string? type)
        {
            var written = Unwrap(service) switch
            {
                BaseObjectCreationExpressionSyntax { } creation => creation is ObjectCreationExpressionSyntax o ? o.Type.ToString() : null,
                var e when NameOf(e) is { } n => Lookup(e, n) is { } symbol
                    ? symbol.Type is { } t && t != "var" ? t : symbol.Initializer is ObjectCreationExpressionSyntax init ? init.Type.ToString() : null
                    : null,
                _ => null,
            };
            if (written is not null && index.Sources.Find(written, Context(service)) is { } cls)
            {
                var implemented = index.Implemented(cls);
                if (implemented.Count > 0)
                    return string.Join(", ", implemented.Select(i => i.Name));
                return cls.Name;
            }
            return type ?? Catalog.StripGlobal(service.ToString());
        }

        private void Subscription(AssignmentExpressionSyntax assignment)
        {
            if (assignment.Left is not MemberAccessExpressionSyntax access)
                return;
            var name = access.Name.Identifier.Text;
            if (!RuntimeEvents.Contains(name))
                return;
            var type = TypeOf(access.Expression);
            if (type == Runtime || (type is null && name.StartsWith("Workflow", StringComparison.Ordinal)))
                Add(Wf3HostKind.RuntimeEvent, access.GetFirstToken(), detail: name);
        }

        /// <summary>The workflow of `typeof(X)`: its full name when declared in the sources, else as written.</summary>
        private string Workflow(TypeSyntax type, SyntaxNode at)
        {
            var written = Catalog.StripGlobal(type.ToString());
            return index.Sources.Find(written, Context(at))?.FullName ?? written;
        }

        /// <summary>The class of the sources around a node.</summary>
        private SourceClass? Context(SyntaxNode node) =>
            node.Ancestors().OfType<TypeDeclarationSyntax>().FirstOrDefault() is { } declaration
                ? index.Sources.Find(FullName(declaration))
                : null;

        /// <summary>A connection string argument: a literal (masked), a `ConnectionStrings["X"]` name, or the expression.</summary>
        private (string Detail, string? Name)? Connection(ExpressionSyntax expression, int depth)
        {
            if (depth > 4)
                return null;
            switch (Unwrap(expression))
            {
                case LiteralExpressionSyntax literal when literal.IsKind(SyntaxKind.StringLiteralExpression):
                    var value = literal.Token.ValueText;
                    return (HostConfig.MaskSecrets(value), NameOfLiteral(value, named));
                case ElementAccessExpressionSyntax element
                    when Catalog.ShortName(element.Expression.ToString()) == "ConnectionStrings"
                         && element.ArgumentList.Arguments.FirstOrDefault()?.Expression is LiteralExpressionSyntax key
                         && key.IsKind(SyntaxKind.StringLiteralExpression):
                    return (key.Token.ValueText, key.Token.ValueText);
                case MemberAccessExpressionSyntax { Name.Identifier.Text: "ConnectionString" } member:
                    return Connection(member.Expression, depth + 1);
                case var e when NameOf(e) is { } n && Lookup(e, n)?.Initializer is { } init:
                    return Connection(init, depth + 1) ?? (HostConfig.MaskSecrets(expression.ToString()), null);
                default:
                    return (HostConfig.MaskSecrets(expression.ToString()), null);
            }
        }

        // ---- Local services ------------------------------------------------------------------

        private void ScanLocalServices(CompilationUnitSyntax unit)
        {
            foreach (var declaration in unit.DescendantNodes().OfType<ClassDeclarationSyntax>())
            {
                if (index.Sources.Find(FullName(declaration)) is not { } cls)
                    continue;
                var implemented = index.Implemented(cls);
                if (implemented.Count == 0)
                    continue;
                // Event name (or the backing field of an explicit `add`) → `Interface.Event`.
                var events = new Dictionary<string, string>(StringComparer.Ordinal);
                foreach (var exchange in implemented)
                {
                    foreach (var name in exchange.Events)
                        events.TryAdd(name, $"{exchange.Name}.{name}");
                }
                foreach (var evt in cls.Parts.SelectMany(p => p.Syntax.Members.OfType<EventDeclarationSyntax>()))
                {
                    if (!events.TryGetValue(evt.Identifier.Text, out var detail))
                        continue;
                    var add = evt.AccessorList?.Accessors.FirstOrDefault(a => a.IsKind(SyntaxKind.AddAccessorDeclaration));
                    var backing = add?.DescendantNodes().OfType<AssignmentExpressionSyntax>()
                        .FirstOrDefault(a => a.IsKind(SyntaxKind.AddAssignmentExpression))?.Left;
                    if (backing is not null && NameOf(backing) is { } field)
                        events.TryAdd(field, detail);
                }
                RaisedEvents(declaration, cls, events);
            }
        }

        private void RaisedEvents(ClassDeclarationSyntax declaration, SourceClass cls, Dictionary<string, string> events)
        {
            foreach (var invocation in declaration.DescendantNodes().OfType<InvocationExpressionSyntax>())
            {
                if (invocation.Ancestors().OfType<ClassDeclarationSyntax>().First() != declaration)
                    continue;
                // `E(…)`, `E.Invoke(…)`, `E?.Invoke(…)`, and a local copy of `E`.
                var target = Raised(invocation);
                if (target is not null && EventOf(target, events) is { } detail)
                {
                    Add(Wf3HostKind.LocalServiceEvent, target.GetFirstToken(), detail: detail);
                    continue;
                }
                // `Raise(E, …)` where the method invokes its parameter.
                if (invocation.Expression is not (IdentifierNameSyntax or MemberAccessExpressionSyntax { Expression: ThisExpressionSyntax }))
                    continue;
                var method = NameOf(invocation.Expression);
                var arguments = invocation.ArgumentList.Arguments;
                for (var i = 0; i < arguments.Count; i++)
                {
                    if (DirectEvent(arguments[i].Expression, events) is { } raised && InvokesParameter(cls, method!, i))
                        Add(Wf3HostKind.LocalServiceEvent, arguments[i].Expression.GetFirstToken(), detail: raised);
                }
            }
        }

        /// <summary>The delegate an invocation calls: `x(…)`, `x.Invoke(…)` or `x?.Invoke(…)`.</summary>
        private static ExpressionSyntax? Raised(InvocationExpressionSyntax invocation) => invocation.Expression switch
        {
            IdentifierNameSyntax or MemberAccessExpressionSyntax { Expression: ThisExpressionSyntax } => invocation.Expression,
            MemberAccessExpressionSyntax { Name.Identifier.Text: "Invoke" } access => access.Expression,
            MemberBindingExpressionSyntax { Name.Identifier.Text: "Invoke" } when invocation.Parent is ConditionalAccessExpressionSyntax conditional
                => conditional.Expression,
            _ => null,
        };

        /// <summary>`E` or `this.E` of an interface event.</summary>
        private static string? DirectEvent(ExpressionSyntax expression, Dictionary<string, string> events) =>
            Unwrap(expression) is IdentifierNameSyntax or MemberAccessExpressionSyntax { Expression: ThisExpressionSyntax }
            && NameOf(Unwrap(expression)) is { } name && events.TryGetValue(name, out var detail)
                ? detail
                : null;

        /// <summary>An event, or a local of the enclosing member initialized (or assigned) with one.</summary>
        private static string? EventOf(ExpressionSyntax expression, Dictionary<string, string> events)
        {
            if (DirectEvent(expression, events) is { } direct)
                return direct;
            if (Unwrap(expression) is not IdentifierNameSyntax identifier)
                return null;
            var member = expression.Ancestors().FirstOrDefault(a => a is BaseMethodDeclarationSyntax or AccessorDeclarationSyntax or LocalFunctionStatementSyntax);
            if (member is null)
                return null;
            var name = identifier.Identifier.Text;
            foreach (var variable in member.DescendantNodes().OfType<VariableDeclaratorSyntax>().Where(v => v.Identifier.Text == name))
            {
                if (variable.Initializer?.Value is { } init && DirectEvent(init, events) is { } local)
                    return local;
            }
            foreach (var assignment in member.DescendantNodes().OfType<AssignmentExpressionSyntax>()
                         .Where(a => a.IsKind(SyntaxKind.SimpleAssignmentExpression) && a.Left is IdentifierNameSyntax l && l.Identifier.Text == name))
            {
                if (DirectEvent(assignment.Right, events) is { } assigned)
                    return assigned;
            }
            return null;
        }

        /// <summary>Whether a method of the class invokes its parameter at an index (`p(…)`, `p.Invoke`, `p?.Invoke`).</summary>
        private static bool InvokesParameter(SourceClass cls, string method, int position)
        {
            foreach (var declaration in cls.Parts.SelectMany(p => p.Syntax.Members.OfType<MethodDeclarationSyntax>())
                         .Where(m => m.Identifier.Text == method && m.ParameterList.Parameters.Count > position))
            {
                var parameter = declaration.ParameterList.Parameters[position].Identifier.Text;
                var body = (SyntaxNode?)declaration.Body ?? declaration.ExpressionBody;
                if (body is null)
                    continue;
                if (body.DescendantNodes().OfType<InvocationExpressionSyntax>()
                    .Any(i => Raised(i) is IdentifierNameSyntax target && target.Identifier.Text == parameter))
                    return true;
            }
            return false;
        }

        // ---- Types by name -------------------------------------------------------------------

        /// <summary>The short type name of an expression when it can be told cheaply; null otherwise.</summary>
        private string? TypeOf(ExpressionSyntax expression, int depth = 0)
        {
            if (depth > 8)
                return null;
            switch (Unwrap(expression))
            {
                case ObjectCreationExpressionSyntax creation:
                    return Short(creation.Type.ToString());
                case ImplicitObjectCreationExpressionSyntax implicitCreation:
                    return implicitCreation.Parent switch
                    {
                        EqualsValueClauseSyntax { Parent: VariableDeclaratorSyntax { Parent: VariableDeclarationSyntax declaration } } => Short(declaration.Type.ToString()),
                        EqualsValueClauseSyntax { Parent: PropertyDeclarationSyntax property } => Short(property.Type.ToString()),
                        _ => null,
                    };
                case CastExpressionSyntax cast:
                    return Short(cast.Type.ToString());
                case BinaryExpressionSyntax binary when binary.IsKind(SyntaxKind.AsExpression):
                    return Short(binary.Right.ToString());
                case InvocationExpressionSyntax invocation:
                    if (Member(invocation) is not var (receiver, name))
                        return null;
                    return name.Identifier.Text switch
                    {
                        "CreateWorkflow" or "GetWorkflow" => Instance,
                        "GetService" when name is GenericNameSyntax generic => Short(generic.TypeArgumentList.Arguments[0].ToString()),
                        "Create" when Catalog.ShortName(receiver.ToString()) == "XmlReader" => "XmlReader",
                        _ => null,
                    };
                case MemberAccessExpressionSyntax { Name.Identifier.Text: Instance }:
                    return Instance; // `e.WorkflowInstance` of the runtime's event arguments.
                case var e when NameOf(e) is { } n && Lookup(e, n) is { } symbol:
                    if (symbol.Type is { } written && written != "var")
                        return Short(written);
                    return symbol.Initializer is { } init ? TypeOf(init, depth + 1) : null;
                default:
                    return null;
            }
        }

        /// <summary>The short name of a type as written, aliases followed.</summary>
        private string Short(string written)
        {
            var name = Catalog.ShortName(written);
            return aliases.GetValueOrDefault(name, name);
        }

        /// <summary>A name in the type around a node (all its partial parts), or in the file for top-level code.</summary>
        private Symbol? Lookup(SyntaxNode at, string name)
        {
            var declaration = (SyntaxNode?)at.Ancestors().OfType<TypeDeclarationSyntax>().FirstOrDefault() ?? at.SyntaxTree.GetRoot();
            if (!scopes.TryGetValue(declaration, out var scope))
                scopes[declaration] = scope = Scope(declaration);
            return scope.GetValueOrDefault(name);
        }

        private Dictionary<string, Symbol> Scope(SyntaxNode declaration)
        {
            var scope = new Dictionary<string, Symbol>(StringComparer.Ordinal);
            var parts = new List<SyntaxNode> { declaration };
            if (declaration is TypeDeclarationSyntax type && index.Sources.Find(FullName(type)) is { } cls)
                parts = cls.Parts.Select(p => (SyntaxNode)p.Syntax).Prepend(declaration).Distinct().ToList();
            foreach (var part in parts)
            {
                foreach (var node in part.DescendantNodes())
                {
                    switch (node)
                    {
                        case VariableDeclaratorSyntax { Parent: VariableDeclarationSyntax variables } variable:
                            scope.TryAdd(variable.Identifier.Text, new Symbol(variables.Type.ToString(), variable.Initializer?.Value));
                            break;
                        case ParameterSyntax { Type: { } parameterType } parameter:
                            scope.TryAdd(parameter.Identifier.Text, new Symbol(parameterType.ToString(), null));
                            break;
                        case PropertyDeclarationSyntax property:
                            scope.TryAdd(property.Identifier.Text, new Symbol(property.Type.ToString(), property.Initializer?.Value));
                            break;
                        case ForEachStatementSyntax loop:
                            scope.TryAdd(loop.Identifier.Text, new Symbol(loop.Type.ToString(), null));
                            break;
                    }
                }
            }
            return scope;
        }

        /// <summary>The name of `x` or `this.x`.</summary>
        private static string? NameOf(ExpressionSyntax expression) => expression switch
        {
            IdentifierNameSyntax identifier => identifier.Identifier.Text,
            MemberAccessExpressionSyntax { Expression: ThisExpressionSyntax or BaseExpressionSyntax } access => access.Name.Identifier.Text,
            _ => null,
        };

        private static ExpressionSyntax Unwrap(ExpressionSyntax expression)
        {
            while (expression is ParenthesizedExpressionSyntax parenthesized)
                expression = parenthesized.Expression;
            return expression;
        }

        /// <summary>The receiver and the name of `x.M(…)` or `x?.M(…)`.</summary>
        private static (ExpressionSyntax Receiver, SimpleNameSyntax Name)? Member(InvocationExpressionSyntax? invocation) => invocation?.Expression switch
        {
            MemberAccessExpressionSyntax access => (access.Expression, access.Name),
            MemberBindingExpressionSyntax binding when invocation.Parent is ConditionalAccessExpressionSyntax conditional
                => (conditional.Expression, binding.Name),
            _ => null,
        };

        private void Add(Wf3HostKind kind, SyntaxToken token, string? workflow = null, string? detail = null)
        {
            var (line, column) = SourceText.Position(token);
            usages.Add(new Wf3HostUsage(kind, project.Path, file, line, column, text.Line(line), workflow, detail));
        }
    }

    /// <summary>Lines of a parsed file, for positions and the `code` of a usage.</summary>
    private sealed class SourceText(SyntaxTree tree)
    {
        private readonly Microsoft.CodeAnalysis.Text.SourceText text = tree.GetText();

        public static (int Line, int Column) Position(SyntaxToken token)
        {
            var position = token.GetLocation().GetLineSpan().StartLinePosition;
            return (position.Line + 1, position.Character + 1);
        }

        public string Line(int line) => HostConfig.MaskSecrets(text.Lines[line - 1].ToString().Trim());
    }
}
