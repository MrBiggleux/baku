// `Baku.Wf3 convert` with the CoreWF target (WF-M3): the corpus workflows as CoreWF activities
// built in C#. The shapes of the generated code and its TODOs, the whole generated project
// compiled by Roslyn against the runtime and CoreWF's assemblies, then run: a small driver is
// compiled with it into an assembly loaded in a collectible load context, and drives the hosts
// (small and large order, the state machine, a persistence round trip through FileInstanceStore).
// The corpus' delays (5 s, 15 min, 1 and 2 days) are shortened by a timer extension of the driver.
using System.Reflection;
using System.Runtime.Loader;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Xunit.Abstractions;

namespace Baku.Wf3.Tests;

public sealed class CoreWfConversionTests(ITestOutputHelper output)
{
    private const string Directory = ConversionTests.Directory;
    private const string RootNamespace = ConversionTests.RootNamespace;

    private static string ProjectPath(string name) => Path.Combine(CorpusTests.Corpus, name, $"{name}.csproj");

    private static Wf3Conversion Convert(string project)
    {
        var request = ConversionTests.Request(ProjectPath(project));
        request.Target = Wf3Target.Corewf;
        var conversion = Converter.Convert(request, out var problems);
        Assert.Empty(problems);
        return conversion;
    }

    private static readonly Lazy<Wf3Conversion> Workflows = new(() => Convert("Contoso.Orders.Workflows"));
    private static readonly Lazy<Wf3Conversion> Shipping = new(() => Convert("Contoso.Orders.Shipping"));

    private static string Text(Wf3Conversion conversion, string fileName) =>
        Assert.Single(conversion.Files, f => f.Path == Path.Combine(Directory, fileName)).Text;

    /// <summary>The lines of a text, trimmed, without blank lines and comments.</summary>
    private static List<string> Code(string text) =>
        [.. text.Split('\n').Select(l => l.Trim()).Where(l => l.Length > 0 && !l.StartsWith("//", StringComparison.Ordinal))];

    [Fact]
    public void Files_project_and_headers()
    {
        var conversion = Workflows.Value;
        Assert.Equal(Wf3Target.Corewf, conversion.Target);
        Assert.Contains("<TargetFramework>net8.0</TargetFramework>", conversion.Project.Text, StringComparison.Ordinal);
        Assert.Contains("<PackageReference Include=\"UiPath.Workflow\" Version=\"6.0.3\" />", conversion.Project.Text, StringComparison.Ordinal);
        Assert.Equal(
            [
                ("OrderWorkflow.cs", Wf3FileKind.Workflow), ("OrderWorkflowData.cs", Wf3FileKind.Workflow), ("OrderWorkflow.Rules.cs", Wf3FileKind.Rules),
                ("OrderWorkflow.Events.cs", Wf3FileKind.Events), ("OrderWorkflowHost.cs", Wf3FileKind.Workflow), ("AuditActivity.cs", Wf3FileKind.Activity),
                ("ApprovalWorkflow.cs", Wf3FileKind.Workflow), ("ApprovalWorkflowData.cs", Wf3FileKind.Workflow), ("ApprovalWorkflow.Events.cs", Wf3FileKind.Events),
                ("ApprovalWorkflowHost.cs", Wf3FileKind.Workflow),
                ("IOrderService.cs", Wf3FileKind.Support), ("OrderEventArgs.cs", Wf3FileKind.Support),
                ("WorkflowActivities.cs", Wf3FileKind.Support), ("WorkflowHost.cs", Wf3FileKind.Support), ("FileInstanceStore.cs", Wf3FileKind.Support),
            ],
            conversion.Files.Select(f => (Path.GetFileName(f.Path), f.Kind)));
        var corpus = Path.Combine(CorpusTests.Corpus, "Contoso.Orders.Workflows");
        Assert.Equal(Path.Combine(corpus, "OrderWorkflow.designer.cs"), conversion.Files[0].Source);
        Assert.Equal(Path.Combine(corpus, "OrderWorkflow.cs"), conversion.Files[1].Source);
        Assert.Equal(Path.Combine(CorpusTests.Corpus, "Contoso.Orders.Activities", "AuditActivity.cs"), conversion.Files[5].Source);
        Assert.Null(conversion.Files[4].Source);
        Assert.Null(conversion.Files[^1].Workflow);
        foreach (var file in conversion.Files)
        {
            Assert.StartsWith("// Converted ", file.Text, StringComparison.Ordinal);
            Assert.Contains("(Windows Workflow Foundation 3 → CoreWF)", file.Text.Split('\n')[0], StringComparison.Ordinal);
            Assert.Contains($"\nnamespace {RootNamespace};\n", file.Text, StringComparison.Ordinal);
            Assert.DoesNotContain("System.Workflow", file.Text, StringComparison.Ordinal);
        }
        Assert.Equal(
            ["OrderWorkflow.cs", "OrderWorkflowData.cs", "OrderWorkflow.Rules.cs", "OrderWorkflow.Events.cs", "OrderWorkflowHost.cs", "AuditActivity.cs"],
            conversion.Workflows[0].Files.Select(Path.GetFileName));
        Assert.Equal($"{RootNamespace}.OrderWorkflow", conversion.Workflows[0].GeneratedName);
    }

