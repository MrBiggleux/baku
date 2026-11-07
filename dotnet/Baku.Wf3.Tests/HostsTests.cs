// The host code of a solution (WF-M4, `hosts`): the corpus host, the masking of connection
// strings, the `.config` sections, the forms of the runtime code and of the local service
// events, and the JSON shape of `src/lib/wf3/host.ts`.
using System.Text.Json;

namespace Baku.Wf3.Tests;

public sealed class HostsTests : IDisposable
{
    private readonly string dir = Path.Combine(Path.GetTempPath(), "baku-wf3-hosts-" + Guid.NewGuid().ToString("N"));

    public HostsTests() => Directory.CreateDirectory(dir);

    public void Dispose() => Directory.Delete(dir, true);

    private static readonly string[] CorpusProjects =
        ["Contoso.Orders.Activities", "Contoso.Orders.Workflows", "Contoso.Orders.Shipping", "Contoso.Orders.Host"];

    private static readonly Lazy<Wf3HostsResult> Corpus = new(() => HostScanner.Scan(new Wf3HostsRequest
    {
        Projects = CorpusProjects.Select(p => Path.Combine(CorpusTests.Corpus, p, $"{p}.csproj")).ToList(),
    }));

    private static string Describe(Wf3HostUsage u) =>
        $"{Json.Kebab(u.Kind)} {Path.GetFileName(u.File)}:{u.Line}:{u.Column}"
        + (u.Workflow is null ? "" : $" workflow={u.Workflow}")
        + (u.Detail is null ? "" : $" detail={u.Detail}");

    /// <summary>A one-project SDK-style solution in the temp folder: its files, then the scan.</summary>
    private Wf3HostsResult Scan(params (string Name, string Text)[] files)
    {
        var project = Path.Combine(dir, "Host.csproj");
        File.WriteAllText(project, "<Project Sdk=\"Microsoft.NET.Sdk\"><ItemGroup><None Include=\"*.config\" /></ItemGroup></Project>");
        foreach (var (name, text) in files)
            File.WriteAllText(Path.Combine(dir, name), text);
        return HostScanner.Scan(new Wf3HostsRequest { Projects = [project] });
    }

    [Fact]
    public void Corpus_host_usages()
    {
        var result = Corpus.Value;
        Assert.Empty(result.Problems);
        Assert.Equal(
            [
                "config App.config:16:3 detail=WorkflowRuntime",
                "config App.config:18:7 detail=System.Workflow.Runtime.Hosting.DefaultWorkflowSchedulerService",
                "local-service-event OrderService.cs:28:19 detail=IOrderService.OrderApproved",
                "local-service-event OrderService.cs:33:19 detail=IOrderService.OrderRejected",
                "local-service-event OrderService.cs:38:19 detail=IOrderService.OrderCancelled",
                "stop-runtime Program.cs:24:13 detail=using",
                "runtime Program.cs:24:46 detail=WorkflowRuntime",
                "sql-persistence Program.cs:26:36 detail=WorkflowStore",
                "sql-tracking Program.cs:28:36 detail=WorkflowStore",
                "external-data-exchange Program.cs:30:56 detail=ExternalDataExchangeService",
                "external-data-exchange Program.cs:33:26 detail=IOrderService",
                "runtime-event Program.cs:36:17 detail=WorkflowCompleted",
                "runtime-event Program.cs:43:17 detail=WorkflowTerminated",
                "start-runtime Program.cs:48:25",
                "create-workflow Program.cs:54:53 workflow=Contoso.Orders.Workflows.OrderWorkflow",
                "start-instance Program.cs:55:26",
                "create-workflow Program.cs:62:25 workflow=Contoso.Orders.Shipping.ShippingWorkflow",
                "start-instance Program.cs:62:76",
                "stop-runtime Program.cs:65:25",
            ],
            result.Usages.Select(Describe));
        var host = Path.Combine(CorpusTests.Corpus, "Contoso.Orders.Host");
        Assert.All(result.Usages, u => Assert.Equal(Path.Combine(host, "Contoso.Orders.Host.csproj"), u.Project));
        Assert.Equal(Path.Combine(host, "Program.cs"), result.Usages[5].File);
        Assert.Equal("using (WorkflowRuntime runtime = new WorkflowRuntime(\"WorkflowRuntime\"))", result.Usages[5].Code);
        Assert.Equal("runtime.AddService(new SqlWorkflowPersistenceService(", result.Usages[7].Code);
        Assert.Equal("<WorkflowRuntime Name=\"Contoso.Orders\">", result.Usages[0].Code);

        var persistence = Assert.IsType<Wf3Persistence>(result.Persistence);
        Assert.True(persistence.Persistence);
        Assert.True(persistence.Tracking);
        Assert.Equal(["WorkflowStore"], persistence.ConnectionStrings);
    }

