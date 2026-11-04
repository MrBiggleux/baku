using System.Runtime.CompilerServices;
using System.Security;
using System.Text;
using System.Xml;
using Baku.WorkspaceHost.Protocol;
using Microsoft.Build.Definition;
using Microsoft.Build.Evaluation;

namespace Baku.WorkspaceHost;

/// <summary>
/// <c>resx/generate</c> (issue #62): the <c>Designer.cs</c> of a <c>.resx</c>, as Visual Studio's
/// <c>ResXFileCodeGenerator</c> / <c>PublicResXFileCodeGenerator</c> (and MSBuild's
/// <c>StronglyTypedLanguage</c>) write it through <c>StronglyTypedResourceBuilder</c> and CodeDom:
/// namespace from <c>CustomToolNamespace</c>, else <c>RootNamespace</c> plus the folders; internal or
/// public class; <c>ResourceManager</c> named after the manifest resource; culture property; one
/// property per resource, sorted, with a value preview in its XML comment. The project file is
/// never written: <c>Generator</c> and <c>LastGenOutput</c> of a legacy project stay as they are.
/// </summary>
internal static class ResxGenerator
{
    public static Task<GenerateResult> GenerateAsync(GenerateParams request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Path))
            throw new RpcException(RpcErrorCodes.InvalidParams, "missing path");
        return Task.Run(() => Generate(request), cancellationToken);
    }

    internal static GenerateResult Generate(GenerateParams request)
    {
        var resx = Path.GetFullPath(request.Path);
        var root = request.Root is null ? Path.GetDirectoryName(resx)! : Path.GetFullPath(request.Root);
        var project = ProjectFiles.Find(resx, root);
        if (project is null)
            return new GenerateResult([], "no-project");
        if (!project.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase))
            return new GenerateResult([], "unsupported-language");
        if (MsBuildLocation.EnsureRegistered() is null)
            throw new RpcException(RpcErrorCodes.MsBuildUnavailable, MsBuildLocation.Error ?? "MSBuild not found");
        var item = MsBuildItems.Read(project, resx, "EmbeddedResource");
        var options = ResxOptions.From(item, project, resx);
        if (options is null)
            return new GenerateResult([], "no-generator");
        var output = options.OutputPath;
        var existing = File.Exists(output) ? File.ReadAllText(output) : null;
        var text = Write(ReadResources(resx), options, existing);
        if (!ProjectFiles.WriteIfChanged(output, text, existing))
            return new GenerateResult([]);
        return new GenerateResult([ProjectFiles.Relative(root, output)]);
    }

    /// <summary>A resource of the file, as the generator sees it.</summary>
    internal sealed record Resource(string Name, string? Type, string? MimeType, string Value);

    /// <summary>The <c>data</c> elements of a <c>.resx</c>, in file order.</summary>
    internal static List<Resource> ReadResources(string path)
    {
        var document = new XmlDocument { XmlResolver = null };
        using (var reader = XmlReader.Create(path, new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore }))
            document.Load(reader);
        var resources = new List<Resource>();
        foreach (XmlElement data in document.DocumentElement!.GetElementsByTagName("data"))
        {
            if (data.ParentNode != document.DocumentElement)
                continue;
            var name = data.GetAttribute("name");
            var value = data["value"]?.InnerText ?? "";
            resources.Add(new Resource(
                name,
                data.HasAttribute("type") ? data.GetAttribute("type") : null,
                data.HasAttribute("mimetype") ? data.GetAttribute("mimetype") : null,
                value));
        }
        return resources;
    }

    /// <summary>C# type names written as keywords by CodeDom.</summary>
    private static readonly Dictionary<string, string> Keywords = new(StringComparer.Ordinal)
    {
        ["System.String"] = "string",
        ["System.Object"] = "object",
        ["System.Boolean"] = "bool",
        ["System.Byte"] = "byte",
        ["System.SByte"] = "sbyte",
        ["System.Char"] = "char",
        ["System.Int16"] = "short",
        ["System.UInt16"] = "ushort",
        ["System.Int32"] = "int",
        ["System.UInt32"] = "uint",
        ["System.Int64"] = "long",
        ["System.UInt64"] = "ulong",
        ["System.Single"] = "float",
        ["System.Double"] = "double",
        ["System.Decimal"] = "decimal",
    };

    /// <summary>C# name of a .NET type name (<c>System.Byte[]</c> → <c>byte[]</c>).</summary>
    internal static string CSharpType(string type, bool global = false)
    {
        var array = type.EndsWith("[]", StringComparison.Ordinal);
        var element = array ? type[..^2] : type;
        var name = Keywords.TryGetValue(element, out var keyword)
            ? keyword
            : (global ? "global::" : "") + element.Replace('+', '.');
        return array ? name + "[]" : name;
    }

    private static readonly string[] StreamTypes = ["System.IO.MemoryStream", "System.IO.UnmanagedMemoryStream", "System.IO.Stream"];

    /// <summary>Type of the value of a resource; <c>null</c> for one the generator leaves out.</summary>
    internal static string? ValueType(Resource resource)
    {
        var type = resource.Type?.Split(',')[0].Trim();
        if (type == "System.Resources.ResXNullRef")
            return null;
        if (type == "System.Resources.ResXFileRef")
        {
            var parts = resource.Value.Split(';');
            return parts.Length > 1 ? parts[1].Split(',')[0].Trim() : "System.Byte[]";
        }
        if (string.IsNullOrEmpty(type))
            return resource.MimeType is null ? "System.String" : "System.Object";
        return type;
    }

    /// <summary>Characters <c>StronglyTypedResourceBuilder</c> replaces by <c>_</c> in a name.</summary>
    private static readonly char[] CharsToReplace =
        [' ', ' ', '.', ',', ';', '|', '~', '@', '#', '%', '^', '&', '*', '+', '-', '/', '\\', '<', '>', '?', '[', ']', '(', ')', '{', '}', '"', '\'', ':', '!'];

    private static readonly HashSet<string> CSharpKeywords = new(StringComparer.Ordinal)
    {
        "abstract", "as", "base", "bool", "break", "byte", "case", "catch", "char", "checked", "class", "const",
        "continue", "decimal", "default", "delegate", "do", "double", "else", "enum", "event", "explicit", "extern",
        "false", "finally", "fixed", "float", "for", "foreach", "goto", "if", "implicit", "in", "int", "interface",
        "internal", "is", "lock", "long", "namespace", "new", "null", "object", "operator", "out", "override",
        "params", "private", "protected", "public", "readonly", "ref", "return", "sbyte", "sealed", "short",
        "sizeof", "stackalloc", "static", "string", "struct", "switch", "this", "throw", "true", "try", "typeof",
        "uint", "ulong", "unchecked", "unsafe", "ushort", "using", "virtual", "void", "volatile", "while",
    };

    /// <summary>Identifier of a resource name (<c>Error.NotFound</c> → <c>Error_NotFound</c>), as the builder makes it.</summary>
    internal static string Identifier(string name)
    {
        var builder = new StringBuilder(name);
        foreach (var c in CharsToReplace)
            builder.Replace(c, '_');
        var id = builder.ToString();
        if (id.Length == 0 || !(char.IsLetter(id[0]) || id[0] == '_') || CSharpKeywords.Contains(id))
            id = "_" + id;
        return id;
    }

    /// <summary>Identifier of a namespace part (a folder): invalid characters as <c>_</c>.</summary>
    internal static string NamespacePart(string part)
    {
        var chars = part.Select(c => char.IsLetterOrDigit(c) || c == '_' ? c : '_').ToArray();
        var id = new string(chars);
        return id.Length > 0 && char.IsDigit(id[0]) ? "_" + id : id;
    }

    /// <summary>The generated file (the existing one gives the line breaks and tool version to keep).</summary>
    internal static string Write(IReadOnlyList<Resource> resources, ResxOptions options, string? existing = null)
    {
        var code = new CodeWriter(existing);
        var access = options.Public ? "public" : "internal";
        var cls = options.ClassName;
        var version = code.ExistingVersion("System.Resources.Tools.StronglyTypedResourceBuilder") ?? "17.0.0.0";
        code.Header();
        var hasNamespace = !string.IsNullOrEmpty(options.Namespace);
        if (hasNamespace)
        {
            code.Line($"namespace {options.Namespace} {{");
            code.Indent++;
        }
        code.Line("using System;");
        code.Blank();
        code.Blank();
        code.Line("/// <summary>");
        code.Line("///   A strongly-typed resource class, for looking up localized strings, etc.");
        code.Line("/// </summary>");
        code.Line("// This class was auto-generated by the StronglyTypedResourceBuilder");
        code.Line("// class via a tool like ResGen or Visual Studio.");
        code.Line("// To add or remove a member, edit your .ResX file then rerun ResGen");
        code.Line("// with the /str option, or rebuild your VS project.");
        code.Line($"[global::System.CodeDom.Compiler.GeneratedCodeAttribute(\"System.Resources.Tools.StronglyTypedResourceBuilder\", \"{version}\")]");
        code.Line("[global::System.Diagnostics.DebuggerNonUserCodeAttribute()]");
        code.Line("[global::System.Runtime.CompilerServices.CompilerGeneratedAttribute()]");
        code.Line($"{access} class {cls} {{");
        code.Indent++;
        code.Blank();
        code.Line("private static global::System.Resources.ResourceManager resourceMan;");
        code.Blank();
        code.Line("private static global::System.Globalization.CultureInfo resourceCulture;");
        code.Blank();
        code.Line("[global::System.Diagnostics.CodeAnalysis.SuppressMessageAttribute(\"Microsoft.Performance\", \"CA1811:AvoidUncalledPrivateCode\")]");
        code.Line($"internal {cls}() {{");
        code.Line("}");
        code.Blank();
        code.Line("/// <summary>");
        code.Line("///   Returns the cached ResourceManager instance used by this class.");
        code.Line("/// </summary>");
        code.Line("[global::System.ComponentModel.EditorBrowsableAttribute(global::System.ComponentModel.EditorBrowsableState.Advanced)]");
        code.Line($"{access} static global::System.Resources.ResourceManager ResourceManager {{");
        code.Indent++;
        code.Line("get {");
        code.Indent++;
        code.Line("if (object.ReferenceEquals(resourceMan, null)) {");
        code.Indent++;
        code.Line($"global::System.Resources.ResourceManager temp = new global::System.Resources.ResourceManager({CodeWriter.Quote(options.ResourceName, code.Indent)}, typeof({cls}).Assembly);");
        code.Line("resourceMan = temp;");
        code.Indent--;
        code.Line("}");
        code.Line("return resourceMan;");
        code.Indent--;
        code.Line("}");
        code.Indent--;
        code.Line("}");
        code.Blank();
        code.Line("/// <summary>");
        code.Line("///   Overrides the current thread's CurrentUICulture property for all");
        code.Line("///   resource lookups using this strongly typed resource class.");
        code.Line("/// </summary>");
        code.Line("[global::System.ComponentModel.EditorBrowsableAttribute(global::System.ComponentModel.EditorBrowsableState.Advanced)]");
        code.Line($"{access} static global::System.Globalization.CultureInfo Culture {{");
        code.Indent++;
        code.Line("get {");
        code.Line("    return resourceCulture;");
        code.Line("}");
        code.Line("set {");
        code.Line("    resourceCulture = value;");
        code.Line("}");
        code.Indent--;
        code.Line("}");

        // As the builder: names made valid, designer entries (`$this.…`, `>>…`) and names that
        // collide with the class's own members or with each other left out, sorted without case.
        var properties = new SortedList<string, (Resource Resource, string Type)>(StringComparer.InvariantCultureIgnoreCase);
        var taken = new HashSet<string>(StringComparer.InvariantCultureIgnoreCase) { "ResourceManager", "Culture", cls };
        foreach (var resource in resources)
        {
            if (resource.Name.StartsWith('$') || resource.Name.StartsWith(">>", StringComparison.Ordinal))
                continue;
            var type = ValueType(resource);
            if (type is null)
                continue;
            var id = Identifier(resource.Name);
            if (!taken.Add(id))
                continue;
            properties.Add(id, (resource, type));
        }
        foreach (var (id, (resource, type)) in properties)
        {
            code.Blank();
            var isString = type == "System.String";
            var isStream = StreamTypes.Contains(type);
            code.Line("/// <summary>");
            if (isString)
            {
                var preview = resource.Type?.StartsWith("System.Resources.ResXFileRef", StringComparison.Ordinal) == true
                    ? LinkedText(options.ResxDirectory, resource.Value)
                    : resource.Value;
                if (preview.Length > 512)
                    preview = preview[..512] + " [rest of string was truncated]";
                code.Comment($"  Looks up a localized string similar to {SecurityElement.Escape(preview)}.");
            }
            else if (isStream)
                code.Comment($"  Looks up a localized resource of type System.IO.UnmanagedMemoryStream similar to {type}.");
            else
                code.Comment($"  Looks up a localized resource of type {type}.");
            code.Line("/// </summary>");
            var propertyType = isStream ? "System.IO.UnmanagedMemoryStream" : CSharpType(type);
            code.Line($"{access} static {propertyType} {id} {{");
            code.Indent++;
            code.Line("get {");
            code.Indent++;
            var name = CodeWriter.Quote(resource.Name, code.Indent);
            if (isString)
                code.Line($"return ResourceManager.GetString({name}, resourceCulture);");
            else if (isStream)
                code.Line($"return ResourceManager.GetStream({name}, resourceCulture);");
            else
            {
                code.Line($"object obj = ResourceManager.GetObject({name}, resourceCulture);");
                code.Line($"return (({propertyType})(obj));");
            }
            code.Indent--;
            code.Line("}");
            code.Indent--;
            code.Line("}");
        }
        code.Indent--;
        code.Line("}");
        if (hasNamespace)
        {
            code.Indent--;
            code.Line("}");
        }
        return code.ToString();
    }

    /// <summary>Text of a linked text file (<c>path;System.String, …;encoding</c>), for the preview.</summary>
    private static string LinkedText(string directory, string value)
    {
        var parts = value.Split(';');
        try
        {
            var path = Path.Combine(directory, parts[0].Trim().Replace('\\', Path.DirectorySeparatorChar));
            var encoding = parts.Length > 2 ? Encoding.GetEncoding(parts[2].Trim()) : Encoding.Default;
            return File.ReadAllText(path, encoding);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return "";
        }
    }
}

