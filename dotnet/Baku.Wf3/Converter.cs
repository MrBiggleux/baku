// `Baku.Wf3 convert` (ADR 0020, WF-M2 and WF-M3): the workflows of a WF3 project as plain C# or as
// CoreWF activities (decisions W1, W6 to W8) in a new SDK-style project. The project is read with
// the reader (same model), plus the parsed sources for the bodies of handlers and the types the
// workflows use. Nothing is written here: the result lists the files, the UI previews and writes
// them.
using System.Security;
using System.Text;

namespace Baku.Wf3;

/// <summary>What every part of one conversion shares.</summary>
internal sealed class ConversionContext
{
    public required Wf3ConvertOutput Output { get; init; }
    public required Reader.ProjectRead Read { get; init; }
    public required TypeIndex Index { get; init; }
    public required Types Types { get; init; }
    public required NamespaceStripper Stripper { get; init; }
    public required Wf3Target Target { get; init; }

    /// <summary>The CoreWF target (WF-M3): activities built in C#, a host, an instance store.</summary>
    public bool CoreWf => Target == Wf3Target.Corewf;

    /// <summary>CoreWF: the classes generated for custom activities, by full name of the WF3 type.</summary>
    public Dictionary<string, string> CustomActivities { get; } = new(StringComparer.Ordinal);

    /// <summary>Names of the classes generated (never copied from the sources).</summary>
    public HashSet<string> GeneratedTypes { get; } = new(StringComparer.Ordinal) { "WorkflowEvent" };

    /// <summary>Full names of source types never copied: the workflows themselves.</summary>
    public HashSet<string> ExcludedTypes { get; } = new(StringComparer.Ordinal);

    /// <summary>A workflow waits for local service events: `WorkflowEvent.cs` is generated.</summary>
    public bool UsesWorkflowEvent { get; set; }

    private readonly HashSet<string> fileNames = new(StringComparer.OrdinalIgnoreCase);

    public string Directory => Path.GetFullPath(Output.Directory);

    public string PathOf(string fileName) => Path.Combine(Directory, fileName);

    /// <summary>A file name not used yet by this conversion (`Name.cs`, `Name2.cs`…).</summary>
    public string FileName(string wanted)
    {
        var stem = Path.GetFileNameWithoutExtension(wanted);
        var extension = Path.GetExtension(wanted);
        var name = wanted;
        for (var i = 2; !fileNames.Add(name); i++)
            name = $"{stem}{i.ToString(System.Globalization.CultureInfo.InvariantCulture)}{extension}";
        return name;
    }

    /// <summary>First line of every generated file.</summary>
    public string Header(string originalFile) =>
        $"// Converted from {originalFile} by Baku (Windows Workflow Foundation 3 → {TargetName}).";

    /// <summary>The target as the headers name it.</summary>
    public string TargetName => CoreWf ? "CoreWF" : "C#";

    /// <summary>A `using` of the old code the new project keeps: not WF3, not implicit, not a namespace of the old projects.</summary>
    public bool KeepUsing(string name) =>
        !name.StartsWith("System.Workflow", StringComparison.Ordinal)
        && !CodeText.ImplicitUsings.Contains(name)
        && !Index.Namespaces.Contains(name);
}

internal static class Converter
{
    public static Wf3Conversion Convert(Wf3ConvertRequest request, out List<string> problems)
    {
        var started = System.Diagnostics.Stopwatch.StartNew();
        problems = [];
        var output = request.Output;
        var directory = Path.GetFullPath(output.Directory);
        var result = new Wf3Conversion
        {
            Target = request.Target,
            Project = new Wf3ProjectText(Path.Combine(directory, output.Name + ".csproj"), ProjectText(output, request.Target)),
        };

        var read = Reader.ReadProject(request.Project);
        problems.AddRange(read.Result.Problems.Select(p => $"{p.File}: {p.Message}"));
        var workflows = read.Result.Workflows;
        if (request.Workflows.Count > 0)
        {
            foreach (var missing in request.Workflows.Where(name => !workflows.Any(w => w.FullName == name)))
                problems.Add($"Workflow `{missing}` not found in {read.Result.Project}.");
            workflows = [.. workflows.Where(w => request.Workflows.Contains(w.FullName))];
        }

        var index = new TypeIndex(read.Sources);
        var context = new ConversionContext
        {
            Output = output,
            Read = read,
            Index = index,
            Types = new Types(read.Sources, new Assemblies()),
            Stripper = new NamespaceStripper(index.Namespaces),
            Target = request.Target,
        };
        foreach (var workflow in read.Result.Workflows)
        {
            context.ExcludedTypes.Add(workflow.FullName);
            context.GeneratedTypes.Add(workflow.Name);
        }
        foreach (var workflow in workflows)
        {
            context.GeneratedTypes.Add(workflow.Name + "Events");
            context.GeneratedTypes.Add(workflow.Name + (context.CoreWf ? "Data" : "State"));
            if (context.CoreWf)
                context.GeneratedTypes.Add(workflow.Name + "Host");
        }
        if (context.CoreWf)
            context.GeneratedTypes.UnionWith(CoreWfSupport.Types);

        var support = new SupportTypes(context);
        var converted = new List<(Wf3ConvertedWorkflow Workflow, List<Wf3GeneratedFile> Files)>();
        foreach (var workflow in workflows)
        {
            var (files, todos) = new WorkflowConverter(context, workflow).Convert();
            var cls = read.Sources.Find(workflow.FullName);
            var usings = cls?.Usings.ToList() ?? [];
            foreach (var file in files)
                support.Collect(file.Text, workflow.FullName, cls?.Namespace ?? "", usings);
            converted.Add((new Wf3ConvertedWorkflow
            {
                FullName = workflow.FullName,
                GeneratedName = $"{output.RootNamespace}.{workflow.Name}",
                Files = [.. files.Select(f => f.Path)],
                Todos = todos,
            }, files));
        }

        foreach (var (workflow, files) in converted)
        {
            result.Files.AddRange(files);
            workflow.Todos.AddRange(support.TodosOf(workflow.FullName));
            result.Workflows.Add(workflow);
        }
        result.Files.AddRange(support.Files);
        if (context.CoreWf)
        {
            // Shared by every workflow; the TODO of the store goes with the first one.
            foreach (var (fileName, text) in CoreWfSupport.Files(output.RootNamespace))
            {
                var path = context.PathOf(context.FileName(fileName));
                result.Files.Add(new Wf3GeneratedFile { Path = path, Text = text, Kind = Wf3FileKind.Support });
                if (result.Workflows.Count > 0)
                    result.Workflows[0].Todos.AddRange(CoreWfSupport.Todos(text, path));
            }
        }
        else if (context.UsesWorkflowEvent)
        {
            result.Files.Add(new Wf3GeneratedFile
            {
                Path = context.PathOf(context.FileName("WorkflowEvent.cs")),
                Text = WorkflowEventText(output.RootNamespace),
                Kind = Wf3FileKind.Support,
            });
        }
        result.DurationMs = started.ElapsedMilliseconds;
        return result;
    }

