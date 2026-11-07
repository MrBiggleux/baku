# Spike: WF3 compile check and CoreWF 6.0.3 (WF-M0)

ADR 0020, milestone WF-M0 (issue #92). Done on 2026-11-06 on Linux (x64), .NET SDK 10.0.403
(MSBuild 18.9.15) with the 10.0.14 runtime only.

## Questions

1. Do the Windows Workflow Foundation 3 projects of a Visual Studio 2008 solution compile with
   the .NET SDK alone (the compile check of #37), against
   `Microsoft.NETFramework.ReferenceAssemblies.net35` 1.0.3?
2. Can CoreWF (`UiPath.Workflow` 6.0.3), the WF-M3 target, run what the converted workflows
   need on modern .NET: a `Sequence` with `If` / `While` / `Delay`, a `StateMachine`, a bookmark
   resumed through `WorkflowApplication`, and persistence? Is an instance store in the package?

## 1. The compile check on the corpus

Corpus: `examples/wf3/Contoso.Orders.sln`, original code (no Microsoft sample), Visual Studio
2008 layout (`Format Version 10.00`, `ToolsVersion="3.5"`, `TargetFrameworkVersion v3.5`, type
GUID `{14822709-B5A1-4724-98CA-57A101D1B079}`, `$(MSBuildExtensionsPath)\Microsoft\Windows
Workflow Foundation\v3.5\Workflow.Targets` after `Microsoft.CSharp.targets`):

| Project                     | Content                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Contoso.Orders.Activities` | Custom activity (`AuditActivity`, dependency properties, `Execute`); local service `[ExternalDataExchange] IOrderService` and its `ExternalDataEventArgs`                      |
| `Contoso.Orders.Workflows`  | Code-only sequential workflow (Code, IfElse, While, Parallel, Delay, Listen, Policy, Call/HandleExternal…, `ActivityBind`) with `OrderWorkflow.rules`; code-only state machine |
| `Contoso.Orders.Shipping`   | XOML sequential workflow (`ShippingWorkflow.xoml`, custom activity bound with `{ActivityBind}`) and its code-beside                                                            |
| `Contoso.Orders.Host`       | Console host, not a workflow project: `WorkflowRuntime`, `SqlWorkflowPersistenceService`, `ExternalDataExchangeService`, `CreateWorkflow(typeof(…))` of both kinds of workflow |

The `.rules` file holds a `Policy` rule set (`ChainingBehavior="Full"`, a rule that reads the
field another writes, `ThenActions` / `ElseActions`) and a declarative `RuleConditionReference`
condition, in the CodeDOM XML serialisation WF writes.

Run with `cargo test -p baku-core --test netfx_wf3 -- --ignored --nocapture`:

| Step                                  | Result                                                                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Detection (`netfx::plan`)             | Activities `{0, 0, 0}`, Workflows `{xoml 0, codeOnly 2, rules 1}`, Shipping `{1, 0, 0}`, Host `{0, 0, 0}` (by its references)   |
| First try, solution as is             | **Red**: `MSB4025` on the `.sln` itself: MSBuild 18 no longer reads `Format Version 10.00` (11.00 and 12.00 load)               |
| `Workflow.Targets` without a stand-in | `MSB4019` (the .NET SDK has no such file), as expected                                                                          |
| With workaround H and the stand-ins   | **Green**: 4 assemblies in Baku's cache, 5.2 s (reference assemblies already downloaded), no error                              |
| Notes and warnings                    | `ShippingWorkflow.xoml : info BAKU007: XOML workflows not compiled: they need the WF compiler of .NET Framework.`; one `CS0649` |

The `CS0649` (`OrderWorkflow.discount` never assigned) is real and expected: only the rule set
writes that field, through reflection at run time. Visual Studio reports it too.

### What changed in the compile check

- **Old solutions**: a `.sln` below `Format Version 11.00` is not given to MSBuild; its projects
  are (`BakuProject` items), with `SolutionDir`, `SolutionPath`, `SolutionName`,
  `SolutionFileName` and `SolutionExt` as a solution build sets them. Projects skipped by the
  check are left out the same way.
- **Workaround H** (`crates/baku-core/src/dotnet/netfx/workflow.targets`):
  `MSBuildExtensionsPath` is not reserved and the workflow import comes after
  `Microsoft.CSharp.targets`, so `netfx.after.targets` (imported at the end of
  `Microsoft.Common.CurrentVersion.targets`) can point it at Baku's stand-ins **for the workflow
  projects only** (`MSBuildProjectFullPath` compared to the planned paths, through
  `$([MSBuild]::NormalizePath(…))`; nested quotes must be backticks in a condition, `MSB4090`
  otherwise). The only imports that would still read the property afterwards are the
  `ImportAfter` wildcards of `Microsoft.Common.targets` and of the language targets: they are
  imported first from the real folder, then switched off (`ImportByWildcardAfter…=false`).
  Nothing uses `$(MSBuildExtensionsPath)` while targets run.
- `$(MSBuildToolsPath)\Workflow.Targets` (Visual Studio 2010 and later): `MSBuildToolsPath` is
  reserved (`MSB4004` when a project sets it), so no stand-in is possible. An unconditional
  import skips the project with **`BAKU008`**; a conditional one loads and compiles.
- The stand-ins are empty; the note is a target of workaround H (`BeforeTargets="CoreCompile"`,
  one message per `.xoml` item of any item type, located on the file), so it also covers a XOML
  project whose import is conditional.

### `.xoml.cs`: compiled, not excluded

The code-beside is a partial class whose other half the WF compiler generates from the XOML
(the fields of the named activities, `InitializeComponent`). Choices:

| Option                    | Effect                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exclude it from `Compile` | The project compiles, but the class disappears: every `typeof(ShippingWorkflow)` of the host (`CreateWorkflow`) fails with `CS0246`, handlers unchecked |
| **Keep it (chosen)**      | The class exists with its base type, handlers and properties, all checked; a code-beside that uses a named activity (`this.packItems`) reports `CS1061` |
| Generate the missing half | W5's later option (parse the XOML, emit the fields): removes the last case; left to a later milestone, as the ADR says                                  |

Host code referencing the workflow types is in every WF3 application, while code-besides often
use only their own members (handlers receive the activity as `sender`). The corpus compiles
green with the code-beside kept; the limit is written in `BAKU007`'s translation and the help.

### Retargeting

The workspace host evaluates WF3 projects despite the missing `Workflow.Targets`
(`IgnoreMissingImports`); `v3.5` was already read as `net35` and written as `v4.8` / `v4.8.1`.
Added: `workflow: true` in `project/frameworks` and a note in the dialog (`System.Workflow.*`
is obsolete on .NET Framework 4.x, warnings only). The `v3.5` import of `Workflow.Targets` is
left as it is: Visual Studio 2010 rewrites it to `$(MSBuildToolsPath)\Workflow.Targets` when it
upgrades a project; Baku does not (a Windows build of the retargeted project needs the WF 3.5
targets installed, as before).

## 2. CoreWF 6.0.3

Throwaway console (scratch folder, not in the repository), `net10.0`, `PackageReference
UiPath.Workflow 6.0.3`. Restored with it: `UiPath.Workflow.Runtime` 6.0.3 (`System.Activities.dll`,
`System.Xaml.dll`), `Microsoft.CodeAnalysis.CSharp` / `.VisualBasic` / `.Scripting` 4.0.1,
`Microsoft.PowerFx.*` 0.2.1-preview, `Nito.AsyncEx.Tasks` 5.1.2, `Nito.Disposables` 2.2.1,
`ReflectionMagic` 4.1.0, `System.CodeDom` 6.0.0. No NuGet vulnerability warning. The package
targets `net6.0` (and `net6.0-windows7.0`); it runs on .NET 10.

| Check                                                                                    | Result                                                                                                                            |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `Sequence` + `If` + `While` + `Assign` + `Delay` (200 ms), C# lambdas, `WorkflowInvoker` | OK, 310 ms (cold, first workflow)                                                                                                 |
| `StateMachine`, two states, a `Transition` whose trigger is a bookmark                   | OK: idle on `OrderApproved`, `ResumeBookmark` → `Success`, final state entered, `Completed` (`Closed`)                            |
| Instance stores in the package                                                           | **None**: only the abstract `System.Activities.Runtime.DurableInstancing.InstanceStore` and the commands (`SaveWorkflowCommand`…) |
| A minimal `InstanceStore` (in memory, values serialised)                                 | OK: persisted on idle (one value, 3.8 KB), loaded into a new `WorkflowApplication`, bookmark resumed, completed                   |
| `net8.0`                                                                                 | Compiles; **not run**: no .NET 8 runtime on the machine                                                                           |

Findings:

- Activities built in C# need no expression compiler: `InArgument<T>(ctx => …)`,
  `LambdaValue<bool>` for a `Transition.Condition` (an `Activity<bool>`, not an argument), and
  `Variable<T>.Get(ctx)`. That is what WF-M3 should generate (ADR 0020: C#, not XAML).
- A bookmark is a small `NativeActivity<T>` (`CanInduceIdle = true`, `CreateBookmark`): the
  natural form of a WF3 `HandleExternalEventActivity`; the host's local service calls
  `WorkflowApplication.ResumeBookmark(name, data)`.
- The namespaces moved from .NET Framework: `InstanceStore` and its types are in
  `System.Activities.Runtime.DurableInstancing`, the workflow commands in
  `System.Activities.DurableInstancing`.
- Persistence: there is **no** `SqlWorkflowInstanceStore` (its resource strings are in the
  assembly, the type is not). A store must be written: `BeginTryCommand` / `EndTryCommand` for
  `CreateWorkflowOwnerCommand`, `SaveWorkflowCommand` (keep the values that are not
  `WriteOnly`), `LoadWorkflowCommand`, and the values must really be serialised (handing back the
  same objects fails in `ActivityInstanceMap.LoadActivityTree`). `DataContractSerializer` with
  `PreserveObjectReferences` and a `DataContractResolver` that writes type names (what
  `NetDataContractSerializer` did on .NET Framework) serialises the runtime state; a plain
  `DataContractSerializer` fails on `ActivityInstance`.
- The `Unloaded` callback was not raised in the spike after `PersistableIdleAction.Unload`,
  although the instance was saved and could be loaded elsewhere: the minimal store does not do
  the lock handshake a real one needs (owner, lock version, `InstanceHandle` release).

## What WF-M3 should do

- Generate activities in C# (lambdas, `LambdaValue`), one `NativeActivity` bookmark per WF3
  external event, and a host with `WorkflowApplication` (`Idle`, `PersistableIdle`,
  `Completed`, `OnUnhandledException`).
- Persistence is opt-in and generated, not referenced: an `InstanceStore` written in the user's
  new project (a file store by default, SQL behind an interface), with the serialiser above and
  the owner and lock handling the spike skipped, plus its tests; or a documented choice of a
  third-party store. The WF3 `SqlWorkflowPersistenceService` tables cannot be reused (W8).
- Pin `UiPath.Workflow` 6.0.3 and list its transitive packages (preview PowerFx, Roslyn 4.0.1)
  in the report: they come into the user's project.
- Check `net8.0` again on a machine with the .NET 8 runtime.

## Done in WF-M3

On 2026-11-07, same machine (.NET SDK 10.0.403, runtime 10.0.14 only).

- `Baku.Wf3 convert` with `target: "corewf"` generates the activities in C# as above (one
  `NativeActivity` bookmark per external event, local services as extensions), a host with
  `WorkflowApplication` and a `FileInstanceStore` (one XML file per instance).
- The store does the handshake the spike skipped: `CreateWorkflowOwnerCommand` binds an owner,
  `LoadWorkflowCommand` and the first `SaveWorkflowCommand` bind the lock with a new version
  (`BindAcquiredLock`), a later save checks it (`InstanceLockLostException`), `UnlockInstance`
  and `CompleteInstance` release it (the completed file is deleted), `DeleteWorkflowOwnerCommand`
  releases what the owner still holds. **`Unloaded` now fires** after
  `PersistableIdleAction.Unload`, and another `WorkflowApplication` (another host and store on the
  same folder) loads and resumes the instance; while it is loaded elsewhere, the load fails with
  `InstanceLockedException`.
- Type names: `XmlConvert.EncodeLocalName` of the full name (generic names hold backquotes and
  brackets) and the assembly's simple name; `XElement.CreateWriter` cannot take
  `DataContractSerializer`'s base64, so values go through a stream. The timer's due time is the
  write-only `TimerExpirationTime` value of `DurableTimerExtension`: the store keeps it, the host
  wakes an unloaded instance when its `Delay` is due (and after a restart, `WakeTimers`).
- `WorkflowApplication` refuses calls from its own event handlers (`ResumeBookmark` from `Idle`):
  the host yields first; reading `WorkflowApplication.Id` before `Load` makes `Load` throw.
- `UiPath.Workflow` and `UiPath.Workflow.Runtime` are **unlisted** on nuget.org (every version):
  they restore by exact version. `UiPath.Workflow` pins Roslyn 4.0.1 exactly, so Baku's tests use
  `UiPath.Workflow.Runtime` alone (the generated code needs only `System.Activities`).
- `net8.0`: the generated project builds for it; it still has **not run on a .NET 8 runtime**
  (none on the machine): the smoke run used `DOTNET_ROLL_FORWARD=Major` on 10.0.14, and Baku's
  tests (net8.0, rolled forward) run on 10.0.14 too.
- The store's own tests are Baku's (`CoreWfConversionTests`), not generated into the user's
  project.

## Not covered

- Running the WF3 originals (needs the .NET Framework on Windows; Baku never runs them).
- Visual Basic workflow projects (same detection and stand-ins, `.designer.vb`); none in the
  corpus.
- The `$(MSBuildToolsPath)\Workflow.Targets` form for real (covered by unit tests only).
