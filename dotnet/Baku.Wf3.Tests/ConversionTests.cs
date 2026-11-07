// `Baku.Wf3 convert` (WF-M2): the corpus workflows as plain C#. The shapes of the generated code,
// the TODOs and their lines, and the whole generated project compiled by Roslyn (nullable
// enabled, like the generated project) against the running runtime.
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Xunit.Abstractions;

namespace Baku.Wf3.Tests;

public sealed class ConversionTests(ITestOutputHelper output)
{
    internal const string Directory = "/demo/tailspin-intranet/src/Tailspin.Intranet.Workflows.Modern";
    internal const string RootNamespace = "Tailspin.Intranet.Workflows.Modern";

    internal static Wf3ConvertRequest Request(string project, params string[] workflows) => new()
    {
        Project = project,
        Workflows = [.. workflows],
        Target = Wf3Target.Csharp,
        Output = new Wf3ConvertOutput
        {
            Name = "Tailspin.Intranet.Workflows.Modern",
            Directory = Directory,
            TargetFramework = "net8.0",
            RootNamespace = RootNamespace,
        },
    };

    private static string ProjectPath(string name) => Path.Combine(CorpusTests.Corpus, name, $"{name}.csproj");

    private static Wf3Conversion Convert(string project)
    {
        var conversion = Converter.Convert(Request(ProjectPath(project)), out var problems);
        Assert.Empty(problems);
        return conversion;
    }

    private static readonly Lazy<Wf3Conversion> Workflows = new(() => Convert("Contoso.Orders.Workflows"));
    private static readonly Lazy<Wf3Conversion> Shipping = new(() => Convert("Contoso.Orders.Shipping"));

    private static string Text(Wf3Conversion conversion, string fileName) =>
        Assert.Single(conversion.Files, f => f.Path == Path.Combine(Directory, fileName)).Text;

    /// <summary>The text of `RunAsync` (up to the end of the method).</summary>
    private static string RunAsync(string text)
    {
        var start = text.IndexOf("    public async Task RunAsync(", StringComparison.Ordinal);
        Assert.True(start >= 0, text);
        var end = text.IndexOf("\n    }\n", start, StringComparison.Ordinal);
        return text[start..(end + "\n    }\n".Length)];
    }

