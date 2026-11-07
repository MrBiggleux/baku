// The activity types of Windows Workflow Foundation 3 (`System.Workflow.Activities`,
// `System.Workflow.ComponentModel`, `System.WorkflowServices`) Baku knows, with their kind.
namespace Baku.Wf3;

internal static class Catalog
{
    private const string Activities = "System.Workflow.Activities";
    private const string ComponentModel = "System.Workflow.ComponentModel";

    private static readonly Dictionary<string, (string Namespace, Wf3ActivityKind Kind)> Known = new(StringComparer.Ordinal)
    {
        ["SequentialWorkflowActivity"] = (Activities, Wf3ActivityKind.SequentialWorkflow),
        ["StateMachineWorkflowActivity"] = (Activities, Wf3ActivityKind.StateMachineWorkflow),
        ["SequenceActivity"] = (Activities, Wf3ActivityKind.Sequence),
        ["CodeActivity"] = (Activities, Wf3ActivityKind.Code),
        ["IfElseActivity"] = (Activities, Wf3ActivityKind.IfElse),
        ["IfElseBranchActivity"] = (Activities, Wf3ActivityKind.IfElseBranch),
        ["WhileActivity"] = (Activities, Wf3ActivityKind.While),
        ["ParallelActivity"] = (Activities, Wf3ActivityKind.Parallel),
        ["ReplicatorActivity"] = (Activities, Wf3ActivityKind.Replicator),
        ["DelayActivity"] = (Activities, Wf3ActivityKind.Delay),
        ["ListenActivity"] = (Activities, Wf3ActivityKind.Listen),
        ["EventDrivenActivity"] = (Activities, Wf3ActivityKind.EventDriven),
        ["StateActivity"] = (Activities, Wf3ActivityKind.State),
        ["StateInitializationActivity"] = (Activities, Wf3ActivityKind.StateInitialization),
        ["StateFinalizationActivity"] = (Activities, Wf3ActivityKind.StateFinalization),
        ["SetStateActivity"] = (Activities, Wf3ActivityKind.SetState),
        ["HandleExternalEventActivity"] = (Activities, Wf3ActivityKind.HandleExternalEvent),
        ["CallExternalMethodActivity"] = (Activities, Wf3ActivityKind.CallExternalMethod),
        ["PolicyActivity"] = (Activities, Wf3ActivityKind.Policy),
        ["InvokeWorkflowActivity"] = (Activities, Wf3ActivityKind.InvokeWorkflow),
        ["TerminateActivity"] = (ComponentModel, Wf3ActivityKind.Terminate),
        ["ThrowActivity"] = (ComponentModel, Wf3ActivityKind.Throw),
        ["SuspendActivity"] = (ComponentModel, Wf3ActivityKind.Suspend),
        ["FaultHandlersActivity"] = (ComponentModel, Wf3ActivityKind.FaultHandlers),
        ["FaultHandlerActivity"] = (ComponentModel, Wf3ActivityKind.FaultHandler),
        ["CancellationHandlerActivity"] = (ComponentModel, Wf3ActivityKind.CancellationHandler),
        ["CompensatableSequenceActivity"] = (Activities, Wf3ActivityKind.CompensatableSequence),
        ["CompensateActivity"] = (ComponentModel, Wf3ActivityKind.Compensate),
        ["CompensationHandlerActivity"] = (ComponentModel, Wf3ActivityKind.CompensationHandler),
        ["TransactionScopeActivity"] = (ComponentModel, Wf3ActivityKind.TransactionScope),
        ["CompensatableTransactionScopeActivity"] = (ComponentModel, Wf3ActivityKind.CompensatableTransactionScope),
        ["SynchronizationScopeActivity"] = (ComponentModel, Wf3ActivityKind.SynchronizationScope),
        ["ConditionedActivityGroup"] = (Activities, Wf3ActivityKind.ConditionedActivityGroup),
        ["EventHandlingScopeActivity"] = (Activities, Wf3ActivityKind.EventHandlingScope),
        ["EventHandlersActivity"] = (Activities, Wf3ActivityKind.EventHandlers),
        ["WebServiceInputActivity"] = (Activities, Wf3ActivityKind.WebServiceInput),
        ["WebServiceOutputActivity"] = (Activities, Wf3ActivityKind.WebServiceOutput),
        ["WebServiceFaultActivity"] = (Activities, Wf3ActivityKind.WebServiceFault),
        ["InvokeWebServiceActivity"] = (Activities, Wf3ActivityKind.InvokeWebService),
        ["SendActivity"] = (Activities, Wf3ActivityKind.Send),
        ["ReceiveActivity"] = (Activities, Wf3ActivityKind.Receive),
    };