    [Fact]
    public void Literal_connection_strings_are_masked()
    {
        Assert.Equal("Data Source=db;Initial Catalog=Orders;User ID=••••••;Password=••••••",
            HostConfig.MaskSecrets("Data Source=db;Initial Catalog=Orders;User ID=sa;Password=s3cret"));
        Assert.Equal("Server=db; uid=••••••; PWD=••••••;Integrated Security=False",
            HostConfig.MaskSecrets("Server=db; uid=admin; PWD='a b';Integrated Security=False"));
        Assert.Equal("string pwd = Read();", HostConfig.MaskSecrets("string pwd = Read();"));

        var result = Scan(("Program.cs", """
            using System.Workflow.Runtime;
            using System.Workflow.Runtime.Hosting;
            using System.Workflow.Runtime.Tracking;
            static class Program
            {
                const string Tracking = "Data Source=db;Initial Catalog=Tracking;User ID=sa;Password=t0p";
                static void Main()
                {
                    var runtime = new WorkflowRuntime();
                    runtime.AddService(new SqlWorkflowPersistenceService("Data Source=db;Initial Catalog=Orders;User ID=sa;Password=s3cret"));
                    runtime.AddService(new SqlTrackingService(Tracking));
                }
            }
            """));
        var persistence = Assert.Single(result.Usages, u => u.Kind == Wf3HostKind.SqlPersistence);
        Assert.Equal("Data Source=db;Initial Catalog=Orders;User ID=••••••;Password=••••••", persistence.Detail);
        Assert.Equal("runtime.AddService(new SqlWorkflowPersistenceService(\"Data Source=db;Initial Catalog=Orders;User ID=••••••;Password=••••••\"));",
            persistence.Code);
        var tracking = Assert.Single(result.Usages, u => u.Kind == Wf3HostKind.SqlTracking);
        Assert.Equal("Data Source=db;Initial Catalog=Tracking;User ID=••••••;Password=••••••", tracking.Detail);
        Assert.Equal(["literal:Orders", "literal:Tracking"], result.Persistence!.ConnectionStrings);
        var json = HostsJson.Serialize(result);
        Assert.DoesNotContain("s3cret", json, StringComparison.Ordinal);
        Assert.DoesNotContain("t0p", json, StringComparison.Ordinal);
    }

    [Fact]
    public void Config_sections_and_their_services()
    {
        var result = Scan(
            ("Web.config", """
                <?xml version="1.0"?>
                <configuration>
                  <configSections>
                    <section name="OrdersRuntime" type="System.Workflow.Runtime.Configuration.WorkflowRuntimeSection, System.Workflow.Runtime" />
                  </configSections>
                  <connectionStrings>
                    <add name="Store" connectionString="Data Source=db;Initial Catalog=Store;Password=x1" />
                  </connectionStrings>
                  <OrdersRuntime Name="Orders">
                    <CommonParameters>
                      <add name="ConnectionString" value="Data Source=db;Initial Catalog=Store;Password=x1" />
                    </CommonParameters>
                    <Services>
                      <add type="System.Workflow.Runtime.Hosting.SqlWorkflowPersistenceService, System.Workflow.Runtime" UnloadOnIdle="true" />
                      <add type="System.Workflow.Runtime.Tracking.SqlTrackingService, System.Workflow.Runtime"
                           connectionString="Data Source=db;Initial Catalog=Audit;User ID=sa;Password=x2" />
                      <add type="System.Workflow.Activities.ExternalDataExchangeService, System.Workflow.Activities" />
                    </Services>
                  </OrdersRuntime>
                  <system.serviceModel>
                    <behaviors><serviceBehaviors><behavior name="wf"><workflowRuntime name="Wcf" /></behavior></serviceBehaviors></behaviors>
                  </system.serviceModel>
                </configuration>
                """));
        Assert.Empty(result.Problems);
        Assert.Equal(
            [
                "config Web.config:9:3 detail=OrdersRuntime",
                "config Web.config:14:7 detail=System.Workflow.Runtime.Hosting.SqlWorkflowPersistenceService",
                "config Web.config:15:7 detail=System.Workflow.Runtime.Tracking.SqlTrackingService",
                "config Web.config:17:7 detail=System.Workflow.Activities.ExternalDataExchangeService",
                "config Web.config:21:54 detail=workflowRuntime",
            ],
            result.Usages.Select(Describe));
        Assert.Equal("<add type=\"System.Workflow.Runtime.Hosting.SqlWorkflowPersistenceService, System.Workflow.Runtime\" UnloadOnIdle=\"true\" />",
            result.Usages[1].Code);
        // The persistence service uses the common connection string, the entry of `<connectionStrings>`.
        var persistence = Assert.IsType<Wf3Persistence>(result.Persistence);
        Assert.True(persistence.Persistence);
        Assert.True(persistence.Tracking);
        Assert.Equal(["Store", "literal:Audit"], persistence.ConnectionStrings);
    }

