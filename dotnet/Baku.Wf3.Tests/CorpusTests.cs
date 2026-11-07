// The WF-M0 corpus (examples/wf3, a Visual Studio 2008 WF3 solution) read by Baku.Wf3.
namespace Baku.Wf3.Tests;

public sealed class CorpusTests
{
    internal static string Corpus { get; } = FindCorpus();

    private static string FindCorpus()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var corpus = Path.Combine(dir.FullName, "examples", "wf3");
            if (Directory.Exists(corpus))
                return corpus;
        }
        throw new DirectoryNotFoundException("examples/wf3 not found above the test assembly.");
    }

    private static string ProjectPath(string name) => Path.Combine(Corpus, name, $"{name}.csproj");

    private static readonly Lazy<Wf3ReadResult> Workflows = new(() => Reader.Read(ProjectPath("Contoso.Orders.Workflows")));
    private static readonly Lazy<Wf3ReadResult> Shipping = new(() => Reader.Read(ProjectPath("Contoso.Orders.Shipping")));

    private static Wf3Workflow Workflow(Wf3ReadResult result, string name) => Assert.Single(result.Workflows, w => w.Name == name);

    private static Wf3Activity Find(Wf3Workflow workflow, string name) => Assert.Single(workflow.Root.Descendants(), a => a.Name == name);

    private static string Shape(Wf3Activity activity) =>
        activity.Children.Count == 0
            ? $"{activity.Name}:{Json.Kebab(activity.Kind)}"
            : $"{activity.Name}:{Json.Kebab(activity.Kind)}({string.Join(", ", activity.Children.Select(Shape))})";

    [Fact]
    public void Workflows_project_has_both_code_only_workflows_and_no_problem()
    {
        var result = Workflows.Value;
        Assert.Equal(Path.GetFullPath(ProjectPath("Contoso.Orders.Workflows")), result.Project);
        Assert.Equal(["ApprovalWorkflow", "OrderWorkflow"], result.Workflows.Select(w => w.Name).Order());
        Assert.Empty(result.Problems);
    }

    [Fact]
    public void Order_workflow_tree_kinds_and_files()
    {
        var order = Workflow(Workflows.Value, "OrderWorkflow");
        Assert.Equal("Contoso.Orders.Workflows.OrderWorkflow", order.FullName);
        Assert.Equal(Wf3WorkflowKind.Sequential, order.Kind);
        Assert.Equal(Wf3Source.Code, order.Source);
        Assert.Equal(Path.Combine(Corpus, "Contoso.Orders.Workflows", "OrderWorkflow.designer.cs"), order.File);
        Assert.Equal(Path.Combine(Corpus, "Contoso.Orders.Workflows", "OrderWorkflow.cs"), order.CodeFile);
        Assert.Equal(Path.Combine(Corpus, "Contoso.Orders.Workflows", "OrderWorkflow.rules"), order.RulesFile);
        Assert.Equal(
            "OrderWorkflow:sequential-workflow(validateOrder:code, applyDiscounts:policy, checkSize:if-else("
            + "largeOrderBranch:if-else-branch(requestApproval:call-external-method, waitForDecision:listen("
            + "approvedBranch:event-driven(handleApproved:handle-external-event), rejectedBranch:event-driven(handleRejected:handle-external-event), "
            + "timeoutBranch:event-driven(approvalTimeout:delay, markTimedOut:code))), smallOrderBranch:if-else-branch(autoApprove:code)), "
            + "prepareItems:while(pickNextItem:code), settle:delay, finishOrder:parallel(invoiceSequence:sequence(createInvoice:code), "
            + "notifySequence:sequence(notifyCustomer:call-external-method, auditCompleted:custom)))",
            Shape(order.Root));
        Assert.Equal(25, order.ActivityCount);
        Assert.Equal("System.Workflow.Activities.SequentialWorkflowActivity", order.Root.FullType);
        // Location of the `new` in InitializeComponent (line 63: `this.validateOrder = new …`).
        var validate = Find(order, "validateOrder");
        Assert.Equal(new Wf3Location(order.File, 63, 34), validate.Location);
    }

    [Fact]
    public void Order_workflow_properties_binds_handlers_and_conditions()
    {
        var order = Workflow(Workflows.Value, "OrderWorkflow");
        Assert.Equal([new Wf3Property("ExecuteCode", "ValidateOrder", Wf3PropertyKind.Handler)], Find(order, "validateOrder").Properties);
        Assert.Equal([new Wf3Property("RuleSetReference", "DiscountPolicy", Wf3PropertyKind.RuleSet)], Find(order, "applyDiscounts").Properties);
        Assert.Equal([new Wf3Property("Condition", "IsLargeOrder", Wf3PropertyKind.RuleCondition)], Find(order, "largeOrderBranch").Properties);
        Assert.Empty(Find(order, "smallOrderBranch").Properties);
        Assert.Equal([new Wf3Property("Condition", "HasPendingItems", Wf3PropertyKind.CodeCondition)], Find(order, "prepareItems").Properties);
        Assert.Equal([new Wf3Property("TimeoutDuration", "2.00:00:00", Wf3PropertyKind.Literal)], Find(order, "approvalTimeout").Properties);
        Assert.Equal(
            [
                new Wf3Property("EventName", "OrderApproved", Wf3PropertyKind.Literal),
                new Wf3Property("InterfaceType", "Contoso.Orders.Activities.IOrderService", Wf3PropertyKind.Type),
                new Wf3Property("Invoked", "OnApproved", Wf3PropertyKind.Handler),
            ],
            Find(order, "handleApproved").Properties);
        Assert.Equal(
            [
                new Wf3Property("InterfaceType", "Contoso.Orders.Activities.IOrderService", Wf3PropertyKind.Type),
                new Wf3Property("MethodName", "RequestApproval", Wf3PropertyKind.Literal),
                new Wf3Property("ParameterBindings.orderId", "OrderWorkflow.OrderId", Wf3PropertyKind.Bind),
                new Wf3Property("ParameterBindings.total", "OrderWorkflow.Total", Wf3PropertyKind.Bind),
            ],
            Find(order, "requestApproval").Properties);
        var audit = Find(order, "auditCompleted");
        Assert.Equal("AuditActivity", audit.Type);
        Assert.Equal("Contoso.Orders.Activities.AuditActivity", audit.FullType);
        Assert.Equal(
            [
                new Wf3Property("Message", "Order completed", Wf3PropertyKind.Literal),
                new Wf3Property("OrderId", "OrderWorkflow.OrderId", Wf3PropertyKind.Bind),
            ],
            audit.Properties);
    }

    [Fact]
    public void Order_workflow_fields_leave_the_designer_activities_out()
    {
        var order = Workflow(Workflows.Value, "OrderWorkflow");
        Assert.Equal(
            [
                new Wf3Field("orderId", "string"), new Wf3Field("total", "decimal"), new Wf3Field("itemCount", "int"),
                new Wf3Field("discount", "double"), new Wf3Field("pendingItems", "int"), new Wf3Field("status", "string"),
                new Wf3Field("managerComment", "string"),
            ],
            order.Fields);
    }

    [Fact]
    public void Order_workflow_rules_are_printed_as_csharp()
    {
        var order = Workflow(Workflows.Value, "OrderWorkflow");
        var condition = Assert.Single(order.Conditions);
        Assert.Equal(new Wf3Condition("IsLargeOrder", "this.Total > 1000"), condition);
        var policy = Assert.Single(order.RuleSets);
        Assert.Equal("DiscountPolicy", policy.Name);
        Assert.Equal(Wf3Chaining.Full, policy.Chaining);
        Assert.Equal(["LargeOrderDiscount", "BulkOrderBonus"], policy.Rules.Select(r => r.Name));
        var large = policy.Rules[0];
        Assert.Equal(10, large.Priority);
        Assert.True(large.Active);
        Assert.Equal(Wf3Reevaluation.Always, large.Reevaluation);
        Assert.Equal("this.total >= 5000", large.Condition);
        Assert.Equal(["this.discount = 0.05;"], large.Then);
        Assert.Empty(large.Else);
        var bulk = policy.Rules[1];
        Assert.Equal(0, bulk.Priority);
        Assert.Equal(Wf3Reevaluation.Never, bulk.Reevaluation);
        Assert.Equal("this.itemCount >= 20", bulk.Condition);
        Assert.Equal(["this.discount = this.discount + 0.02;"], bulk.Then);
        Assert.Equal(["System.Console.WriteLine(\"No bulk bonus\");"], bulk.Else);
    }

    [Fact]
    public void Order_workflow_findings_complexity_and_target()
    {
        var order = Workflow(Workflows.Value, "OrderWorkflow");
        Assert.Equal(
            [
                new Wf3Finding(Wf3FindingCode.LocalService, Wf3Severity.Warning, "requestApproval", "Contoso.Orders.Activities.IOrderService"),
                new Wf3Finding(Wf3FindingCode.LocalService, Wf3Severity.Warning, "handleApproved", "Contoso.Orders.Activities.IOrderService"),
                new Wf3Finding(Wf3FindingCode.LocalService, Wf3Severity.Warning, "handleRejected", "Contoso.Orders.Activities.IOrderService"),
                new Wf3Finding(Wf3FindingCode.LongDelay, Wf3Severity.Info, "approvalTimeout", "2.00:00:00"),
                new Wf3Finding(Wf3FindingCode.LocalService, Wf3Severity.Warning, "notifyCustomer", "Contoso.Orders.Activities.IOrderService"),
                new Wf3Finding(Wf3FindingCode.CustomActivity, Wf3Severity.Warning, "auditCompleted", "Contoso.Orders.Activities.AuditActivity"),
            ],
            order.Findings);
        // No rule's action writes what a rule's condition reads (the bonus reads `discount` in
        // its action only), so full chaining changes nothing: no forward-chaining finding.
        Assert.DoesNotContain(order.Findings, f => f.Code == Wf3FindingCode.ForwardChaining);
        // 25 activities: 2, + 1 custom activity overriding Execute, + 1 local service.
        Assert.Equal(4, order.Complexity);
        Assert.Equal(Wf3Target.Corewf, order.Recommended);
        Assert.Equal(["long-delay", "local-service"], order.RecommendedBecause);
    }

    [Fact]
    public void Approval_state_machine()
    {
        var approval = Workflow(Workflows.Value, "ApprovalWorkflow");
        Assert.Equal(Wf3WorkflowKind.StateMachine, approval.Kind);
        Assert.Null(approval.RulesFile);
        Assert.Equal(
            "ApprovalWorkflow:state-machine-workflow(WaitingForReview:state(waitingInitialization:state-initialization(requestReview:call-external-method), "
            + "onApproved:event-driven(handleApproved:handle-external-event, goToApproved:set-state), "
            + "onRejected:event-driven(handleRejected:handle-external-event, goToRejected:set-state), "
            + "onCancelled:event-driven(handleCancelled:handle-external-event, goToCompletedFromWaiting:set-state), "
            + "onReminder:event-driven(reminderDelay:delay, countReminder:code)), "
            + "Approved:state(approvedInitialization:state-initialization(notifyApproved:code, goToCompletedFromApproved:set-state)), "
            + "Rejected:state(rejectedInitialization:state-initialization(notifyRejected:code, goToCompletedFromRejected:set-state)), "
            + "Completed:state)",
            Shape(approval.Root));
        Assert.Equal(
            [
                new Wf3Property("CompletedStateName", "Completed", Wf3PropertyKind.Literal),
                new Wf3Property("InitialStateName", "WaitingForReview", Wf3PropertyKind.Literal),
            ],
            approval.Root.Properties);
        Assert.Equal([new Wf3Property("TargetStateName", "Approved", Wf3PropertyKind.Literal)], Find(approval, "goToApproved").Properties);
        Assert.Equal(["orderId", "total", "outcome", "reminders"], approval.Fields.Select(f => f.Name));
        Assert.Equal(4, approval.Findings.Count(f => f.Code == Wf3FindingCode.LocalService));
        Assert.Contains(new Wf3Finding(Wf3FindingCode.LongDelay, Wf3Severity.Info, "reminderDelay", "1.00:00:00"), approval.Findings);
        Assert.Equal(3, approval.Complexity);
        Assert.Equal(Wf3Target.Corewf, approval.Recommended);
        Assert.Equal(["state-machine", "long-delay", "local-service"], approval.RecommendedBecause);
    }

    [Fact]
    public void Custom_activity_found_in_the_referenced_project_sources()
    {
        var audit = Assert.Single(Workflows.Value.CustomActivities);
        Assert.Equal("Contoso.Orders.Activities.AuditActivity", audit.FullName);
        Assert.Equal("Activity", audit.BaseType);
        Assert.Equal(Path.Combine(Corpus, "Contoso.Orders.Activities", "AuditActivity.cs"), audit.File);
        Assert.Null(audit.Assembly);
        Assert.True(audit.OverridesExecute);
        Assert.Equal([new Wf3Field("Message", "string", true), new Wf3Field("OrderId", "string", true)], audit.Properties);
    }

    [Fact]
    public void Shipping_xoml_workflow()
    {
        var result = Shipping.Value;
        Assert.Empty(result.Problems);
        var shipping = Workflow(result, "ShippingWorkflow");
        Assert.Equal("Contoso.Orders.Shipping.ShippingWorkflow", shipping.FullName);
        Assert.Equal(Wf3Source.Xoml, shipping.Source);
        Assert.Equal(Wf3WorkflowKind.Sequential, shipping.Kind);
        Assert.Equal(Path.Combine(Corpus, "Contoso.Orders.Shipping", "ShippingWorkflow.xoml"), shipping.File);
        Assert.Equal(Path.Combine(Corpus, "Contoso.Orders.Shipping", "ShippingWorkflow.xoml.cs"), shipping.CodeFile);
        Assert.Equal(
            "ShippingWorkflow:sequential-workflow(packItems:code, chooseCarrier:if-else(expressBranch:if-else-branch(bookExpress:code), "
            + "standardBranch:if-else-branch(bookStandard:code)), waitForPickup:while(pollCarrier:sequence(pollInterval:delay, checkPickup:code)), "
            + "auditShipped:custom)",
            Shape(shipping.Root));
        Assert.Equal([new Wf3Property("ExecuteCode", "PackItems", Wf3PropertyKind.Handler)], Find(shipping, "packItems").Properties);
        Assert.Equal([new Wf3Property("Condition", "IsExpress", Wf3PropertyKind.CodeCondition)], Find(shipping, "expressBranch").Properties);
        Assert.Equal([new Wf3Property("Condition", "NotPickedUp", Wf3PropertyKind.CodeCondition)], Find(shipping, "waitForPickup").Properties);
        Assert.Equal([new Wf3Property("TimeoutDuration", "00:15:00", Wf3PropertyKind.Literal)], Find(shipping, "pollInterval").Properties);
        var audit = Find(shipping, "auditShipped");
        Assert.Equal("Contoso.Orders.Activities.AuditActivity", audit.FullType);
        Assert.Equal(
            [
                new Wf3Property("Message", "Shipped", Wf3PropertyKind.Literal),
                new Wf3Property("OrderId", "ShippingWorkflow.OrderId", Wf3PropertyKind.Bind),
            ],
            audit.Properties);
        Assert.Equal(new Wf3Location(shipping.File, 23, 3), audit.Location);
        Assert.Equal(["orderId", "express", "carrier", "polls", "pickedUp"], shipping.Fields.Select(f => f.Name));
        Assert.Equal(
            [
                new Wf3Finding(Wf3FindingCode.XomlCodeBeside, Wf3Severity.Info),
                new Wf3Finding(Wf3FindingCode.LongDelay, Wf3Severity.Info, "pollInterval", "00:15:00"),
                new Wf3Finding(Wf3FindingCode.CustomActivity, Wf3Severity.Warning, "auditShipped", "Contoso.Orders.Activities.AuditActivity"),
            ],
            shipping.Findings);
        Assert.Equal(12, shipping.ActivityCount);
        Assert.Equal(2, shipping.Complexity);
        Assert.Equal(Wf3Target.Corewf, shipping.Recommended);
        Assert.Equal(["long-delay"], shipping.RecommendedBecause);
        Assert.True(Assert.Single(result.CustomActivities).OverridesExecute);
    }

    [Theory]
    [InlineData("Contoso.Orders.Activities")]
    [InlineData("Contoso.Orders.Host")]
    public void Projects_without_workflows(string name)
    {
        var result = Reader.Read(ProjectPath(name));
        Assert.Empty(result.Workflows);
        Assert.Empty(result.Problems);
    }
}