    /// <summary>The new SDK-style project: plain C# with no package, or CoreWF (decision W1).</summary>
    internal static string ProjectText(Wf3ConvertOutput output, Wf3Target target = Wf3Target.Csharp)
    {
        var text = new StringBuilder();
        text.Append("<Project Sdk=\"Microsoft.NET.Sdk\">\n\n");
        text.Append(target == Wf3Target.Corewf
            ? "  <!-- Workflows converted from Windows Workflow Foundation 3 by Baku: CoreWF, Windows Workflow Foundation 4 on .NET. -->\n"
            : "  <!-- Workflows converted from Windows Workflow Foundation 3 by Baku: plain C#, no workflow engine. -->\n");
        text.Append("  <PropertyGroup>\n");
        text.Append("    <TargetFramework>").Append(SecurityElement.Escape(output.TargetFramework)).Append("</TargetFramework>\n");
        text.Append("    <Nullable>enable</Nullable>\n");
        text.Append("    <ImplicitUsings>enable</ImplicitUsings>\n");
        text.Append("    <RootNamespace>").Append(SecurityElement.Escape(output.RootNamespace)).Append("</RootNamespace>\n");
        text.Append("  </PropertyGroup>\n\n");
        if (target == Wf3Target.Corewf)
        {
            text.Append("  <ItemGroup>\n");
            text.Append("    <!-- CoreWF (MIT). It brings Roslyn 4.0.1 and Power Fx 0.2.1-preview, its compilers of expressions written as\n");
            text.Append("         text (these workflows use C# lambdas instead), Nito.AsyncEx, ReflectionMagic and System.CodeDom. -->\n");
            text.Append("    <PackageReference Include=\"UiPath.Workflow\" Version=\"6.0.3\" />\n");
            text.Append("  </ItemGroup>\n\n");
        }
        text.Append("</Project>\n");
        return text.ToString();
    }

    /// <summary>The events a converted workflow waits for (`HandleExternalEventActivity`), shared by all.</summary>
    internal static string WorkflowEventText(string rootNamespace) => $$"""
        // Converted by Baku (Windows Workflow Foundation 3 → C#): replaces HandleExternalEventActivity.

        namespace {{rootNamespace}};

        /// <summary>
        /// An event a converted workflow waits for (it was a <c>HandleExternalEventActivity</c>): the host
        /// calls <see cref="Raise"/>, the workflow awaits <see cref="WaitAsync"/>. An event raised while
        /// nobody waits is kept for the next wait (WF3 refused it when no activity was listening).
        /// </summary>
        /// <typeparam name="T">The event's arguments.</typeparam>
        public sealed class WorkflowEvent<T>
        {
            private readonly object gate = new();
            private readonly List<TaskCompletionSource<T>> waiting = [];
            private readonly Queue<T> pending = new();

            /// <summary>Waits for the next event, or takes one raised before.</summary>
            public async Task<T> WaitAsync(CancellationToken cancellationToken = default)
            {
                TaskCompletionSource<T> source;
                lock (gate)
                {
                    if (pending.TryDequeue(out var raised))
                        return raised;
                    source = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
                    waiting.Add(source);
                }
                using (cancellationToken.Register(() =>
                {
                    lock (gate)
                        waiting.Remove(source);
                    source.TrySetCanceled(cancellationToken);
                }))
                {
                    return await source.Task.ConfigureAwait(false);
                }
            }

            /// <summary>Raises the event: ends the current waits, or keeps it for the next one.</summary>
            public void Raise(T args)
            {
                TaskCompletionSource<T>[] sources;
                lock (gate)
                {
                    if (waiting.Count == 0)
                    {
                        pending.Enqueue(args);
                        return;
                    }
                    sources = [.. waiting];
                    waiting.Clear();
                }
                foreach (var source in sources)
                    source.TrySetResult(args);
            }
        }

        """.Replace("\r\n", "\n", StringComparison.Ordinal);
}