    /// <summary>Base classes a custom activity may derive from that are not activities used as such.</summary>
    private static readonly HashSet<string> Bases = new(StringComparer.Ordinal) { "Activity", "CompositeActivity" };

    /// <summary>A known activity type of WF3 by its short name: its kind and full name.</summary>
    public static bool TryGet(string shortName, out Wf3ActivityKind kind, out string fullName)
    {
        if (Known.TryGetValue(shortName, out var known))
        {
            kind = known.Kind;
            fullName = $"{known.Namespace}.{shortName}";
            return true;
        }
        kind = Wf3ActivityKind.Unknown;
        fullName = "";
        return false;
    }

    /// <summary>
    /// A WF3 type a custom activity can derive from: a known activity, `Activity` or
    /// `CompositeActivity`. `name` may be qualified (`System.Workflow.ComponentModel.Activity`):
    /// a qualified name must be in `System.Workflow.*`.
    /// </summary>
    public static bool IsWorkflowBase(string name)
    {
        var shortName = ShortName(name);
        if (!Known.ContainsKey(shortName) && !Bases.Contains(shortName))
            return false;
        var dot = StripGlobal(name).LastIndexOf('.');
        return dot < 0 || StripGlobal(name)[..dot].StartsWith("System.Workflow", StringComparison.Ordinal);
    }

    /// <summary>Last identifier of a type name as written, without generic arguments.</summary>
    public static string ShortName(string name)
    {
        var text = StripGlobal(name);
        var lt = text.IndexOf('<', StringComparison.Ordinal);
        if (lt >= 0)
            text = text[..lt];
        var dot = text.LastIndexOf('.');
        return (dot >= 0 ? text[(dot + 1)..] : text).Trim();
    }

    public static string StripGlobal(string name) =>
        name.StartsWith("global::", StringComparison.Ordinal) ? name["global::".Length..] : name;

    /// <summary>Kinds the conversion reports and does not convert (decision W8), with their finding.</summary>
    public static Wf3FindingCode? Unsupported(Wf3ActivityKind kind) => kind switch
    {
        Wf3ActivityKind.Suspend or Wf3ActivityKind.ConditionedActivityGroup or Wf3ActivityKind.EventHandlingScope
            or Wf3ActivityKind.SynchronizationScope or Wf3ActivityKind.InvokeWorkflow or Wf3ActivityKind.Send
            or Wf3ActivityKind.Receive => Wf3FindingCode.UnsupportedActivity,
        Wf3ActivityKind.WebServiceInput or Wf3ActivityKind.WebServiceOutput or Wf3ActivityKind.WebServiceFault
            or Wf3ActivityKind.InvokeWebService => Wf3FindingCode.WebService,
        Wf3ActivityKind.CompensatableSequence or Wf3ActivityKind.Compensate or Wf3ActivityKind.CompensationHandler
            => Wf3FindingCode.Compensation,
        Wf3ActivityKind.TransactionScope or Wf3ActivityKind.CompensatableTransactionScope => Wf3FindingCode.Transaction,
        _ => null,
    };

    /// <summary>Events of the WF3 activities, written as handler names in XOML attributes.</summary>
    public static readonly HashSet<string> Events = new(StringComparer.Ordinal)
    {
        "ExecuteCode", "Invoked", "Invoking", "MethodInvoking", "Initialized", "Closed", "Executing", "Faulting",
        "Canceling", "Compensating", "StatusChanged", "ChildInitialized", "ChildCompleted", "Completed",
        "InitializeTimeoutDuration", "Condition", "UntilCondition", "InputReceived", "SendingOutput",
        "BeforeSend", "AfterResponse", "OperationValidation",
    };
}