    [Fact]
    public void Order_workflow_activities()
    {
        var text = Text(Workflows.Value, "OrderWorkflow.cs");
        Assert.Contains("public sealed class OrderWorkflow : Activity\n", text, StringComparison.Ordinal);
        Assert.Contains("    public InOutArgument<OrderWorkflowData> Data { get; set; } = new();\n", text, StringComparison.Ordinal);
        Assert.Contains("    public OrderWorkflow() => Implementation = Build;\n", text, StringComparison.Ordinal);
        Assert.Contains("using Parallel = System.Activities.Statements.Parallel;\n", text, StringComparison.Ordinal);
        var build = Code(text[text.IndexOf("private Activity Build()", StringComparison.Ordinal)..text.IndexOf("/// <summary>Runs code", StringComparison.Ordinal)]);
        Assert.Equal(
            [
                "return new Sequence",
                "DisplayName = \"OrderWorkflow\",",
                "Code(\"validateOrder\", data => data.ValidateOrder()),",
                "Code(\"applyDiscounts\", data => data.DiscountPolicy()),",
                "new If",
                "DisplayName = \"checkSize\",",
                "Condition = When(data => data.IsLargeOrder()),",
                "Then = new Sequence",
                "DisplayName = \"largeOrderBranch\",",
                "Call<IOrderService>(\"requestApproval\", (orderService, data) => orderService.RequestApproval(data.OrderId, data.Total)),",
                "new Pick",
                "DisplayName = \"waitForDecision\",",
                "new PickBranch",
                "DisplayName = \"approvedBranch\",",
                "Trigger = Event<OrderEventArgs>(\"handleApproved\", OrderWorkflowEvents.OrderApproved, (data, e) => data.OnApproved(e)),",
                "new PickBranch",
                "DisplayName = \"rejectedBranch\",",
                "Trigger = Event<OrderEventArgs>(\"handleRejected\", OrderWorkflowEvents.OrderRejected, (data, e) => data.OnRejected(e)),",
                "new PickBranch",
                "DisplayName = \"timeoutBranch\",",
                "Trigger = new Delay",
                "DisplayName = \"approvalTimeout\",",
                "Duration = TimeSpan.FromDays(2),",
                "Action = Code(\"markTimedOut\", data => data.MarkTimedOut()),",
                "Else = Code(\"autoApprove\", data => data.AutoApprove()),",
                "new While",
                "DisplayName = \"prepareItems\",",
                "Condition = When(data => data.HasPendingItems()),",
                "Body = Code(\"pickNextItem\", data => data.PickNextItem()),",
                "new Delay",
                "DisplayName = \"settle\",",
                "Duration = TimeSpan.FromSeconds(5),",
                "new Parallel",
                "DisplayName = \"finishOrder\",",
                "new Sequence",
                "DisplayName = \"invoiceSequence\",",
                "Code(\"createInvoice\", data => data.CreateInvoice()),",
                "new Sequence",
                "DisplayName = \"notifySequence\",",
                "Call<IOrderService>(\"notifyCustomer\", (orderService, data) => orderService.NotifyCustomer(data.OrderId, data.Status)),",
                "new AuditActivity",
                "DisplayName = \"auditCompleted\",",
                "Message = \"Order completed\",",
                "OrderId = Value<string>(data => data.OrderId),",
            ],
            build.Where(l => l is not ("{" or "}" or "}," or "};") && !l.EndsWith(" =", StringComparison.Ordinal) && !l.StartsWith("private Activity", StringComparison.Ordinal)));
        // Only the helpers the tree uses.
        foreach (var helper in new[] { "Code(string name", "Call<TService>(string name", "Event<TArgs>(string name", "When(Func<", "Value<T>(Func<", "CurrentData()" })
            Assert.Contains(helper, text, StringComparison.Ordinal);
        Assert.DoesNotContain("Code<TValue>", text, StringComparison.Ordinal);
    }