/// <summary>How a <c>Designer.cs</c> is generated, from the project item's metadata.</summary>
internal sealed record ResxOptions(string Namespace, string ClassName, string ResourceName, bool Public, string OutputPath, string ResxDirectory)
{
    /// <summary><c>null</c> when the project generates no code for the file.</summary>
    public static ResxOptions? From(ItemInfo item, string project, string resx)
    {
        string? Meta(string name) => item.Metadata.TryGetValue(name, out var value) && !string.IsNullOrWhiteSpace(value) ? value.Trim() : null;
        var generator = Meta("Generator");
        var language = Meta("StronglyTypedLanguage");
        bool isPublic;
        if (string.Equals(generator, "ResXFileCodeGenerator", StringComparison.OrdinalIgnoreCase))
            isPublic = false;
        else if (string.Equals(generator, "PublicResXFileCodeGenerator", StringComparison.OrdinalIgnoreCase))
            isPublic = true;
        else if (language is not null)
        {
            if (!language.Equals("C#", StringComparison.OrdinalIgnoreCase) && !language.Equals("CSharp", StringComparison.OrdinalIgnoreCase))
                return null;
            isPublic = string.Equals(Meta("PublicClass"), "true", StringComparison.OrdinalIgnoreCase);
        }
        else
            return null;

        var directory = Path.GetDirectoryName(resx)!;
        var projectDirectory = Path.GetDirectoryName(project)!;
        var stem = Path.GetFileNameWithoutExtension(resx);
        var folders = Path.GetRelativePath(projectDirectory, directory)
            .Split(Path.DirectorySeparatorChar, StringSplitOptions.RemoveEmptyEntries)
            .Where(p => p != ".")
            .Select(ResxGenerator.NamespacePart);
        var defaultNamespace = string.Join('.', new[] { item.RootNamespace ?? "" }.Concat(folders).Where(p => p.Length > 0));
        var ns = Meta("CustomToolNamespace") ?? Meta("StronglyTypedNamespace") ?? defaultNamespace;
        var className = Meta("StronglyTypedClassName") ?? ResxGenerator.Identifier(stem);
        var manifest = Meta("LogicalName") ?? Meta("ManifestResourceName");
        var resourceName = manifest is not null
            ? (manifest.EndsWith(".resources", StringComparison.OrdinalIgnoreCase) ? manifest[..^".resources".Length] : manifest)
            : (defaultNamespace.Length > 0 ? defaultNamespace + "." : "") + stem;
        var output = Meta("LastGenOutput") is { } last
            ? Path.Combine(directory, last)
            : Meta("StronglyTypedFileName") is { } file
                ? Path.Combine(projectDirectory, file)
                : Path.Combine(directory, stem + ".Designer.cs");
        return new ResxOptions(ns, className, resourceName, isPublic, Path.GetFullPath(output), directory);
    }
}

