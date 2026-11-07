// Reads one project: its sources, the sources of the projects it references (for custom
// activities only), its referenced assemblies, then each workflow (code-only and XOML) with its
// `.rules` file. A file that cannot be read becomes a problem; the others are still read.
using System.Xml;

namespace Baku.Wf3;

internal static class Reader
{
    /// <summary>Referenced projects followed at most (transitively).</summary>
    private const int MaxReferencedProjects = 64;

    public static Wf3ReadResult Read(string projectPath) => ReadProject(projectPath).Result;

    /// <summary>The read result with what the converter needs besides the model: the parsed sources and the project.</summary>
    internal sealed record ProjectRead(Wf3ReadResult Result, Sources Sources, ProjectFile? Project);

    public static ProjectRead ReadProject(string projectPath)
    {
        var started = System.Diagnostics.Stopwatch.StartNew();
        var path = Path.GetFullPath(projectPath);
        var result = new Wf3ReadResult { Project = path };
        ProjectFile project;
        try
        {
            project = ProjectFile.Read(path);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or XmlException)
        {
            result.Problems.Add(new Wf3Problem(path, e.Message));
            result.DurationMs = started.ElapsedMilliseconds;
            return new ProjectRead(result, new Sources(), null);
        }
        if (project.IsVisualBasic)
            result.Problems.Add(new Wf3Problem(path, "Visual Basic workflows are not read yet."));

        var assemblies = new Assemblies();
        foreach (var hint in project.HintPaths)
            assemblies.Add(hint, result.Problems);
        // One index for type resolution: the project's classes, then those of the projects it
        // references (custom activities, base classes).
        var sources = new Sources();
        sources.Add(project.Compile, result.Problems);
        foreach (var referenced in ReferencedProjects(project, result.Problems))
        {
            sources.Add(referenced.Compile, result.Problems);
            foreach (var hint in referenced.HintPaths)
                assemblies.Add(hint, result.Problems);
        }
        var types = new Types(sources, assemblies);
        var ownFiles = new HashSet<string>(project.Compile, StringComparer.OrdinalIgnoreCase);
        var classes = sources.Classes.Where(c => c.Parts.Any(p => ownFiles.Contains(p.File))).ToList();

        // Code-only workflows (and composite activities built in the designer).
        foreach (var cls in classes.Where(c => c.Designer is not null && !c.Designer.Value.File.EndsWith(".xoml.cs", StringComparison.OrdinalIgnoreCase)))
        {
            var workflow = new CodeReader(types).Read(cls);
            AddRules(workflow, project, result.Problems);
            Analysis.Complete(workflow, types, cls);
            result.Workflows.Add(workflow);
        }

        // XOML workflows.
        foreach (var xoml in project.Xoml)
        {
            try
            {
                SourceClass? codeBeside = null;
                var workflow = new XomlReader(types).Read(xoml, project.RootNamespace, fullName =>
                {
                    codeBeside = classes.FirstOrDefault(c => c.FullName == fullName)
                        ?? classes.FirstOrDefault(c => c.Parts.Any(p => p.File.Equals(xoml + ".cs", StringComparison.OrdinalIgnoreCase)));
                    return codeBeside;
                });
                AddRules(workflow, project, result.Problems);
                Analysis.Complete(workflow, types, codeBeside);
                result.Workflows.Add(workflow);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or XmlException)
            {
                result.Problems.Add(new Wf3Problem(xoml, e.Message));
            }
        }

        result.CustomActivities.AddRange(types.Custom.Values.OrderBy(c => c.FullName, StringComparer.Ordinal));
        result.DurationMs = started.ElapsedMilliseconds;
        return new ProjectRead(result, sources, project);
    }

    /// <summary>The `.rules` file of a workflow: an item, or a file next to it, with its class's name.</summary>
    private static void AddRules(Wf3Workflow workflow, ProjectFile project, List<Wf3Problem> problems)
    {
        var file = project.Rules.FirstOrDefault(r => Path.GetFileNameWithoutExtension(r).Equals(workflow.Name, StringComparison.OrdinalIgnoreCase));
        if (file is null)
        {
            var next = Path.Combine(Path.GetDirectoryName(workflow.File)!, workflow.Name + ".rules");
            if (!File.Exists(next))
                return;
            file = next;
        }
        try
        {
            var (ruleSets, conditions) = RulesReader.Read(file);
            workflow.RulesFile = file;
            workflow.RuleSets.AddRange(ruleSets);
            workflow.Conditions.AddRange(conditions);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or XmlException)
        {
            problems.Add(new Wf3Problem(file, e.Message));
        }
    }

    private static List<ProjectFile> ReferencedProjects(ProjectFile project, List<Wf3Problem> problems)
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { project.Path };
        var queue = new Queue<string>(project.ProjectReferences);
        var found = new List<ProjectFile>();
        while (queue.Count > 0 && found.Count < MaxReferencedProjects)
        {
            var path = queue.Dequeue();
            if (!seen.Add(path))
                continue;
            if (!File.Exists(path))
            {
                problems.Add(new Wf3Problem(path, "The referenced project was not found."));
                continue;
            }
            try
            {
                var referenced = ProjectFile.Read(path);
                found.Add(referenced);
                foreach (var next in referenced.ProjectReferences)
                    queue.Enqueue(next);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or XmlException)
            {
                problems.Add(new Wf3Problem(path, e.Message));
            }
        }
        return found;
    }
}