    [Fact]
    public void Files_project_and_headers()
    {
        var conversion = Workflows.Value;
        Assert.Equal(1, conversion.FormatVersion);
        Assert.Equal(Wf3Target.Csharp, conversion.Target);
        Assert.Equal(Path.Combine(Directory, "Tailspin.Intranet.Workflows.Modern.csproj"), conversion.Project.Path);
        Assert.Contains("<Project Sdk=\"Microsoft.NET.Sdk\">", conversion.Project.Text, StringComparison.Ordinal);
        Assert.Contains("<TargetFramework>net8.0</TargetFramework>", conversion.Project.Text, StringComparison.Ordinal);
        Assert.Contains("<Nullable>enable</Nullable>", conversion.Project.Text, StringComparison.Ordinal);
        Assert.Contains("<ImplicitUsings>enable</ImplicitUsings>", conversion.Project.Text, StringComparison.Ordinal);
        Assert.Contains($"<RootNamespace>{RootNamespace}</RootNamespace>", conversion.Project.Text, StringComparison.Ordinal);
        Assert.DoesNotContain("PackageReference", conversion.Project.Text, StringComparison.Ordinal);

        Assert.Equal(
            [
                ("OrderWorkflow.cs", Wf3FileKind.Workflow), ("OrderWorkflow.Rules.cs", Wf3FileKind.Rules), ("OrderWorkflow.Events.cs", Wf3FileKind.Events),
                ("ApprovalWorkflow.cs", Wf3FileKind.Workflow), ("ApprovalWorkflow.Events.cs", Wf3FileKind.Events),
                ("IOrderService.cs", Wf3FileKind.Support), ("OrderEventArgs.cs", Wf3FileKind.Support), ("WorkflowEvent.cs", Wf3FileKind.Support),
            ],
            conversion.Files.Select(f => (Path.GetFileName(f.Path), f.Kind)));
        var corpus = Path.Combine(CorpusTests.Corpus, "Contoso.Orders.Workflows");
        Assert.Equal(Path.Combine(corpus, "OrderWorkflow.cs"), conversion.Files[0].Source);
        Assert.Equal(Path.Combine(corpus, "OrderWorkflow.rules"), conversion.Files[1].Source);
        Assert.Equal(Path.Combine(CorpusTests.Corpus, "Contoso.Orders.Activities", "IOrderService.cs"), conversion.Files[5].Source);
        Assert.Equal("Contoso.Orders.Workflows.OrderWorkflow", conversion.Files[0].Workflow);
        Assert.Null(conversion.Files[5].Workflow);
        foreach (var file in conversion.Files)
        {
            Assert.StartsWith("// Converted ", file.Text, StringComparison.Ordinal);
            Assert.Contains($"\nnamespace {RootNamespace};\n", file.Text, StringComparison.Ordinal);
            Assert.DoesNotContain("System.Workflow", file.Text, StringComparison.Ordinal);
        }
        Assert.StartsWith("// Converted from OrderWorkflow.cs by Baku (Windows Workflow Foundation 3 → C#).\n", conversion.Files[0].Text, StringComparison.Ordinal);
        Assert.StartsWith("// Converted from OrderWorkflow.rules by Baku", conversion.Files[1].Text, StringComparison.Ordinal);

        var order = conversion.Workflows[0];
        Assert.Equal("Contoso.Orders.Workflows.OrderWorkflow", order.FullName);
        Assert.Equal($"{RootNamespace}.OrderWorkflow", order.GeneratedName);
        Assert.Equal(["OrderWorkflow.cs", "OrderWorkflow.Rules.cs", "OrderWorkflow.Events.cs"], order.Files.Select(Path.GetFileName));
    }

    [Fact]
    public void Order_workflow_run_async()
    {
        var text = Text(Workflows.Value, "OrderWorkflow.cs");
        Assert.Contains("public sealed partial class OrderWorkflow\n", text, StringComparison.Ordinal);
        Assert.Contains("public OrderWorkflow(IOrderService orderService, OrderWorkflowEvents events)", text, StringComparison.Ordinal);
        var run = RunAsync(text);
        Assert.Equal(
            [
                "ValidateOrder();",
                "DiscountPolicy();",
                "if (IsLargeOrder())",
                "orderService.RequestApproval(OrderId, Total);",
                "using (var waitForDecisionCancellation = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken))",
                "var approvedBranchEvent = events.OrderApprovedAsync(waitForDecisionCancellation.Token);",
                "var timeoutBranchEvent = Task.Delay(TimeSpan.FromDays(2), waitForDecisionCancellation.Token);",
                "var waitForDecisionFirst = await Task.WhenAny(approvedBranchEvent, rejectedBranchEvent, timeoutBranchEvent);",
                "if (waitForDecisionFirst == approvedBranchEvent)",
                "OnApproved(await approvedBranchEvent);",
                "OnRejected(await rejectedBranchEvent);",
                "await timeoutBranchEvent;",
                "MarkTimedOut();",
                "AutoApprove();",
                "while (HasPendingItems())",
                "PickNextItem();",
                "await Task.Delay(TimeSpan.FromSeconds(5), cancellationToken);",
                "Task InvoiceSequenceAsync()",
                "CreateInvoice();",
                "async Task NotifySequenceAsync()",
                "orderService.NotifyCustomer(OrderId, Status);",
                "await AuditCompletedAsync(\"Order completed\", OrderId, cancellationToken);",
                "await Task.WhenAll(InvoiceSequenceAsync(), NotifySequenceAsync());",
            ],
            Statements(run).Where(s => s is not ("{" or "}" or "else" or "return Task.CompletedTask;") && !s.StartsWith("var rejected", StringComparison.Ordinal)
                && !s.StartsWith("else if", StringComparison.Ordinal) && !s.StartsWith("waitForDecisionCancellation.Cancel", StringComparison.Ordinal)));
        // Handlers: no sender, conditions return their result, events take their arguments.
        Assert.Contains("    private void ValidateOrder()\n    {\n        if (string.IsNullOrEmpty(orderId))", text, StringComparison.Ordinal);
        Assert.Contains("    private bool HasPendingItems()\n    {\n        return status == \"Approved\" && pendingItems > 0;\n    }", text, StringComparison.Ordinal);
        Assert.Contains("    private void OnApproved(OrderEventArgs e)\n", text, StringComparison.Ordinal);
        Assert.Contains("    private Task AuditCompletedAsync(string message, string orderId, CancellationToken cancellationToken)", text, StringComparison.Ordinal);
        // The original Execute of the custom activity, as a comment.
        Assert.Contains("        // Trace.WriteLine(string.Format(", text, StringComparison.Ordinal);
        // State: fields and properties of the class, the designer's activity fields left out.
        Assert.Contains("    private string status = \"Received\";", text, StringComparison.Ordinal);
        Assert.DoesNotContain("validateOrder", text, StringComparison.Ordinal);
        Assert.DoesNotContain("InitializeComponent", text, StringComparison.Ordinal);
    }

