// A project file read as written (decision W3: no MSBuild evaluation): the items Baku.Wf3
// needs. Conditions are ignored (every item counts), properties are not expanded. SDK-style
// projects get the default `**/*.cs` compile glob (bin and obj left out) besides their items.
using System.Xml;
using System.Xml.Linq;

namespace Baku.Wf3;

internal sealed class ProjectFile
{
    public required string Path { get; init; }
    public string Directory => System.IO.Path.GetDirectoryName(Path)!;
    public bool IsVisualBasic => Path.EndsWith(".vbproj", StringComparison.OrdinalIgnoreCase);
    public string? RootNamespace { get; init; }
    /// <summary>Compiled source files (absolute), in the order of the project.</summary>
    public List<string> Compile { get; } = [];
    /// <summary>`.xoml` items of any item type (absolute).</summary>
    public List<string> Xoml { get; } = [];
    /// <summary>`.rules` items of any item type (absolute).</summary>
    public List<string> Rules { get; } = [];
    /// <summary>`.config` items of any item type, and `App.config` / `Web.config` next to the project (absolute).</summary>
    public List<string> Configs { get; } = [];
    /// <summary>`HintPath` of the `Reference` items (absolute).</summary>
    public List<string> HintPaths { get; } = [];
    /// <summary>Referenced projects (absolute).</summary>
    public List<string> ProjectReferences { get; } = [];

    public static ProjectFile Read(string path)
    {
        var document = XDocument.Load(path, LoadOptions.None);
        var root = document.Root ?? throw new XmlException("The project file has no root element.");
        var directory = System.IO.Path.GetDirectoryName(path)!;
        var project = new ProjectFile
        {
            Path = path,
            RootNamespace = root.Descendants().FirstOrDefault(e => e.Name.LocalName == "RootNamespace")?.Value.Trim(),
        };
        var sdkStyle = root.Attribute("Sdk") is not null || root.Elements().Any(e => e.Name.LocalName == "Sdk");
        var removed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var compile = new List<string>();
        foreach (var group in root.Elements().Where(e => e.Name.LocalName == "ItemGroup"))
        {
            foreach (var item in group.Elements())
            {
                var type = item.Name.LocalName;
                if (type == "Compile" && item.Attribute("Remove")?.Value is { } remove)
                {
                    foreach (var file in Expand(directory, remove))
                        removed.Add(file);
                }
                var include = item.Attribute("Include")?.Value;
                if (string.IsNullOrWhiteSpace(include))
                    continue;
                switch (type)
                {
                    case "Reference":
                        var hint = item.Elements().FirstOrDefault(e => e.Name.LocalName == "HintPath")?.Value.Trim();
                        if (!string.IsNullOrEmpty(hint))
                            project.HintPaths.Add(Absolute(directory, hint));
                        continue;
                    case "ProjectReference":
                        project.ProjectReferences.Add(Absolute(directory, include));
                        continue;
                }
                foreach (var file in Expand(directory, include))
                {
                    if (file.EndsWith(".xoml", StringComparison.OrdinalIgnoreCase))
                        project.Xoml.Add(file);
                    else if (file.EndsWith(".rules", StringComparison.OrdinalIgnoreCase))
                        project.Rules.Add(file);
                    else if (file.EndsWith(".config", StringComparison.OrdinalIgnoreCase))
                        project.Configs.Add(file);
                    else if (type == "Compile")
                        compile.Add(file);
                }
            }
        }
        if (sdkStyle)
            compile.InsertRange(0, DefaultCompile(directory, project.IsVisualBasic ? ".vb" : ".cs"));
        project.Compile.AddRange(compile.Where(f => !removed.Contains(f)).Distinct(StringComparer.OrdinalIgnoreCase));
        foreach (var name in (string[])["App.config", "Web.config"])
        {
            var file = System.IO.Path.Combine(directory, name);
            if (File.Exists(file) && !project.Configs.Contains(file, StringComparer.OrdinalIgnoreCase))
                project.Configs.Add(file);
        }
        return project;
    }

    /// <summary>A path of the project file (Windows separators, MSBuild escapes) made absolute.</summary>
    public static string Absolute(string directory, string written)
    {
        var path = Uri.UnescapeDataString(written.Trim()).Replace('\\', '/');
        if (System.IO.Path.DirectorySeparatorChar != '/')
            path = path.Replace('/', System.IO.Path.DirectorySeparatorChar);
        return System.IO.Path.GetFullPath(System.IO.Path.Combine(directory, path));
    }

    /// <summary>An `Include` (several paths separated by `;`, `*` and `**` wildcards) as files.</summary>
    private static IEnumerable<string> Expand(string directory, string include)
    {
        foreach (var part in include.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (part.Contains('$', StringComparison.Ordinal) || part.Contains('@', StringComparison.Ordinal))
                continue; // A property or an item list: not evaluated.
            if (!part.Contains('*', StringComparison.Ordinal) && !part.Contains('?', StringComparison.Ordinal))
            {
                yield return Absolute(directory, part);
                continue;
            }
            var written = part.Replace('\\', '/');
            var star = written.IndexOfAny(['*', '?']);
            var slash = written.LastIndexOf('/', star);
            var baseDirectory = slash < 0 ? directory : Absolute(directory, written[..slash]);
            var rest = slash < 0 ? written : written[(slash + 1)..];
            var recursive = rest.Contains("**", StringComparison.Ordinal);
            var pattern = rest[(rest.LastIndexOf('/') + 1)..];
            if (pattern == "**")
                pattern = "*";
            if (!System.IO.Directory.Exists(baseDirectory))
                continue;
            foreach (var file in System.IO.Directory.EnumerateFiles(baseDirectory, pattern,
                         recursive ? SearchOption.AllDirectories : SearchOption.TopDirectoryOnly))
            {
                if (!InBuildOutput(baseDirectory, file))
                    yield return file;
            }
        }
    }

    private static IEnumerable<string> DefaultCompile(string directory, string extension) =>
        System.IO.Directory.EnumerateFiles(directory, "*" + extension, SearchOption.AllDirectories)
            .Where(f => !InBuildOutput(directory, f))
            .Order(StringComparer.Ordinal);

    private static bool InBuildOutput(string directory, string file)
    {
        var relative = System.IO.Path.GetRelativePath(directory, file).Replace('\\', '/');
        return relative.StartsWith("bin/", StringComparison.OrdinalIgnoreCase)
            || relative.StartsWith("obj/", StringComparison.OrdinalIgnoreCase);
    }
}