/// <summary>An item of a project after evaluation: its metadata and the project's <c>RootNamespace</c>.</summary>
internal sealed record ItemInfo(IReadOnlyDictionary<string, string> Metadata, string? RootNamespace, bool Found);

/// <summary>Project files around a file of the workspace.</summary>
internal static class ProjectFiles
{
    /// <summary>The nearest project file (<c>.csproj</c>, <c>.vbproj</c>, <c>.fsproj</c>) from the folder of
    /// <paramref name="file"/> up to <paramref name="root"/>.</summary>
    public static string? Find(string file, string root)
    {
        var fullRoot = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar);
        for (var dir = Path.GetDirectoryName(Path.GetFullPath(file)); dir is not null; dir = Path.GetDirectoryName(dir))
        {
            var project = Directory.EnumerateFiles(dir, "*.*proj")
                .Where(p => p.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase)
                    || p.EndsWith(".vbproj", StringComparison.OrdinalIgnoreCase)
                    || p.EndsWith(".fsproj", StringComparison.OrdinalIgnoreCase))
                .Order(StringComparer.OrdinalIgnoreCase)
                .FirstOrDefault();
            if (project is not null)
                return project;
            if (string.Equals(dir.TrimEnd(Path.DirectorySeparatorChar), fullRoot, OperatingSystem.IsLinux() ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase))
                break;
        }
        return null;
    }

    public static string Relative(string root, string path) => SolutionLoader.Normalize(Path.GetRelativePath(root, path));

    /// <summary>Writes a generated file when its text changed (UTF-8 with a BOM, as Visual Studio, or as it was).</summary>
    public static bool WriteIfChanged(string path, string text, string? existing)
    {
        if (existing == text)
            return false;
        var bom = true;
        if (existing is not null)
        {
            Span<byte> head = stackalloc byte[3];
            using var stream = File.OpenRead(path);
            bom = stream.Read(head) == 3 && head[0] == 0xEF && head[1] == 0xBB && head[2] == 0xBF;
        }
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, text, new UTF8Encoding(bom));
        return true;
    }
}