    private static List<string> Statements(string method) =>
        [.. method.Split('\n').Select(l => l.Trim()).Skip(2).SkipLast(2).Where(l => l.Length > 0 && !l.StartsWith("//", StringComparison.Ordinal))];

    [Fact]
    public void Order_workflow_rules_and_events()
    {
        var rules = Text(Workflows.Value, "OrderWorkflow.Rules.cs");
        Assert.Contains("partial class OrderWorkflow\n", rules, StringComparison.Ordinal);
        Assert.Contains("    private bool IsLargeOrder() => this.Total > 1000;\n", rules, StringComparison.Ordinal);
        Assert.Contains("    private void DiscountPolicy()\n", rules, StringComparison.Ordinal);
        // By priority, highest first; then and else.
        var large = rules.IndexOf("// LargeOrderDiscount (priority 10)\n        if (this.total >= 5000)\n        {\n            this.discount = 0.05;\n        }", StringComparison.Ordinal);
        var bulk = rules.IndexOf("// BulkOrderBonus (priority 0)\n        if (this.itemCount >= 20)", StringComparison.Ordinal);
        Assert.True(large > 0 && bulk > large, rules);
        Assert.Contains("        else\n        {\n            System.Console.WriteLine(\"No bulk bonus\");\n        }", rules, StringComparison.Ordinal);
        // The reader finds no forward chaining in the corpus: no TODO.
        Assert.DoesNotContain("TODO", rules, StringComparison.Ordinal);

        var events = Text(Workflows.Value, "OrderWorkflow.Events.cs");
        Assert.Contains("public sealed class OrderWorkflowEvents\n", events, StringComparison.Ordinal);
        Assert.Contains("public Task<OrderEventArgs> OrderApprovedAsync(CancellationToken cancellationToken = default) => orderApproved.WaitAsync(cancellationToken);", events, StringComparison.Ordinal);
        Assert.Contains("public void RaiseOrderApproved(OrderEventArgs args) => orderApproved.Raise(args);", events, StringComparison.Ordinal);
        Assert.Contains("TaskCompletionSource<T>", Text(Workflows.Value, "WorkflowEvent.cs"), StringComparison.Ordinal);
    }

    [Fact]
    public void Support_types_are_copied_without_wf3()
    {
        var service = Text(Workflows.Value, "IOrderService.cs");
        Assert.Contains("public interface IOrderService\n", service, StringComparison.Ordinal);
        Assert.DoesNotContain("ExternalDataExchange", service, StringComparison.Ordinal);
        Assert.Contains("    void RequestApproval(string orderId, decimal total);", service, StringComparison.Ordinal);
        var args = Text(Workflows.Value, "OrderEventArgs.cs");
        Assert.Contains("public class OrderEventArgs : EventArgs\n", args, StringComparison.Ordinal);
        Assert.DoesNotContain("[Serializable]", args, StringComparison.Ordinal);
        Assert.Contains("    public Guid InstanceId { get; }", args, StringComparison.Ordinal);
        Assert.Contains("    public OrderEventArgs(Guid instanceId, string orderId, string comment)\n    {\n        InstanceId = instanceId;\n", args, StringComparison.Ordinal);
        Assert.DoesNotContain("base(", args, StringComparison.Ordinal);
    }

