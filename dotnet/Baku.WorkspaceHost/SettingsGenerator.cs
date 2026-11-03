using System.Text;
using System.Xml;
using Baku.WorkspaceHost.Protocol;

namespace Baku.WorkspaceHost;

/// <summary>
/// <c>settings/generate</c> (issue #62): after a <c>.settings</c> file is saved, what Visual Studio's
/// settings designer does. The <c>App.config</c> (or <c>Web.config</c>) of the project gets the
/// <c>userSettings</c> / <c>applicationSettings</c> sections and the <c>connectionStrings</c> of the
/// settings, its other content and formatting kept; <c>Settings.Designer.cs</c> is written as
/// <c>SettingsSingleFileGenerator</c> / <c>PublicSettingsSingleFileGenerator</c> write it
/// (<c>ApplicationSettingsBase</c>), when the project names one of them.
/// </summary>
internal static class SettingsGenerator
{
    private const string SystemAssembly = ", System, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089";
    private const string ClientSection = "System.Configuration.ClientSettingsSection, System, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089";
    internal const string ConnectionString = "(Connection string)";
    internal const string WebServiceUrl = "(Web Service URL)";
    internal const string StringCollection = "System.Collections.Specialized.StringCollection";
    private static readonly string[] ConfigNames = ["App.config", "app.config", "Web.config", "web.config"];

    /// <summary>A setting of a <c>.settings</c> file.</summary>
    internal sealed record Setting(string Name, string Type, bool User, string Value, bool Roaming, string? Provider);

    /// <summary>A parsed <c>.settings</c> file.</summary>
    internal sealed record SettingsFile(string? Namespace, string? ClassName, IReadOnlyList<Setting> Settings);