/// <summary>The only class of the generators touching MSBuild types (see <see cref="MsBuildLocation"/>).</summary>
internal static class MsBuildItems
{
    [MethodImpl(MethodImplOptions.NoInlining)]
    public static ItemInfo Read(string projectPath, string file, string itemType)
    {
        using var collection = new ProjectCollection();
        try
        {
            var project = Project.FromFile(projectPath, new ProjectOptions
            {
                ProjectCollection = collection,
                LoadSettings = ProjectLoadSettings.IgnoreMissingImports | ProjectLoadSettings.IgnoreInvalidImports | ProjectLoadSettings.IgnoreEmptyImports,
            });
            var rootNamespace = project.GetPropertyValue("RootNamespace");
            var comparison = OperatingSystem.IsLinux() ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase;
            var full = Path.GetFullPath(file);
            foreach (var item in project.GetItems(itemType).Concat(itemType == "EmbeddedResource" ? [] : project.GetItems("Content")))
            {
                var path = Path.GetFullPath(Path.Combine(project.DirectoryPath, item.EvaluatedInclude.Replace('\\', Path.DirectorySeparatorChar)));
                if (!string.Equals(path, full, comparison))
                    continue;
                var metadata = item.Metadata.ToDictionary(m => m.Name, m => m.EvaluatedValue, StringComparer.OrdinalIgnoreCase);
                return new ItemInfo(metadata, rootNamespace.Length > 0 ? rootNamespace : null, true);
            }
            return new ItemInfo(new Dictionary<string, string>(), rootNamespace.Length > 0 ? rootNamespace : null, false);
        }
        finally
        {
            collection.UnloadAllProjects();
        }
    }
}