    [Fact]
    public void Approval_state_machine()
    {
        var text = Text(Workflows.Value, "ApprovalWorkflow.cs");
        Assert.Contains("public enum ApprovalWorkflowState\n{\n    WaitingForReview,\n    Approved,\n    Rejected,\n    Completed,\n}", text, StringComparison.Ordinal);
        Assert.Contains("    public ApprovalWorkflowState State { get; set; } = ApprovalWorkflowState.WaitingForReview;", text, StringComparison.Ordinal);
        var run = RunAsync(text);
        Assert.Contains("        while (State != ApprovalWorkflowState.Completed)\n", run, StringComparison.Ordinal);
        Assert.Contains("            switch (State)\n", run, StringComparison.Ordinal);
        Assert.Contains("                case ApprovalWorkflowState.WaitingForReview:\n                    if (entering)\n                    {\n", run, StringComparison.Ordinal);
        Assert.Contains("orderService.RequestApproval(OrderId, Total);", run, StringComparison.Ordinal);
        Assert.Contains("await Task.WhenAny(onApprovedEvent, onRejectedEvent, onCancelledEvent, onReminderEvent);", run, StringComparison.Ordinal);
        Assert.Contains("OnApproved(await onApprovedEvent);\n                            State = ApprovalWorkflowState.Approved;", run, StringComparison.Ordinal);
        Assert.Contains("await onCancelledEvent;\n                            OnCancelled();\n                            State = ApprovalWorkflowState.Completed;", run, StringComparison.Ordinal);
        Assert.Contains("await onReminderEvent;\n                            CountReminder();\n", run, StringComparison.Ordinal);
        Assert.Contains("                case ApprovalWorkflowState.Approved:\n", run, StringComparison.Ordinal);
        Assert.DoesNotContain("case ApprovalWorkflowState.Completed:", run, StringComparison.Ordinal);
        var todos = Workflows.Value.Workflows.Single(w => w.FullName.EndsWith(".ApprovalWorkflow", StringComparison.Ordinal)).Todos;
        Assert.Contains(todos, t => t.Code == "persistence" && t.Detail == "State");
        Assert.Contains(todos, t => t.Code == "long-delay" && t.Activity == "reminderDelay");
    }