    [Fact]
    public void Order_workflow_data_rules_events_and_host()
    {
        var data = Text(Workflows.Value, "OrderWorkflowData.cs");
        Assert.Contains("[Serializable]\npublic sealed partial class OrderWorkflowData\n", data, StringComparison.Ordinal);
        Assert.Contains("    private string status = \"Received\";", data, StringComparison.Ordinal);
        // The handlers are called by the activities: internal, no sender.
        Assert.Contains("    internal void ValidateOrder()\n    {\n", data, StringComparison.Ordinal);
        Assert.Contains("    internal bool HasPendingItems()\n    {\n        return status == \"Approved\" && pendingItems > 0;\n    }", data, StringComparison.Ordinal);
        Assert.Contains("    internal void OnApproved(OrderEventArgs e)\n", data, StringComparison.Ordinal);
        Assert.Contains("    public string OrderId\n", data, StringComparison.Ordinal);
        Assert.DoesNotContain("RunAsync", data, StringComparison.Ordinal);
        Assert.DoesNotContain("orderService", data, StringComparison.Ordinal);

        var rules = Text(Workflows.Value, "OrderWorkflow.Rules.cs");
        Assert.Contains("partial class OrderWorkflowData\n", rules, StringComparison.Ordinal);
        Assert.Contains("    internal bool IsLargeOrder() => this.Total > 1000;\n", rules, StringComparison.Ordinal);
        Assert.Contains("    internal void DiscountPolicy()\n", rules, StringComparison.Ordinal);

        var events = Text(Workflows.Value, "OrderWorkflow.Events.cs");
        Assert.Contains("public static class OrderWorkflowEvents\n", events, StringComparison.Ordinal);
        Assert.Contains("    public const string OrderApproved = \"IOrderService.OrderApproved\";\n", events, StringComparison.Ordinal);

        var host = Text(Workflows.Value, "OrderWorkflowHost.cs");
        Assert.Contains("public sealed class OrderWorkflowHost : WorkflowHost<OrderWorkflowData>\n", host, StringComparison.Ordinal);
        Assert.Contains("    public OrderWorkflowHost(IOrderService orderService, InstanceStore? store = null)\n        : base(store)\n    {\n        AddExtension(orderService);\n    }", host, StringComparison.Ordinal);
        Assert.Contains("    protected override Activity CreateWorkflow() => new OrderWorkflow();", host, StringComparison.Ordinal);
        Assert.Contains("    public Task RaiseOrderApprovedAsync(Guid instanceId, OrderEventArgs args) => ResumeAsync(instanceId, OrderWorkflowEvents.OrderApproved, args);", host, StringComparison.Ordinal);

        var audit = Text(Workflows.Value, "AuditActivity.cs");
        Assert.Contains("public sealed class AuditActivity : CodeActivity\n", audit, StringComparison.Ordinal);
        Assert.Contains("    public InArgument<string> Message { get; set; } = new();", audit, StringComparison.Ordinal);
        Assert.Contains("        // Trace.WriteLine(string.Format(", audit, StringComparison.Ordinal);

        // CoreWF serialises the event arguments when an instance holding them is saved.
        Assert.Contains("[Serializable]\npublic class OrderEventArgs : EventArgs\n", Text(Workflows.Value, "OrderEventArgs.cs"), StringComparison.Ordinal);
    }