/// <summary>
/// Text as CodeDom's C# generator writes it: four spaces per level, whitespace-only lines with
/// the indentation, comments continued with <c>///</c>, strings split every 80 characters.
/// </summary>
internal sealed class CodeWriter(string? existing)
{
    private readonly StringBuilder _text = new();
    private readonly string _newLine = existing is not null && !existing.Contains("\r\n", StringComparison.Ordinal) && existing.Contains('\n', StringComparison.Ordinal) ? "\n" : "\r\n";

    public int Indent { get; set; }

    private string Tabs => new(' ', Indent * 4);

    /// <summary>Version of the tool written in the existing file's <c>GeneratedCodeAttribute</c>.</summary>
    public string? ExistingVersion(string tool)
    {
        if (existing is null)
            return null;
        var marker = $"\"{tool}\", \"";
        var at = existing.IndexOf(marker, StringComparison.Ordinal);
        if (at < 0)
            return null;
        var start = at + marker.Length;
        var end = existing.IndexOf('"', start);
        return end > start ? existing[start..end] : null;
    }

    public void Header()
    {
        var runtime = "4.0.30319.42000";
        if (existing is not null)
        {
            const string Marker = "Runtime Version:";
            var at = existing.IndexOf(Marker, StringComparison.Ordinal);
            if (at >= 0)
            {
                var end = existing.IndexOfAny(['\r', '\n'], at);
                runtime = existing[(at + Marker.Length)..(end < 0 ? existing.Length : end)].Trim();
            }
        }
        Raw("//------------------------------------------------------------------------------");
        Raw("// <auto-generated>");
        Raw("//     This code was generated by a tool.");
        Raw($"//     Runtime Version:{runtime}");
        Raw("//");
        Raw("//     Changes to this file may cause incorrect behavior and will be lost if");
        Raw("//     the code is regenerated.");
        Raw("// </auto-generated>");
        Raw("//------------------------------------------------------------------------------");
        Raw("");
    }

