// Resolution of the activity types a workflow uses, by name (no binder): the project's sources
// and those of the projects it references, then WF3's own types, then the referenced assemblies.
namespace Baku.Wf3;

internal sealed record ResolvedType(string Type, string? FullType, Wf3ActivityKind Kind);

internal sealed class Types(Sources sources, Assemblies assemblies)
{
    private const int MaxDepth = 32;

    /// <summary>Custom activity types met so far, by full name (`customActivities`).</summary>
    public Dictionary<string, Wf3CustomActivity> Custom { get; } = new(StringComparer.Ordinal);

    public Sources Sources => sources;

    /// <summary>An activity type as written in a designer file (`context`: its class) or a XOML.</summary>
    public ResolvedType Resolve(string written, SourceClass? context)
    {
        var shortName = Catalog.ShortName(written);
        var source = sources.Find(written, context);
        if (source is not null && WorkflowBase(source.BaseType, source, 0) is not null)
        {
            if (!Custom.ContainsKey(source.FullName))
            {
                Custom[source.FullName] = new Wf3CustomActivity
                {
                    FullName = source.FullName,
                    BaseType = Catalog.ShortName(source.BaseType!),
                    File = source.MainFile,
                    Properties = [.. source.DependencyProperties],
                    OverridesExecute = source.OverridesExecute,
                };
            }
            return new ResolvedType(shortName, source.FullName, Wf3ActivityKind.Custom);
        }
        if (source is null && Catalog.IsWorkflowBase(written) && Catalog.TryGet(shortName, out var kind, out var fullName))
            return new ResolvedType(shortName, fullName, kind);
        if (FindAssemblyType(written, context) is { } binary && WorkflowBase(binary.BaseType, null, 0) is not null)
        {
            if (!Custom.ContainsKey(binary.FullName))
            {
                Custom[binary.FullName] = new Wf3CustomActivity
                {
                    FullName = binary.FullName,
                    BaseType = Catalog.ShortName(binary.BaseType!),
                    Assembly = binary.AssemblyPath,
                    Properties = [.. binary.DependencyProperties],
                    OverridesExecute = binary.OverridesExecute,
                };
            }
            return new ResolvedType(shortName, binary.FullName, Wf3ActivityKind.Custom);
        }
        var qualified = Catalog.StripGlobal(written);
        return new ResolvedType(shortName, qualified.Contains('.', StringComparison.Ordinal) ? qualified : null, Wf3ActivityKind.Unknown);
    }

    /// <summary>
    /// The WF3 type (short name: `SequentialWorkflowActivity`, `Activity`…) a type derives from,
    /// following the base types through the sources and the assemblies; null when it is not an
    /// activity or cannot be resolved.
    /// </summary>
    public string? WorkflowBase(string? written, SourceClass? context, int depth)
    {
        if (written is null || depth > MaxDepth)
            return null;
        var source = sources.Find(written, context);
        if (source is not null)
            return WorkflowBase(source.BaseType, source, depth + 1);
        if (Catalog.IsWorkflowBase(written))
            return Catalog.ShortName(written);
        return FindAssemblyType(written, context) is { } binary ? WorkflowBase(binary.BaseType, null, depth + 1) : null;
    }

    private AssemblyType? FindAssemblyType(string written, SourceClass? context)
    {
        if (assemblies.Find(written) is { } found)
            return found;
        if (context is null)
            return null;
        var name = Catalog.StripGlobal(written);
        foreach (var ns in context.Usings.Prepend(context.Namespace))
        {
            if (assemblies.Find($"{ns}.{name}") is { } inNamespace)
                return inNamespace;
        }
        return null;
    }

    /// <summary>The kind of workflow of a root type.</summary>
    public static Wf3WorkflowKind WorkflowKind(string? workflowBase) => workflowBase switch
    {
        "SequentialWorkflowActivity" => Wf3WorkflowKind.Sequential,
        "StateMachineWorkflowActivity" => Wf3WorkflowKind.StateMachine,
        _ => Wf3WorkflowKind.Activity,
    };
}