    [Fact]
    public void Approval_state_machine()
    {
        var text = Text(Workflows.Value, "ApprovalWorkflow.cs");
        foreach (var expected in new[]
        {
            "        var waitingForReview = new State { DisplayName = \"WaitingForReview\" };\n",
            "        var completed = new State { DisplayName = \"Completed\", IsFinal = true };\n",
            "        var staying = new Variable<bool>(\"staying\");\n",
            // The initialization runs when the state is entered from another one.
            "        waitingForReview.Entry = new If\n        {\n            Condition = staying,\n            Then = new Assign<bool> { To = staying, Value = false },\n"
                + "            Else = Call<IOrderService>(\"requestReview\", (orderService, data) => orderService.RequestApproval(data.OrderId, data.Total)),\n        };\n",
            "            Trigger = Event<OrderEventArgs>(\"handleApproved\", ApprovalWorkflowEvents.OrderApproved, (data, e) => data.OnApproved(e)),\n            To = approved,\n",
            "            Trigger = Event<OrderEventArgs>(\"handleCancelled\", ApprovalWorkflowEvents.OrderCancelled, (data, e) => data.OnCancelled()),\n            To = completed,\n",
            // The reminder leaves the state as it is.
            "                    Code(\"countReminder\", data => data.CountReminder()),\n                    new Assign<bool> { To = staying, Value = true },\n",
            "            To = waitingForReview,\n",
            // A SetState ending an initialization: a transition with no trigger.
            "        approved.Entry = Code(\"notifyApproved\", data => data.PrepareNotification());\n        approved.Transitions.Add(new Transition { DisplayName = \"goToCompletedFromApproved\", To = completed });\n",
            "        return new StateMachine\n        {\n            DisplayName = \"ApprovalWorkflow\",\n            InitialState = waitingForReview,\n"
                + "            States = { waitingForReview, approved, rejected, completed },\n            Variables = { staying },\n        };\n",
        })
        {
            Assert.Contains(expected, text, StringComparison.Ordinal);
        }
        var data = Text(Workflows.Value, "ApprovalWorkflowData.cs");
        Assert.DoesNotContain("ApprovalWorkflowState", data, StringComparison.Ordinal);
        Assert.Contains("    internal void CountReminder()\n", data, StringComparison.Ordinal);
    }

    [Fact]
    public void Shipping_xoml_workflow()
    {
        var conversion = Shipping.Value;
        Assert.Equal(
            ["ShippingWorkflow.cs", "ShippingWorkflowData.cs", "ShippingWorkflowHost.cs", "AuditActivity.cs", "WorkflowActivities.cs", "WorkflowHost.cs", "FileInstanceStore.cs"],
            conversion.Files.Select(f => Path.GetFileName(f.Path)));
        var shipping = Path.Combine(CorpusTests.Corpus, "Contoso.Orders.Shipping");
        Assert.Equal(Path.Combine(shipping, "ShippingWorkflow.xoml"), conversion.Files[0].Source);
        Assert.Equal(Path.Combine(shipping, "ShippingWorkflow.xoml.cs"), conversion.Files[1].Source);
        var text = conversion.Files[0].Text;
        Assert.Contains(
            "                new If\n                {\n                    DisplayName = \"chooseCarrier\",\n                    Condition = When(data => data.IsExpress()),\n"
            + "                    Then = Code(\"bookExpress\", data => data.BookExpress()),\n                    Else = Code(\"bookStandard\", data => data.BookStandard()),\n",
            text, StringComparison.Ordinal);
        Assert.Contains("Duration = TimeSpan.FromMinutes(15),", text, StringComparison.Ordinal);
        Assert.Contains("    public ShippingWorkflowHost(InstanceStore? store = null)\n", conversion.Files[2].Text, StringComparison.Ordinal);
        Assert.Equal(["host", "custom-activity", "persistence"], conversion.Workflows[0].Todos.Select(t => t.Code));
        Assert.Equal("auditShipped", conversion.Workflows[0].Todos[1].Activity);
    }