    [Fact]
    public void Runtime_code_forms()
    {
        var result = Scan(
            ("Workflows.cs", """
                namespace App.Flows { public class Batch : System.Workflow.Activities.SequentialWorkflowActivity { } }
                """),
            ("Host.cs", """
                using System;
                using System.Xml;
                using System.Workflow.Runtime;
                using System.Workflow.Runtime.Hosting;
                using System.Workflow.ComponentModel;
                using Wr = System.Workflow.Runtime.WorkflowRuntime;
                using App.Flows;
                namespace App
                {
                    class Host : IDisposable
                    {
                        private readonly Wr runtime = new Wr();
                        private ManualWorkflowSchedulerService Scheduler { get; } = new ManualWorkflowSchedulerService();
                        void Run(Guid id)
                        {
                            runtime.AddService(Scheduler);
                            runtime.AddService(new Audit());
                            runtime.Started += (s, e) => { };
                            runtime?.StartRuntime();
                            var instance = runtime.CreateWorkflow(XmlReader.Create("Batch.xoml"));
                            instance.Start();
                            WorkflowInstance other = this.runtime.GetWorkflow(id);
                            other.Suspend("pause");
                            other.Terminate("stop");
                            var changes = new WorkflowChanges(other.GetWorkflowDefinition());
                            other.ApplyWorkflowChanges(changes);
                            runtime.CreateWorkflow(typeof(Batch)).Start();
                            Scheduler.RunWorkflow(id);
                        }
                        public void Dispose() => runtime.Dispose();
                        static void Main()
                        {
                            using var second = new WorkflowRuntime();
                            var host = new System.ServiceModel.WorkflowServiceHost(typeof(Batch));
                        }
                    }
                    class Audit { }
                }
                """),
            ("Other.cs", """
                // No WF3 here: same method names, nothing reported.
                class Other { void M(Other x) { x.StartRuntime(); x.Start(); } void StartRuntime() { } void Start() { } }
                """));
        Assert.Empty(result.Problems);
        Assert.Equal(
            [
                "runtime Host.cs:12:39",
                "scheduler Host.cs:13:69 detail=ManualWorkflowSchedulerService",
                "add-service Host.cs:17:21 detail=Audit",
                "runtime-event Host.cs:18:13 detail=Started",
                "start-runtime Host.cs:19:22",
                "create-workflow Host.cs:20:36 detail=xoml",
                "start-instance Host.cs:21:22",
                "instance-control Host.cs:23:19 detail=Suspend",
                "instance-control Host.cs:24:19 detail=Terminate",
                "dynamic-update Host.cs:25:27 detail=WorkflowChanges",
                "instance-control Host.cs:25:53 detail=GetWorkflowDefinition",
                "dynamic-update Host.cs:26:19 detail=ApplyWorkflowChanges",
                "create-workflow Host.cs:27:21 workflow=App.Flows.Batch",
                "start-instance Host.cs:27:51",
                "stop-runtime Host.cs:30:42 detail=Dispose",
                "stop-runtime Host.cs:33:13 detail=using",
                "runtime Host.cs:33:32",
                "wcf-workflow Host.cs:34:24 detail=WorkflowServiceHost",
            ],
            result.Usages.Select(Describe));
        Assert.Null(result.Persistence);
    }

