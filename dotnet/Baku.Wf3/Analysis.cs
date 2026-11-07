// Findings (decision W8), complexity and recommended target (decision W1) of a workflow read
// from any source.
using System.Globalization;

namespace Baku.Wf3;

internal static class Analysis
{
    /// <summary>A `Delay` at least this long makes the workflow long-running.</summary>
    private static readonly TimeSpan LongDelay = TimeSpan.FromMinutes(1);

    public static void Complete(Wf3Workflow workflow, Types types, SourceClass? cls)
    {
        var findings = workflow.Findings;
        foreach (var activity in workflow.Root.Descendants())
        {
            if (activity.Kind == Wf3ActivityKind.Custom && activity.FullType is { } fullType
                && types.Custom.TryGetValue(fullType, out var custom) && activity != workflow.Root)
            {
                if (custom.Assembly is not null)
                    findings.Add(new Wf3Finding(Wf3FindingCode.CustomActivityBinary, Wf3Severity.Warning, activity.Name, fullType));
                else if (custom.OverridesExecute)
                    findings.Add(new Wf3Finding(Wf3FindingCode.CustomActivity, Wf3Severity.Warning, activity.Name, fullType));
            }
            if (activity.Kind is Wf3ActivityKind.HandleExternalEvent or Wf3ActivityKind.CallExternalMethod)
                findings.Add(new Wf3Finding(Wf3FindingCode.LocalService, Wf3Severity.Warning, activity.Name, activity.Property("InterfaceType")));
            if (activity.Kind == Wf3ActivityKind.Delay && activity.Property("TimeoutDuration") is { } duration
                && TimeSpan.TryParse(duration, CultureInfo.InvariantCulture, out var timeout) && timeout >= LongDelay)
                findings.Add(new Wf3Finding(Wf3FindingCode.LongDelay, Wf3Severity.Info, activity.Name, duration));
            if (Catalog.Unsupported(activity.Kind) is { } code)
                findings.Add(new Wf3Finding(code, Wf3Severity.Warning, activity.Name, activity.FullType ?? activity.Type));
        }
        foreach (var ruleSet in workflow.RuleSets.Where(r => r.Chaining == Wf3Chaining.Full))
        {
            if (ForwardChaining(ruleSet) is { } member)
            {
                var policy = workflow.Root.Descendants().FirstOrDefault(a =>
                    a.Kind == Wf3ActivityKind.Policy && a.Property("RuleSetReference") == ruleSet.Name);
                findings.Add(new Wf3Finding(Wf3FindingCode.ForwardChaining, Wf3Severity.Warning, policy?.Name, $"{ruleSet.Name}: {member}"));
            }
        }
        if (cls?.UsesWorkflowChanges == true)
            findings.Add(new Wf3Finding(Wf3FindingCode.DynamicUpdate, Wf3Severity.Warning, null, "WorkflowChanges"));

        workflow.ActivityCount = workflow.Root.Descendants().Count();
        workflow.Complexity = Complexity(workflow);
        (workflow.Recommended, workflow.RecommendedBecause) = Recommend(workflow);
    }

    /// <summary>
    /// A member an active rule's actions write that an active rule's condition reads (the same
    /// rule when it is re-evaluated): with full chaining WF3 re-evaluates that condition, so the
    /// priority-ordered C# is not equivalent. Names compare without case (`Total` is usually the
    /// property of the field `total`). Null when there is none.
    /// </summary>
    internal static string? ForwardChaining(Wf3RuleSet ruleSet)
    {
        var rules = ruleSet.Rules.Where(r => r.Active).ToList();
        foreach (var writer in rules)
        {
            foreach (var reader in rules)
            {
                if (reader == writer && reader.Reevaluation == Wf3Reevaluation.Never)
                    continue;
                var member = writer.Writes.FirstOrDefault(reader.Reads.Contains);
                if (member is not null)
                    return member;
            }
        }
        return null;
    }

    /// <summary>
    /// 1 (trivial) to 5 (hard). Points: one per 10 activities (integer division, the root
    /// included); +1 per custom activity overriding `Execute` or read from an assembly; +1 when
    /// the workflow uses local services; +1 for forward chaining; +1 for dynamic update; +1 for
    /// an unknown type; +2 when it holds an activity that is not converted (unsupported, web
    /// service, compensation, transaction). Clamped to 1..5.
    /// </summary>
    internal static int Complexity(Wf3Workflow workflow)
    {
        var codes = workflow.Findings.Select(f => f.Code).ToList();
        var points = workflow.ActivityCount / 10;
        points += codes.Count(c => c is Wf3FindingCode.CustomActivity or Wf3FindingCode.CustomActivityBinary);
        if (codes.Contains(Wf3FindingCode.LocalService))
            points++;
        if (codes.Contains(Wf3FindingCode.ForwardChaining))
            points++;
        if (codes.Contains(Wf3FindingCode.DynamicUpdate))
            points++;
        if (codes.Contains(Wf3FindingCode.UnknownType))
            points++;
        if (codes.Any(c => c is Wf3FindingCode.UnsupportedActivity or Wf3FindingCode.WebService or Wf3FindingCode.Compensation or Wf3FindingCode.Transaction))
            points += 2;
        return Math.Clamp(points, 1, 5);
    }

    /// <summary>
    /// Decision W1: CoreWF when the workflow waits (a state machine, a long delay, events of a
    /// local service, `HandleExternalEvent`: it needs bookmarks and persistence), else plain C#. Reasons, in this
    /// order: `state-machine`, `long-delay`, `local-service`; `simple` for plain C#.
    /// </summary>
    internal static (Wf3Target Target, List<string> Because) Recommend(Wf3Workflow workflow)
    {
        var because = new List<string>();
        if (workflow.Kind == Wf3WorkflowKind.StateMachine)
            because.Add("state-machine");
        if (workflow.Findings.Any(f => f.Code == Wf3FindingCode.LongDelay))
            because.Add("long-delay");
        if (workflow.Root.Descendants().Any(a => a.Kind == Wf3ActivityKind.HandleExternalEvent))
            because.Add("local-service");
        return because.Count > 0 ? (Wf3Target.Corewf, because) : (Wf3Target.Csharp, ["simple"]);
    }
}