    [Fact]
    public void Shipping_xoml_workflow()
    {
        var conversion = Shipping.Value;
        Assert.Equal(["ShippingWorkflow.cs"], conversion.Files.Select(f => Path.GetFileName(f.Path)));
        Assert.Equal(Path.Combine(CorpusTests.Corpus, "Contoso.Orders.Shipping", "ShippingWorkflow.xoml"), conversion.Files[0].Source);
        var text = conversion.Files[0].Text;
        Assert.StartsWith("// Converted from ShippingWorkflow.xoml by Baku", text, StringComparison.Ordinal);
        var run = RunAsync(text);
        Assert.Equal(
            [
                "PackItems();", "if (IsExpress())", "BookExpress();", "BookStandard();", "while (NotPickedUp())",
                "await Task.Delay(TimeSpan.FromMinutes(15), cancellationToken);", "CheckPickup();",
                "await AuditShippedAsync(\"Shipped\", OrderId, cancellationToken);",
            ],
            Statements(run).Where(s => s is not ("{" or "}" or "else")));
        Assert.Contains("    private bool IsExpress()\n    {\n        return express;\n    }", text, StringComparison.Ordinal);
        var todos = conversion.Workflows[0].Todos;
        Assert.Equal(["host", "long-delay", "persistence", "custom-activity"], todos.Select(t => t.Code));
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
            // And every TODO comment is reported, once.
            var marked = texts.SelectMany(t => t.Value.Select((l, i) => (t.Key, Line: i + 1, Text: l)))
                .Where(l => l.Text.TrimStart().StartsWith("// TODO(wf3): ", StringComparison.Ordinal))
                .Select(l => (l.Key, l.Line))
                .ToList();
            Assert.Equal(marked.Order(), todos.Select(t => (t.File, t.Line)).Order());
        }
        var order = Workflows.Value.Workflows[0].Todos;
        Assert.Equal(
            ["host", "local-service", "persistence", "long-delay", "custom-activity", "local-service", "local-service"],
            order.Select(t => t.Code));
        Assert.Equal(["approvalTimeout", "auditCompleted"], order.Where(t => t.Code is "long-delay" or "custom-activity").Select(t => t.Activity));
        Assert.Equal("Contoso.Orders.Activities.AuditActivity", order.Single(t => t.Code == "custom-activity").Detail);
    }

    [Fact]
    public void The_generated_project_compiles()
    {
        var files = Workflows.Value.Files.Concat(Shipping.Value.Files).DistinctBy(f => f.Path).ToList();
        var (errors, warnings) = Compile(files);
        foreach (var warning in warnings)
            output.WriteLine(warning.ToString());
        Assert.Empty(errors);
    }

    [Fact]
    public void Each_conversion_compiles_alone()
    {
        Assert.Empty(Compile(Workflows.Value.Files).Errors);
        Assert.Empty(Compile(Shipping.Value.Files).Errors);
    }

    /// <summary>The files compiled as the generated project would be: C# 12, nullable and implicit usings enabled.</summary>
    internal static (List<Diagnostic> Errors, List<Diagnostic> Warnings) Compile(IEnumerable<Wf3GeneratedFile> files)
    {
        var options = new CSharpParseOptions(LanguageVersion.CSharp12);
        var trees = files.Select(f => CSharpSyntaxTree.ParseText(f.Text, options, f.Path)).ToList();
        trees.Add(CSharpSyntaxTree.ParseText(
            string.Concat(CodeText.ImplicitUsings.Order().Select(u => $"global using global::{u};\n")), options, "GlobalUsings.g.cs"));
        var references = ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!)
            .Split(Path.PathSeparator)
            .Select(p => MetadataReference.CreateFromFile(p));
        var compilation = CSharpCompilation.Create("Converted", trees, references,
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, nullableContextOptions: NullableContextOptions.Enable));
        var diagnostics = compilation.GetDiagnostics();
        return ([.. diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error)],
                [.. diagnostics.Where(d => d.Severity == DiagnosticSeverity.Warning)]);
    }

    [Fact]
    public void Request_and_result_json_match_the_contract()
    {
        const string requestJson = """
            {
              "project": "/src/Contoso.Orders.Workflows.csproj",
              "workflows": ["Contoso.Orders.Workflows.OrderWorkflow"],
              "target": "csharp",
              "output": { "name": "Modern", "directory": "/src/Modern", "targetFramework": "net10.0", "rootNamespace": "Contoso.Modern" }
            }
            """;
        var request = ConversionJson.ReadRequest(requestJson, out var error);
        Assert.Null(error);
        Assert.NotNull(request);
        Assert.Equal("/src/Contoso.Orders.Workflows.csproj", request.Project);
        Assert.Equal(["Contoso.Orders.Workflows.OrderWorkflow"], request.Workflows);
        Assert.Equal(Wf3Target.Csharp, request.Target);
        Assert.Equal(("Modern", "/src/Modern", "net10.0", "Contoso.Modern"),
            (request.Output.Name, request.Output.Directory, request.Output.TargetFramework, request.Output.RootNamespace));
        using (var again = JsonDocument.Parse(JsonSerializer.Serialize(request, Json.Options)))
        {
            Assert.Equal(["project", "workflows", "target", "output"], Names(again.RootElement));
            Assert.Equal(["name", "directory", "targetFramework", "rootNamespace"], Names(again.RootElement.GetProperty("output")));
        }
        Assert.Null(ConversionJson.ReadRequest("""{ "project": "", "target": "csharp" }""", out error));
        Assert.NotNull(error);
        Assert.Equal(Wf3Target.Corewf, ConversionJson.ReadRequest(requestJson.Replace("\"csharp\"", "\"corewf\"", StringComparison.Ordinal), out _)!.Target);

        using var document = JsonDocument.Parse(ConversionJson.Serialize(Workflows.Value));
        var root = document.RootElement;
        Assert.Equal(["formatVersion", "target", "project", "files", "workflows", "durationMs"], Names(root));
        Assert.Equal("csharp", root.GetProperty("target").GetString());
        Assert.Equal(["path", "text"], Names(root.GetProperty("project")));
        var files = root.GetProperty("files").EnumerateArray().ToList();
        Assert.Equal(["path", "text", "kind", "workflow", "source"], Names(files[0]));
        Assert.Equal("workflow", files[0].GetProperty("kind").GetString());
        // Optional members are left out, never `null`: the events file has no source, the shared files no workflow.
        Assert.Equal(["path", "text", "kind", "workflow"], Names(files.Single(f => f.GetProperty("kind").GetString() == "events" && f.GetProperty("path").GetString()!.EndsWith("OrderWorkflow.Events.cs", StringComparison.Ordinal))));
        Assert.Equal(["path", "text", "kind"], Names(files.Last()));
        Assert.Contains(files, f => f.GetProperty("kind").GetString() == "support");
        var workflow = root.GetProperty("workflows")[0];
        Assert.Equal(["fullName", "generatedName", "files", "todos"], Names(workflow));
        var todos = workflow.GetProperty("todos").EnumerateArray().ToList();
        Assert.Equal(["code", "file", "line", "detail"], Names(todos[0]));
        Assert.Equal(["code", "file", "line", "activity", "detail"], Names(todos.First(t => t.GetProperty("code").GetString() == "long-delay")));
    }

    private static string[] Names(JsonElement element) => [.. element.EnumerateObject().Select(p => p.Name)];

    [Fact]
    public void Command_line()
    {
        var dir = Path.Combine(Path.GetTempPath(), "baku-wf3-convert-" + Guid.NewGuid().ToString("N"));
        System.IO.Directory.CreateDirectory(dir);
        try
        {
            var request = Path.Combine(dir, "request.json");
            var result = Path.Combine(dir, "result.json");
            File.WriteAllText(request, JsonSerializer.Serialize(Request(ProjectPath("Contoso.Orders.Shipping")), Json.Options));
            Assert.Equal(0, Program.Main(["convert", "--request", request, "--output", result]));
            Assert.Contains("ShippingWorkflow.cs", File.ReadAllText(result), StringComparison.Ordinal);
            // Nothing written beside the result.
            Assert.Equal(["request.json", "result.json"], System.IO.Directory.GetFiles(dir).Select(Path.GetFileName).Order());

            var corewf = Request(ProjectPath("Contoso.Orders.Shipping"));
            corewf.Target = Wf3Target.Corewf;
            File.WriteAllText(request, JsonSerializer.Serialize(corewf, Json.Options));
            Assert.Equal(0, Program.Main(["convert", "--request", request, "--output", result]));
            using (var document = JsonDocument.Parse(File.ReadAllText(result)))
            {
                Assert.Equal("corewf", document.RootElement.GetProperty("target").GetString());
                Assert.Contains(document.RootElement.GetProperty("files").EnumerateArray(),
                    f => f.GetProperty("path").GetString()!.EndsWith("ShippingWorkflowHost.cs", StringComparison.Ordinal));
            }

            File.WriteAllText(request, JsonSerializer.Serialize(Request(ProjectPath("Contoso.Orders.Shipping"), "Contoso.Orders.Shipping.Missing"), Json.Options));
            Assert.Equal(2, Program.Main(["convert", "--request", request, "--output", result]));
            File.WriteAllText(request, "{");
            Assert.Equal(2, Program.Main(["convert", "--request", request, "--output", result]));
            Assert.Equal(2, Program.Main(["convert", "--request", request]));
        }
        finally
        {
            System.IO.Directory.Delete(dir, true);
        }
    }
}