    [Fact]
    public void Local_service_event_forms()
    {
        var result = Scan(
            ("IStock.cs", """
                using System;
                using System.Workflow.Activities;
                namespace App.Contracts
                {
                    [ExternalDataExchange]
                    public interface IStock
                    {
                        event EventHandler<ExternalDataEventArgs> Reserved;
                        event EventHandler<ExternalDataEventArgs> Released;
                        event EventHandler<ExternalDataEventArgs> Missing;
                        event EventHandler<ExternalDataEventArgs> Counted;
                        event EventHandler<ExternalDataEventArgs> Moved;
                    }
                    public interface INotExchanged { event EventHandler Changed; }
                }
                """),
            ("Stock.cs", """
                using System;
                using System.Workflow.Activities;
                using App.Contracts;
                namespace App
                {
                    class Stock : IStock, INotExchanged
                    {
                        public event EventHandler<ExternalDataEventArgs> Reserved;
                        public event EventHandler<ExternalDataEventArgs> Released;
                        public event EventHandler<ExternalDataEventArgs> Missing;
                        public event EventHandler<ExternalDataEventArgs> Counted;
                        private EventHandler<ExternalDataEventArgs> moved;
                        event EventHandler<ExternalDataEventArgs> IStock.Moved { add { moved += value; } remove { moved -= value; } }
                        public event EventHandler Changed;
                        void A(ExternalDataEventArgs e) { Reserved(null, e); }
                        void B(ExternalDataEventArgs e) { Released?.Invoke(this, e); }
                        void C(ExternalDataEventArgs e) { var handler = this.Missing; if (handler != null) handler(this, e); }
                        void D(ExternalDataEventArgs e) { Raise(Counted, e); }
                        void E(ExternalDataEventArgs e) { moved.Invoke(this, e); Changed(this, EventArgs.Empty); }
                        static void Raise(EventHandler<ExternalDataEventArgs> h, ExternalDataEventArgs e) { h?.Invoke(null, e); }
                    }
                    class NotAService { public event EventHandler<ExternalDataEventArgs> Reserved; void A() { Reserved(null, null); } }
                }
                """));
        Assert.Equal(
            [
                "local-service-event Stock.cs:15:43 detail=IStock.Reserved",
                "local-service-event Stock.cs:16:43 detail=IStock.Released",
                "local-service-event Stock.cs:17:92 detail=IStock.Missing",
                "local-service-event Stock.cs:18:49 detail=IStock.Counted",
                "local-service-event Stock.cs:19:43 detail=IStock.Moved",
            ],
            result.Usages.Select(Describe));
    }

    [Fact]
    public void Json_shape_of_the_contract()
    {
        using var document = JsonDocument.Parse(HostsJson.Serialize(Corpus.Value));
        var root = document.RootElement;
        string[] Names(JsonElement e) => e.EnumerateObject().Select(p => p.Name).ToArray();
        Assert.Equal(["formatVersion", "usages", "persistence", "problems", "durationMs"], Names(root));
        Assert.Equal(1, root.GetProperty("formatVersion").GetInt32());
        var usages = root.GetProperty("usages").EnumerateArray().ToList();
        Assert.Equal(["kind", "project", "file", "line", "column", "code", "detail"], Names(usages[0]));
        var create = usages.First(u => u.GetProperty("kind").GetString() == "create-workflow");
        Assert.Equal(["kind", "project", "file", "line", "column", "code", "workflow"], Names(create));
        Assert.Contains(usages, u => u.GetProperty("kind").GetString() == "local-service-event");
        Assert.Equal(["persistence", "tracking", "connectionStrings"], Names(root.GetProperty("persistence")));
        Assert.Equal(JsonValueKind.Array, root.GetProperty("problems").ValueKind);

        // Without SQL services, `persistence` is left out, never `null`; lists are always written.
        using var empty = JsonDocument.Parse(HostsJson.Serialize(new Wf3HostsResult()));
        Assert.Equal(["formatVersion", "usages", "problems", "durationMs"], Names(empty.RootElement));

        // The `Wf3HostKind` union of src/lib/wf3/host.ts, and nothing else.
        var contract = File.ReadAllText(Path.Combine(CorpusTests.Corpus, "..", "..", "src", "lib", "wf3", "host.ts"));
        foreach (var kind in Enum.GetValues<Wf3HostKind>())
            Assert.Contains($"| '{Json.Kebab(kind)}'", contract, StringComparison.Ordinal);
        var union = contract[contract.IndexOf("export type Wf3HostKind", StringComparison.Ordinal)..];
        union = union[..union.IndexOf(';', StringComparison.Ordinal)];
        Assert.Equal(Enum.GetValues<Wf3HostKind>().Length, union.Split('|').Length - 1);
    }

    [Fact]
    public void Request_and_command()
    {
        Assert.Null(HostsJson.ReadRequest("{", out var error));
        Assert.NotNull(error);
        Assert.Null(HostsJson.ReadRequest("""{"projects":[""]}""", out _));
        Assert.Empty(HostsJson.ReadRequest("{}", out _)!.Projects);
        Assert.Equal(2, Program.Main(["hosts", "--request"]));

        var request = Path.Combine(dir, "request.json");
        var output = Path.Combine(dir, "result.json");
        var missing = Path.Combine(dir, "Missing.csproj");
        File.WriteAllText(request, JsonSerializer.Serialize(new { projects = new[] { missing } }));
        Assert.Equal(0, Program.Main(["hosts", "--request", request, "--output", output]));
        using var document = JsonDocument.Parse(File.ReadAllText(output));
        Assert.Equal(missing, document.RootElement.GetProperty("problems")[0].GetProperty("file").GetString());
    }
}