    public static Task<GenerateResult> GenerateAsync(GenerateParams request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Path))
            throw new RpcException(RpcErrorCodes.InvalidParams, "missing path");
        return Task.Run(() => Generate(request), cancellationToken);
    }

    internal static GenerateResult Generate(GenerateParams request)
    {
        var path = Path.GetFullPath(request.Path);
        var root = request.Root is null ? Path.GetDirectoryName(path)! : Path.GetFullPath(request.Root);
        var project = ProjectFiles.Find(path, root);
        if (project is null)
            return new GenerateResult([], "no-project");
        var file = Read(path);
        ItemInfo? item = null;
        if (MsBuildLocation.EnsureRegistered() is not null)
            item = MsBuildItems.Read(project, path, "None");
        string? Meta(string name) =>
            item is not null && item.Metadata.TryGetValue(name, out var value) && !string.IsNullOrWhiteSpace(value) ? value.Trim() : null;

        var projectDirectory = Path.GetDirectoryName(project)!;
        var directory = Path.GetDirectoryName(path)!;
        var folders = Path.GetRelativePath(projectDirectory, directory)
            .Split(Path.DirectorySeparatorChar, StringSplitOptions.RemoveEmptyEntries)
            .Where(p => p != ".")
            .Select(ResxGenerator.NamespacePart);
        var rootNamespace = item?.RootNamespace ?? Path.GetFileNameWithoutExtension(project);
        var ns = Meta("CustomToolNamespace") ?? file.Namespace
            ?? string.Join('.', new[] { rootNamespace }.Concat(folders).Where(p => p.Length > 0));
        var className = file.ClassName ?? ResxGenerator.Identifier(Path.GetFileNameWithoutExtension(path));
        var written = new List<string>();

        var config = ConfigNames
            .Select(name => Path.Combine(projectDirectory, name))
            .FirstOrDefault(File.Exists);
        if (config is not null || file.Settings.Count > 0)
        {
            config ??= Path.Combine(projectDirectory, "App.config");
            var existing = File.Exists(config) ? File.ReadAllText(config) : null;
            var text = SyncConfig(existing, $"{ns}.{className}", file.Settings);
            if (ProjectFiles.WriteIfChanged(config, text, existing))
                written.Add(ProjectFiles.Relative(root, config));
        }

        var generator = Meta("Generator") ?? (item is null || !item.Found ? "SettingsSingleFileGenerator" : null);
        var isPublic = string.Equals(generator, "PublicSettingsSingleFileGenerator", StringComparison.OrdinalIgnoreCase);
        if (isPublic || string.Equals(generator, "SettingsSingleFileGenerator", StringComparison.OrdinalIgnoreCase))
        {
            if (!project.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase))
                return new GenerateResult(written, "unsupported-language");
            var output = Path.GetFullPath(Meta("LastGenOutput") is { } last
                ? Path.Combine(directory, last)
                : Path.Combine(directory, Path.GetFileNameWithoutExtension(path) + ".Designer.cs"));
            var existing = File.Exists(output) ? File.ReadAllText(output) : null;
            var code = Designer(file with { Namespace = ns, ClassName = className }, isPublic, existing);
            if (ProjectFiles.WriteIfChanged(output, code, existing))
                written.Add(ProjectFiles.Relative(root, output));
        }
        return new GenerateResult(written);
    }

    /// <summary>Reads a <c>.settings</c> file (the <c>(Default)</c> profile).</summary>
    internal static SettingsFile Read(string path)
    {
        var document = new XmlDocument { XmlResolver = null };
        document.Load(path);
        var root = document.DocumentElement!;
        var settings = new List<Setting>();
        foreach (var element in root.ChildNodes.OfType<XmlElement>().Where(e => e.LocalName == "Settings").SelectMany(e => e.ChildNodes.OfType<XmlElement>()))
        {
            if (element.LocalName != "Setting")
                continue;
            var value = element.ChildNodes.OfType<XmlElement>()
                .FirstOrDefault(e => e.LocalName == "Value" && (e.GetAttribute("Profile") is "" or "(Default)"));
            var design = element.ChildNodes.OfType<XmlElement>().FirstOrDefault(e => e.LocalName == "DesignTimeValue");
            string? provider = null;
            if (design is not null)
            {
                var start = design.InnerText.IndexOf("<ProviderName>", StringComparison.Ordinal);
                var end = design.InnerText.IndexOf("</ProviderName>", StringComparison.Ordinal);
                if (start >= 0 && end > start)
                    provider = design.InnerText[(start + "<ProviderName>".Length)..end];
            }
            settings.Add(new Setting(
                element.GetAttribute("Name"),
                element.GetAttribute("Type") is { Length: > 0 } type ? type : "System.String",
                element.GetAttribute("Scope") == "User",
                value?.InnerText ?? "",
                string.Equals(element.GetAttribute("Roaming"), "true", StringComparison.OrdinalIgnoreCase),
                provider));
        }
        string? Attribute(string name) => root.GetAttribute(name) is { Length: > 0 } v ? v : null;
        return new SettingsFile(Attribute("GeneratedClassNamespace"), Attribute("GeneratedClassName"), settings);
    }

    /// <summary>Type of a setting's property, as CodeDom writes it with global references.</summary>
    private static string PropertyType(string type) =>
        type is ConnectionString or WebServiceUrl ? "string" : ResxGenerator.CSharpType(type, global: true);

    /// <summary><c>Settings.Designer.cs</c>, as the settings designer's generator writes it.</summary>
    internal static string Designer(SettingsFile file, bool isPublic, string? existing = null)
    {
        var code = new CodeWriter(existing);
        var version = code.ExistingVersion("Microsoft.VisualStudio.Editors.SettingsDesigner.SettingsSingleFileGenerator") ?? "17.0.0.0";
        var cls = file.ClassName ?? "Settings";
        code.Header();
        var hasNamespace = !string.IsNullOrEmpty(file.Namespace);
        if (hasNamespace)
        {
            code.Line($"namespace {file.Namespace} {{");
            code.Indent++;
        }
        code.Blank();
        code.Blank();
        code.Line("[global::System.Runtime.CompilerServices.CompilerGeneratedAttribute()]");
        code.Line($"[global::System.CodeDom.Compiler.GeneratedCodeAttribute(\"Microsoft.VisualStudio.Editors.SettingsDesigner.SettingsSingleFileGenerator\", \"{version}\")]");
        code.Line($"{(isPublic ? "public" : "internal")} sealed partial class {cls} : global::System.Configuration.ApplicationSettingsBase {{");
        code.Indent++;
        code.Blank();
        code.Line($"private static {cls} defaultInstance = (({cls})(global::System.Configuration.ApplicationSettingsBase.Synchronized(new {cls}())));");
        code.Blank();
        code.Line($"public static {cls} Default {{");
        code.Indent++;
        code.Line("get {");
        code.Line("    return defaultInstance;");
        code.Line("}");
        code.Indent--;
        code.Line("}");
        foreach (var setting in file.Settings)
        {
            var type = PropertyType(setting.Type);
            code.Blank();
            code.Line(setting.User
                ? "[global::System.Configuration.UserScopedSettingAttribute()]"
                : "[global::System.Configuration.ApplicationScopedSettingAttribute()]");
            code.Line("[global::System.Diagnostics.DebuggerNonUserCodeAttribute()]");
            if (setting.Type == ConnectionString)
                code.Line("[global::System.Configuration.SpecialSettingAttribute(global::System.Configuration.SpecialSetting.ConnectionString)]");
            else if (setting.Type == WebServiceUrl)
                code.Line("[global::System.Configuration.SpecialSettingAttribute(global::System.Configuration.SpecialSetting.WebServiceUrl)]");
            code.Line($"[global::System.Configuration.DefaultSettingValueAttribute({CodeWriter.Quote(setting.Value, code.Indent)})]");
            if (setting.Roaming)
                code.Line("[global::System.Configuration.SettingsManageabilityAttribute(global::System.Configuration.SettingsManageability.Roaming)]");
            code.Line($"public {type} {setting.Name} {{");
            code.Indent++;
            code.Line("get {");
            code.Line($"    return (({type})(this[{CodeWriter.Quote(setting.Name, code.Indent + 1)}]));");
            code.Line("}");
            if (setting.User)
            {
                code.Line("set {");
                code.Line($"    this[{CodeWriter.Quote(setting.Name, code.Indent + 1)}] = value;");
                code.Line("}");
            }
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

    /// <summary>
    /// The configuration file with the sections of <paramref name="section"/> (<c>Namespace.Settings</c>) in
    /// sync with the settings, as Visual Studio writes them; the rest of the file is kept, new
    /// elements are indented like their neighbours.
    /// </summary>
    internal static string SyncConfig(string? text, string section, IReadOnlyList<Setting> settings)
    {
        var document = new XmlDocument { PreserveWhitespace = true, XmlResolver = null };
        document.LoadXml(text ?? "<?xml version=\"1.0\" encoding=\"utf-8\"?>\r\n<configuration>\r\n</configuration>\r\n");
        var newline = text is not null && !text.Contains("\r\n", StringComparison.Ordinal) ? "\n" : "\r\n";
        var configuration = document.DocumentElement!;
        var unit = IndentUnit(configuration);
        var user = settings.Where(s => s.User && s.Type != ConnectionString).ToList();
        var application = settings.Where(s => !s.User && s.Type != ConnectionString).ToList();
        var connections = settings.Where(s => s.Type == ConnectionString).ToList();

        // configSections first, with the section groups that are needed.
        var sections = Child(configuration, "configSections", unit, newline, first: true, create: user.Count + application.Count > 0);
        if (sections is not null)
        {
            SectionGroup(sections, "userSettings", "UserSettingsGroup", section, user.Count > 0, true, unit, newline);
            SectionGroup(sections, "applicationSettings", "ApplicationSettingsGroup", section, application.Count > 0, false, unit, newline);
        }
        // connectionStrings: the entries of this class (`Namespace.Settings.Name`).
        var strings = Child(configuration, "connectionStrings", unit, newline, create: connections.Count > 0);
        if (strings is not null)
        {
            var prefix = section + ".";
            var kept = new HashSet<string>(StringComparer.Ordinal);
            foreach (var add in strings.ChildNodes.OfType<XmlElement>().Where(e => e.Name == "add").ToList())
            {
                var name = add.GetAttribute("name");
                if (!name.StartsWith(prefix, StringComparison.Ordinal))
                    continue;
                var setting = connections.FirstOrDefault(s => prefix + s.Name == name);
                if (setting is null)
                    Remove(add);
                else
                {
                    add.SetAttribute("connectionString", setting.Value);
                    if (setting.Provider is not null)
                        add.SetAttribute("providerName", setting.Provider);
                    kept.Add(name);
                }
            }
            foreach (var setting in connections.Where(s => !kept.Contains(prefix + s.Name)))
            {
                var add = document.CreateElement("add");
                add.SetAttribute("name", prefix + setting.Name);
                add.SetAttribute("connectionString", setting.Value);
                add.SetAttribute("providerName", setting.Provider ?? "System.Data.SqlClient");
                Append(strings, add, unit, newline);
            }
            if (!strings.ChildNodes.OfType<XmlElement>().Any())
                Remove(strings);
        }
        Values(configuration, "userSettings", section, user, unit, newline);
        Values(configuration, "applicationSettings", section, application, unit, newline);
        if (sections is not null && !sections.ChildNodes.OfType<XmlElement>().Any())
            Remove(sections);

        using var writer = new StringWriterUtf8();
        using (var xml = XmlWriter.Create(writer, new XmlWriterSettings { Indent = false, NewLineHandling = NewLineHandling.None, OmitXmlDeclaration = document.FirstChild is not XmlDeclaration }))
            document.Save(xml);
        var output = writer.ToString();
        // XmlWriter writes the declaration without a line break when the file had one.
        if (document.FirstChild is XmlDeclaration && text is not null)
        {
            var declarationEnd = output.IndexOf("?>", StringComparison.Ordinal) + 2;
            var originalEnd = text.IndexOf("?>", StringComparison.Ordinal) + 2;
            output = text[..originalEnd] + output[declarationEnd..];
        }
        return output;
    }

    /// <summary>Indentation of one level in a file (from the first indented child), four spaces by default.</summary>
    private static string IndentUnit(XmlElement configuration)
    {
        foreach (var node in configuration.ChildNodes.OfType<XmlWhitespace>())
        {
            var value = node.Value ?? "";
            var line = value[(value.LastIndexOf('\n') + 1)..];
            if (line.Length > 0)
                return line;
        }
        return "    ";
    }

    private static int Depth(XmlNode node)
    {
        var depth = 0;
        for (var n = node.ParentNode; n is XmlElement; n = n.ParentNode)
            depth++;
        return depth;
    }

    private static string Indentation(XmlNode parent, string unit) => string.Concat(Enumerable.Repeat(unit, Depth(parent) + 1));

    /// <summary>Appends a child element on its own line, the closing tag of the parent on the next one.</summary>
    private static void Append(XmlElement parent, XmlElement child, string unit, string newline, bool first = false)
    {
        var document = parent.OwnerDocument;
        var indent = Indentation(parent, unit);
        var closing = string.Concat(Enumerable.Repeat(unit, Depth(parent)));
        if (first && parent.FirstChild is { } head)
        {
            parent.InsertBefore(document.CreateWhitespace(newline + indent), head);
            parent.InsertAfter(child, parent.FirstChild);
            return;
        }
        var last = parent.LastChild;
        if (last is XmlWhitespace ws)
        {
            // `…<last/>\n    </parent>`: the new line takes the place of the closing whitespace.
            parent.InsertBefore(document.CreateWhitespace(newline + indent), ws);
            parent.InsertBefore(child, ws);
            ws.Value = newline + closing;
        }
        else
        {
            parent.AppendChild(document.CreateWhitespace(newline + indent));
            parent.AppendChild(child);
            parent.AppendChild(document.CreateWhitespace(newline + closing));
        }
    }

    /// <summary>Removes an element with the whitespace before it.</summary>
    private static void Remove(XmlNode node)
    {
        if (node.PreviousSibling is XmlWhitespace ws)
            node.ParentNode!.RemoveChild(ws);
        node.ParentNode!.RemoveChild(node);
    }

    private static XmlElement? Child(XmlElement parent, string name, string unit, string newline, bool create, bool first = false)
    {
        var existing = parent.ChildNodes.OfType<XmlElement>().FirstOrDefault(e => e.Name == name);
        if (existing is not null || !create)
            return existing;
        var element = parent.OwnerDocument.CreateElement(name);
        Append(parent, element, unit, newline, first);
        return element;
    }

    private static void SectionGroup(XmlElement sections, string group, string groupType, string section, bool needed, bool user, string unit, string newline)
    {
        var element = sections.ChildNodes.OfType<XmlElement>().FirstOrDefault(e => e.Name == "sectionGroup" && e.GetAttribute("name") == group);
        var entry = element?.ChildNodes.OfType<XmlElement>().FirstOrDefault(e => e.Name == "section" && e.GetAttribute("name") == section);
        if (!needed)
        {
            if (entry is not null)
                Remove(entry);
            if (element is not null && !element.ChildNodes.OfType<XmlElement>().Any())
                Remove(element);
            return;
        }
        if (element is null)
        {
            element = sections.OwnerDocument.CreateElement("sectionGroup");
            element.SetAttribute("name", group);
            element.SetAttribute("type", "System.Configuration." + groupType + SystemAssembly);
            Append(sections, element, unit, newline);
        }
        if (entry is null)
        {
            entry = sections.OwnerDocument.CreateElement("section");
            entry.SetAttribute("name", section);
            entry.SetAttribute("type", ClientSection);
            if (user)
                entry.SetAttribute("allowExeDefinition", "MachineToLocalUser");
            entry.SetAttribute("requirePermission", "false");
            Append(element, entry, unit, newline);
        }
    }

    /// <summary>The <c>&lt;setting&gt;</c> elements of a section, in the order of the settings.</summary>
    private static void Values(XmlElement configuration, string group, string section, IReadOnlyList<Setting> settings, string unit, string newline)
    {
        var groupElement = Child(configuration, group, unit, newline, create: settings.Count > 0);
        if (groupElement is null)
            return;
        var sectionElement = Child(groupElement, section, unit, newline, create: settings.Count > 0);
        if (sectionElement is null)
            return;
        var existing = sectionElement.ChildNodes.OfType<XmlElement>().Where(e => e.Name == "setting").ToList();
        foreach (var element in existing.Where(e => settings.All(s => s.Name != e.GetAttribute("name"))))
            Remove(element);
        foreach (var setting in settings)
        {
            var element = existing.FirstOrDefault(e => e.GetAttribute("name") == setting.Name);
            var xml = setting.Type == StringCollection;
            if (element is null)
            {
                element = configuration.OwnerDocument.CreateElement("setting");
                element.SetAttribute("name", setting.Name);
                element.SetAttribute("serializeAs", xml ? "Xml" : "String");
                Append(sectionElement, element, unit, newline);
            }
            else
                element.SetAttribute("serializeAs", xml ? "Xml" : "String");
            var value = element.ChildNodes.OfType<XmlElement>().FirstOrDefault(e => e.Name == "value");
            if (value is null)
            {
                value = configuration.OwnerDocument.CreateElement("value");
                Append(element, value, unit, newline);
            }
            if (xml)
                SetXmlValue(value, setting.Value, unit, newline);
            else if (value.InnerText != setting.Value || value.ChildNodes.OfType<XmlElement>().Any())
                value.InnerText = setting.Value;
        }
        if (!sectionElement.ChildNodes.OfType<XmlElement>().Any())
        {
            Remove(sectionElement);
            if (!groupElement.ChildNodes.OfType<XmlElement>().Any())
                Remove(groupElement);
        }
    }

    /// <summary>A <c>StringCollection</c> value: its <c>ArrayOfString</c> element, unless the same items are there.</summary>
    private static void SetXmlValue(XmlElement value, string serialized, string unit, string newline)
    {
        var items = new List<string>();
        if (!string.IsNullOrWhiteSpace(serialized))
        {
            var parsed = new XmlDocument { XmlResolver = null };
            parsed.LoadXml(serialized);
            items.AddRange(parsed.DocumentElement!.ChildNodes.OfType<XmlElement>().Select(e => e.InnerText));
        }
        var current = value.ChildNodes.OfType<XmlElement>().FirstOrDefault(e => e.LocalName == "ArrayOfString");
        if (current is not null && current.ChildNodes.OfType<XmlElement>().Select(e => e.InnerText).SequenceEqual(items))
            return;
        value.RemoveAll();
        var array = value.OwnerDocument.CreateElement("ArrayOfString");
        array.SetAttribute("xmlns:xsi", "http://www.w3.org/2001/XMLSchema-instance");
        array.SetAttribute("xmlns:xsd", "http://www.w3.org/2001/XMLSchema");
        Append(value, array, unit, newline);
        foreach (var item in items)
        {
            var element = value.OwnerDocument.CreateElement("string");
            element.InnerText = item;
            Append(array, element, unit, newline);
        }
    }

    /// <summary>A string writer declaring UTF-8, as the configuration files are.</summary>
    private sealed class StringWriterUtf8 : StringWriter
    {
        public StringWriterUtf8() : base(System.Globalization.CultureInfo.InvariantCulture) { }

        public override Encoding Encoding => Encoding.UTF8;
    }
}