    [Fact]
    public void Every_todo_points_at_its_comment()
    {
        foreach (var conversion in new[] { Workflows.Value, Shipping.Value })
        {
            var texts = conversion.Files.ToDictionary(f => f.Path, f => f.Text.Split('\n'));
            var todos = conversion.Workflows.SelectMany(w => w.Todos).ToList();
            foreach (var todo in todos)
            {
                Assert.True(texts.TryGetValue(todo.File, out var lines), todo.File);
                Assert.StartsWith("// TODO(wf3): ", lines[todo.Line - 1].TrimStart(), StringComparison.Ordinal);
            }
            var marked = texts.SelectMany(t => t.Value.Select((l, i) => (t.Key, Line: i + 1, Text: l)))
                .Where(l => l.Text.TrimStart().StartsWith("// TODO(wf3): ", StringComparison.Ordinal))
                .Select(l => (l.Key, l.Line))
                .ToList();
            Assert.Equal(marked.Order(), todos.Select(t => (t.File, t.Line)).Order());
        }
        Assert.Equal(
            ["host", "local-service", "local-service", "custom-activity", "local-service", "persistence"],
            Workflows.Value.Workflows[0].Todos.Select(t => t.Code));
        Assert.Equal(["host", "local-service", "local-service"], Workflows.Value.Workflows[1].Todos.Select(t => t.Code));
        var store = Workflows.Value.Workflows[0].Todos[^1];
        Assert.Equal(Path.Combine(Directory, "FileInstanceStore.cs"), store.File);
    }

    [Fact]
    public void The_generated_project_compiles()
    {
        var files = Workflows.Value.Files.Concat(Shipping.Value.Files).DistinctBy(f => f.Path).ToList();
        var (errors, warnings) = Compile(files);
        foreach (var warning in warnings)
            output.WriteLine(warning.ToString());
        Assert.Empty(errors);
        Assert.Empty(Compile(Workflows.Value.Files).Errors);
        Assert.Empty(Compile(Shipping.Value.Files).Errors);
    }

    [Fact]
    public async Task Small_order_completes()
    {
        Assert.Equal(
            "Approved|notify SO-1 Approved",
            await Run("SmallOrder"));
    }

    [Fact]
    public async Task Large_order_waits_for_the_approval_bookmark()
    {
        Assert.Equal(
            "Approved|approval SO-2 2000;notify SO-2 Approved",
            await Run("LargeOrder"));
    }

    [Fact]
    public async Task Approval_state_machine_goes_through_its_states()
    {
        // Reminders came while it waited: the initialization (the approval request) ran once.
        Assert.Equal(
            "Approved: fine|approval SO-3 500|reminders",
            await Run("Approval"));
        Assert.Equal(
            "Rejected: no|approval SO-5 500",
            await Run("Rejection"));
    }

    [Fact]
    public async Task Shipping_polls_then_completes()
    {
        Assert.Equal("Express", await Run("Shipping"));
    }