    private void Raw(string line) => _text.Append(line).Append(_newLine);

    public void Line(string line) => Raw(Tabs + line);

    /// <summary>A line with the indentation only, as CodeDom writes between members.</summary>
    public void Blank() => Raw(Tabs);

    /// <summary>A doc comment line: a line break in the text continues it with <c>///</c> (no space).</summary>
    public void Comment(string text)
    {
        var line = new StringBuilder(Tabs).Append("/// ");
        for (var i = 0; i < text.Length; i++)
        {
            var c = text[i];
            if (c == '\0')
                continue;
            line.Append(c);
            if (c == '\r')
            {
                if (i < text.Length - 1 && text[i + 1] == '\n')
                {
                    line.Append('\n');
                    i++;
                }
                line.Append(Tabs).Append("///");
            }
            else if (c == '\n')
                line.Append(Tabs).Append("///");
            else if (c is '\u2028' or '\u2029' or '\u0085')
                line.Append("///");
        }
        _text.Append(line).Append(_newLine);
    }

    /// <summary>A C# string literal as CodeDom quotes it (C style, split every 80 characters; verbatim from 256 to 1500).</summary>
    public static string Quote(string value, int indent)
    {
        if (value.Length >= 256 && value.Length <= 1500 && !value.Contains('\0', StringComparison.Ordinal))
            return "@\"" + value.Replace("\"", "\"\"", StringComparison.Ordinal) + "\"";
        var b = new StringBuilder(value.Length + 5).Append('"');
        for (var i = 0; i < value.Length; i++)
        {
            switch (value[i])
            {
                case '\r': b.Append("\\r"); break;
                case '\t': b.Append("\\t"); break;
                case '"': b.Append("\\\""); break;
                case '\'': b.Append("\\'"); break;
                case '\\': b.Append("\\\\"); break;
                case '\0': b.Append("\\0"); break;
                case '\n': b.Append("\\n"); break;
                case '\u2028': b.Append("\\u2028"); break;
                case '\u2029': b.Append("\\u2029"); break;
                default: b.Append(value[i]); break;
            }
            if (i > 0 && i % 80 == 0)
            {
                if (char.IsHighSurrogate(value[i]) && i < value.Length - 1 && char.IsLowSurrogate(value[i + 1]))
                    b.Append(value[++i]);
                b.Append("\" +").Append("\r\n").Append(new string(' ', (indent + 1) * 4)).Append('"');
            }
        }
        return b.Append('"').ToString();
    }

    public override string ToString() => _text.ToString().Replace("\r\n", _newLine, StringComparison.Ordinal);
}

/// <summary>Parameters of <c>resx/generate</c> and <c>settings/generate</c>.</summary>
/// <param name="Path">The <c>.resx</c> or <c>.settings</c> file, absolute.</param>
/// <param name="Root">Workspace root: projects are looked for up to it; written paths relative to it.</param>
internal sealed record GenerateParams(string Path, string? Root = null);

/// <summary>Files written (relative to the root, <c>/</c> separators); <c>reason</c> when none was generated.</summary>
internal sealed record GenerateResult(IReadOnlyList<string> Written, string? Reason = null);
