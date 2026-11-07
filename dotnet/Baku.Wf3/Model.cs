// `Wf3Model` (ADR 0020, decision W4) as Baku.Wf3 writes it: the contract of
// `src/lib/wf3/types.ts`, mirrored in `crates/baku-core/src/wf3/model.rs`. Keep the three aligned.
// Serialised in camelCase, enums in kebab-case, absent optional members omitted (never `null`),
// lists always written (see Json below).
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Baku.Wf3;

internal sealed class Wf3ReadResult
{
    public int FormatVersion { get; set; } = Program.FormatVersion;
    public string Project { get; set; } = "";
    public List<Wf3Workflow> Workflows { get; set; } = [];
    public List<Wf3CustomActivity> CustomActivities { get; set; } = [];
    public List<Wf3Problem> Problems { get; set; } = [];
    public long DurationMs { get; set; }
}

internal enum Wf3WorkflowKind { Sequential, StateMachine, Activity }

internal enum Wf3Source { Xoml, Code }

internal enum Wf3Target { Csharp, Corewf }

internal sealed class Wf3Workflow
{
    public string Name { get; set; } = "";
    public string FullName { get; set; } = "";
    public Wf3WorkflowKind Kind { get; set; }
    public Wf3Source Source { get; set; }
    public string File { get; set; } = "";
    public string? CodeFile { get; set; }
    public string? RulesFile { get; set; }
    public Wf3Activity Root { get; set; } = new();
    public List<Wf3Field> Fields { get; set; } = [];
    public List<Wf3RuleSet> RuleSets { get; set; } = [];
    public List<Wf3Condition> Conditions { get; set; } = [];
    public List<Wf3Finding> Findings { get; set; } = [];
    public int ActivityCount { get; set; }
    public int Complexity { get; set; }
    public Wf3Target Recommended { get; set; }
    public List<string> RecommendedBecause { get; set; } = [];
}

/// <summary>Kinds of `Wf3ActivityKind`: the kebab-case of each member is the contract's value.</summary>
internal enum Wf3ActivityKind
{
    SequentialWorkflow,
    StateMachineWorkflow,
    Sequence,
    Code,
    IfElse,
    IfElseBranch,
    While,
    Parallel,
    Replicator,
    Delay,
    Listen,
    EventDriven,
    State,
    StateInitialization,
    StateFinalization,
    SetState,
    HandleExternalEvent,
    CallExternalMethod,
    Policy,
    InvokeWorkflow,
    Terminate,
    Throw,
    Suspend,
    FaultHandlers,
    FaultHandler,
    CancellationHandler,
    CompensatableSequence,
    Compensate,
    CompensationHandler,
    TransactionScope,
    CompensatableTransactionScope,
    SynchronizationScope,
    ConditionedActivityGroup,
    EventHandlingScope,
    EventHandlers,
    WebServiceInput,
    WebServiceOutput,
    WebServiceFault,
    InvokeWebService,
    Send,
    Receive,
    Custom,
    Unknown,
}

internal sealed class Wf3Activity
{
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
    public string? FullType { get; set; }
    public Wf3ActivityKind Kind { get; set; }
    public List<Wf3Property> Properties { get; set; } = [];
    public List<Wf3Activity> Children { get; set; } = [];
    public Wf3Location? Location { get; set; }

    /// <summary>The activity and its descendants, depth first.</summary>
    public IEnumerable<Wf3Activity> Descendants()
    {
        yield return this;
        foreach (var child in Children)
        {
            foreach (var activity in child.Descendants())
                yield return activity;
        }
    }

    public string? Property(string name) => Properties.FirstOrDefault(p => p.Name == name)?.Value;
}

internal enum Wf3PropertyKind { Literal, Bind, Handler, CodeCondition, RuleCondition, RuleSet, Type }

internal sealed record Wf3Property(string Name, string Value, Wf3PropertyKind Kind);

internal sealed record Wf3Location(string File, int Line, int? Column);

internal sealed record Wf3Field(string Name, string Type, bool? DependencyProperty = null);

internal enum Wf3Chaining { None, UpdateOnly, Full }

internal enum Wf3Reevaluation { Always, Never }

internal sealed class Wf3RuleSet
{
    public string Name { get; set; } = "";
    public Wf3Chaining Chaining { get; set; } = Wf3Chaining.Full;
    public List<Wf3Rule> Rules { get; set; } = [];
}

internal sealed class Wf3Rule
{
    public string Name { get; set; } = "";
    public int Priority { get; set; }
    public bool Active { get; set; } = true;
    public Wf3Reevaluation Reevaluation { get; set; } = Wf3Reevaluation.Always;
    public string Condition { get; set; } = "";
    public List<string> Then { get; set; } = [];
    public List<string> Else { get; set; } = [];

    /// <summary>Members the condition reads (last segment of each field or property path).</summary>
    [JsonIgnore]
    public HashSet<string> Reads { get; } = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Members the actions write (assignments, `Update`).</summary>
    [JsonIgnore]
    public HashSet<string> Writes { get; } = new(StringComparer.OrdinalIgnoreCase);
}

internal sealed record Wf3Condition(string Name, string Expression);

internal enum Wf3FindingCode
{
    CustomActivity,
    CustomActivityBinary,
    LocalService,
    LongDelay,
    ForwardChaining,
    UnsupportedActivity,
    Compensation,
    Transaction,
    WebService,
    DynamicUpdate,
    UnknownType,
    XomlCodeBeside,
}

internal enum Wf3Severity { Info, Warning }

internal sealed record Wf3Finding(Wf3FindingCode Code, Wf3Severity Severity, string? Activity = null, string? Detail = null);

internal sealed class Wf3CustomActivity
{
    public string FullName { get; set; } = "";
    public string BaseType { get; set; } = "";
    public string? File { get; set; }
    public string? Assembly { get; set; }
    public List<Wf3Field> Properties { get; set; } = [];
    public bool OverridesExecute { get; set; }
}

internal sealed record Wf3Problem(string File, string Message);

internal static class Json
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.KebabCaseLower) },
        WriteIndented = true,
        // Paths and C# text (`<`, `>`, `&`, quotes) stay readable: the file is not HTML.
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static string Serialize(Wf3ReadResult result) => JsonSerializer.Serialize(result, Options);

    /// <summary>The contract's value of an enum member (`IfElseBranch` → `if-else-branch`).</summary>
    public static string Kebab<T>(T value) where T : struct, Enum => JsonNamingPolicy.KebabCaseLower.ConvertName(value.ToString());
}