    [Fact]
    public async Task Persistence_round_trip_through_the_file_store()
    {
        var folder = Path.Combine(Path.GetTempPath(), "baku-wf3-store-" + Guid.NewGuid().ToString("N"));
        try
        {
            // Saved and unloaded at the approval (Unloaded fired), with the 2-day timer; loaded by another host and
            // store, resumed, unloaded again at the 5 s delay, woken by the host when it is due, completed, deleted.
            Assert.Equal(
                "unloaded|saved|timer 2 days|Approved|approval SO-4 2000;notify SO-4 Approved|unloaded again|deleted",
                await Run("Persistence", folder));
            // An instance loaded by a host is locked: another host cannot load it.
            Assert.Equal("InstanceLockedException", await Run("Locked", folder));
        }
        finally
        {
            if (System.IO.Directory.Exists(folder))
                System.IO.Directory.Delete(folder, true);
        }
    }

    /// <summary>The assemblies of CoreWF the generated project references (System.Activities, System.Xaml).</summary>
    private static IEnumerable<string> CoreWfAssemblies() =>
        [typeof(System.Activities.Activity).Assembly.Location, typeof(System.Xaml.XamlType).Assembly.Location];

    private static CSharpCompilation Compilation(IEnumerable<Wf3GeneratedFile> files, string name, params string[] extra)
    {
        var options = new CSharpParseOptions(LanguageVersion.CSharp12);
        var trees = files.Select(f => CSharpSyntaxTree.ParseText(f.Text, options, f.Path)).ToList();
        trees.Add(CSharpSyntaxTree.ParseText(
            string.Concat(CodeText.ImplicitUsings.Order().Select(u => $"global using global::{u};\n")), options, "GlobalUsings.g.cs"));
        trees.AddRange(extra.Select(text => CSharpSyntaxTree.ParseText(text, options, "Driver.cs")));
        var references = ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!)
            .Split(Path.PathSeparator)
            .Concat(CoreWfAssemblies())
            .DistinctBy(Path.GetFileName, StringComparer.OrdinalIgnoreCase)
            .Select(p => MetadataReference.CreateFromFile(p));
        return CSharpCompilation.Create(name, trees, references,
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, nullableContextOptions: NullableContextOptions.Enable));
    }

    internal static List<Diagnostic> CompileErrors(IEnumerable<Wf3GeneratedFile> files) => Compile(files).Errors;

    private static (List<Diagnostic> Errors, List<Diagnostic> Warnings) Compile(IEnumerable<Wf3GeneratedFile> files)
    {
        var diagnostics = Compilation(files, "Converted").GetDiagnostics();
        return ([.. diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error)],
                [.. diagnostics.Where(d => d.Severity == DiagnosticSeverity.Warning)]);
    }

    /// <summary>
    /// Compiles both conversions with the driver into an assembly of its own (a unique name: the store finds the
    /// types by assembly name), loads it in a collectible context and runs `Driver.method`.
    /// </summary>
    private static async Task<string> Run(string method, params object[] arguments)
    {
        var files = Workflows.Value.Files.Concat(Shipping.Value.Files).DistinctBy(f => f.Path);
        var compilation = Compilation(files, "Converted" + Guid.NewGuid().ToString("N"), DriverSource);
        using var stream = new MemoryStream();
        var emitted = compilation.Emit(stream);
        Assert.True(emitted.Success, string.Join("\n", emitted.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error)));
        stream.Position = 0;
        var context = new AssemblyLoadContext("baku-wf3-corewf", isCollectible: true);
        try
        {
            var assembly = context.LoadFromStream(stream);
            var driver = assembly.GetType($"{RootNamespace}.Driver", throwOnError: true)!;
            var task = (Task<string>)driver.GetMethod(method, BindingFlags.Public | BindingFlags.Static)!.Invoke(null, arguments)!;
            return await task.WaitAsync(TimeSpan.FromSeconds(60));
        }
        finally
        {
            context.Unload();
        }
    }

    /// <summary>The driver compiled with the generated code: it plays the WF3 host of the corpus.</summary>
    private const string DriverSource = """
        using System.Activities;
        using System.Activities.Statements;

        namespace Tailspin.Intranet.Workflows.Modern;

        /// <summary>Shortens the delays up to `longest` to 10 ms; the others stay as they are.</summary>
        public sealed class FastTimers(TimeSpan longest) : DurableTimerExtension
        {
            protected override void OnRegisterTimer(TimeSpan timeout, Bookmark bookmark) =>
                base.OnRegisterTimer(timeout <= longest ? TimeSpan.FromMilliseconds(10) : timeout, bookmark);
        }

        public sealed class Orders : IOrderService
        {
            private readonly List<string> calls = [];

            public string Calls
            {
                get { lock (calls) return string.Join(";", calls); }
            }

            public int Count(string prefix)
            {
                lock (calls) return calls.Count(c => c.StartsWith(prefix, StringComparison.Ordinal));
            }

            public event EventHandler<OrderEventArgs> OrderApproved { add { } remove { } }
            public event EventHandler<OrderEventArgs> OrderRejected { add { } remove { } }
            public event EventHandler<OrderEventArgs> OrderCancelled { add { } remove { } }

            public void NotifyCustomer(string orderId, string status)
            {
                lock (calls) calls.Add($"notify {orderId} {status}");
            }

            public void RequestApproval(string orderId, decimal total)
            {
                lock (calls) calls.Add($"approval {orderId} {total}");
            }
        }

        public static class Driver
        {
            private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(20);

            private static TaskCompletionSource Signal() => new(TaskCreationOptions.RunContinuationsAsynchronously);

            public static async Task<string> SmallOrder()
            {
                var orders = new Orders();
                var host = new OrderWorkflowHost(orders);
                host.AddExtension(() => new FastTimers(TimeSpan.FromHours(1)));
                var id = host.Start(new OrderWorkflowData { OrderId = "SO-1", Total = 100m, ItemCount = 2 });
                var data = await host.WhenCompletedAsync(id).WaitAsync(Timeout);
                return $"{data.Status}|{orders.Calls}";
            }

            public static async Task<string> LargeOrder()
            {
                var orders = new Orders();
                var host = new OrderWorkflowHost(orders);
                host.AddExtension(() => new FastTimers(TimeSpan.FromHours(1)));
                var idle = Signal();
                host.Idle += _ => idle.TrySetResult();
                var id = host.Start(new OrderWorkflowData { OrderId = "SO-2", Total = 2000m, ItemCount = 1 });
                await idle.Task.WaitAsync(Timeout);
                await host.RaiseOrderApprovedAsync(id, new OrderEventArgs(id, "SO-2", "Regular customer"));
                var data = await host.WhenCompletedAsync(id).WaitAsync(Timeout);
                return $"{data.Status}|{orders.Calls}";
            }

            public static async Task<string> Approval()
            {
                var orders = new Orders();
                var host = new ApprovalWorkflowHost(orders);
                // The daily reminder every 10 ms: it leaves the state as it is.
                host.AddExtension(() => new FastTimers(TimeSpan.FromDays(1)));
                var idles = 0;
                var reminded = Signal();
                host.Idle += _ =>
                {
                    if (Interlocked.Increment(ref idles) >= 4)
                        reminded.TrySetResult();
                };
                var id = host.Start(new ApprovalWorkflowData { OrderId = "SO-3", Total = 500m });
                await reminded.Task.WaitAsync(Timeout);
                await host.RaiseOrderApprovedAsync(id, new OrderEventArgs(id, "SO-3", "fine"));
                var data = await host.WhenCompletedAsync(id).WaitAsync(Timeout);
                return $"{data.Outcome}|{orders.Calls}|{(Volatile.Read(ref idles) >= 4 ? "reminders" : "no reminder")}";
            }

            public static async Task<string> Rejection()
            {
                var orders = new Orders();
                var host = new ApprovalWorkflowHost(orders);
                var idle = Signal();
                host.Idle += _ => idle.TrySetResult();
                var id = host.Start(new ApprovalWorkflowData { OrderId = "SO-5", Total = 500m });
                await idle.Task.WaitAsync(Timeout);
                await host.RaiseOrderRejectedAsync(id, new OrderEventArgs(id, "SO-5", "no"));
                var data = await host.WhenCompletedAsync(id).WaitAsync(Timeout);
                return $"{data.Outcome}|{orders.Calls}";
            }

            public static async Task<string> Shipping()
            {
                var host = new ShippingWorkflowHost();
                host.AddExtension(() => new FastTimers(TimeSpan.FromHours(1)));
                var id = host.Start(new ShippingWorkflowData { OrderId = "SO-6", Express = true });
                var data = await host.WhenCompletedAsync(id).WaitAsync(Timeout);
                return data.Carrier;
            }

            public static async Task<string> Persistence(string folder)
            {
                var orders = new Orders();
                var store = new FileInstanceStore(folder);
                var first = new OrderWorkflowHost(orders, store);
                first.AddExtension(() => new FastTimers(TimeSpan.FromHours(1)));
                var unloaded = Signal();
                first.Unloaded += _ => unloaded.TrySetResult();
                var id = first.Start(new OrderWorkflowData { OrderId = "SO-4", Total = 2000m, ItemCount = 1 });
                await unloaded.Task.WaitAsync(Timeout);
                var path = Path.Combine(folder, id + ".xml");
                var saved = File.Exists(path) ? "saved" : "not saved";
                var timer = store.TimerOf(id) is { } due ? $"timer {Math.Round((due - DateTime.UtcNow).TotalDays)} days" : "no timer";

                // Another host and another store on the same folder, as after a restart.
                var second = new OrderWorkflowHost(orders, new FileInstanceStore(folder));
                second.AddExtension(() => new FastTimers(TimeSpan.FromHours(1)));
                var unloads = 0;
                second.Unloaded += _ => Interlocked.Increment(ref unloads);
                var completed = second.WhenCompletedAsync(id);
                await second.RaiseOrderApprovedAsync(id, new OrderEventArgs(id, "SO-4", "ok"));
                var data = await completed.WaitAsync(Timeout);
                // The last save (the instance completed) deletes its file.
                for (var i = 0; i < 200 && File.Exists(path); i++)
                    await Task.Delay(20);
                return string.Join("|",
                    "unloaded", saved, timer, data.Status, orders.Calls,
                    Volatile.Read(ref unloads) >= 1 ? "unloaded again" : "not unloaded again",
                    File.Exists(path) ? "not deleted" : "deleted");
            }

            public static async Task<string> Locked(string folder)
            {
                var orders = new Orders();
                var first = new OrderWorkflowHost(orders, new FileInstanceStore(folder)) { IdleAction = PersistableIdleAction.Persist };
                first.AddExtension(() => new FastTimers(TimeSpan.FromHours(1)));
                var idle = Signal();
                first.Idle += _ => idle.TrySetResult();
                var id = first.Start(new OrderWorkflowData { OrderId = "SO-7", Total = 2000m, ItemCount = 1 });
                await idle.Task.WaitAsync(Timeout);
                // Saved, still loaded: let the save finish, then another host tries to load it.
                for (var i = 0; i < 200 && !File.Exists(Path.Combine(folder, id + ".xml")); i++)
                    await Task.Delay(20);
                var second = new OrderWorkflowHost(orders, new FileInstanceStore(folder));
                try
                {
                    await second.RaiseOrderApprovedAsync(id, new OrderEventArgs(id, "SO-7", "ok"));
                    return "loaded twice";
                }
                catch (Exception e)
                {
                    return e.GetType().Name;
                }
                finally
                {
                    await first.RaiseOrderApprovedAsync(id, new OrderEventArgs(id, "SO-7", "ok"));
                }
            }
        }
        """;
}
