// The `.config` side of the host code (WF-M4): `connectionStrings` entries, the
// `workflowRuntime` sections (the default names and any `<section>` of type
// `WorkflowRuntimeSection`, WCF's `<workflowRuntime>` behaviour included) and their services; and
// the masking of connection strings shared with the C# side. Read with line information, never
// evaluated (no transforms, no `configSource`).
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace Baku.Wf3;

internal static partial class HostConfig
{
    public const string Mask = "••••••";

    /// <summary>
    /// The values of `Password` / `Pwd` / `User ID` / `UID` / `User` in a connection string, a
    /// source line or an XML line. The key must start the text or follow `;` or a quote, so C#
    /// such as `string pwd = …` is left alone.
    /// </summary>
    [GeneratedRegex("""(?<=(?:^|[;"'])\s*(?:password|pwd|user\s*id|uid|user)\s*=\s*)(?:'[^']*'|[^;"']*)""", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex Secret();

    [GeneratedRegex("""(?:^|;)\s*(?:initial\s+catalog|database)\s*=\s*(?<value>[^;]*)""", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex CatalogKey();

    /// <summary>A connection string, a line of C# or XML with its secrets replaced by <see cref="Mask"/>.</summary>
    public static string MaskSecrets(string text) =>
        Secret().Replace(text, m => m.Value.Trim().Length == 0 ? m.Value : Mask);

    /// <summary>The name a literal connection string goes by in `persistence`: `literal:` and its catalog.</summary>
    public static string LiteralName(string connectionString)
    {
        var match = CatalogKey().Match(connectionString);
        var catalog = match.Success ? match.Groups["value"].Value.Trim() : "";
        return catalog.Length == 0 ? "literal" : $"literal:{catalog}";
    }

    /// <summary>The named connection strings of the project's `.config` files (name, value).</summary>
    public static Dictionary<string, string> ConnectionStrings(IEnumerable<XDocument> documents)
    {
        var found = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var document in documents)
        {
            foreach (var add in document.Descendants().Where(e => e.Name.LocalName == "add" && e.Parent?.Name.LocalName == "connectionStrings"))
            {
                if (Attribute(add, "name") is { } name && Attribute(add, "connectionString") is { } value)
                    found.TryAdd(name, value);
            }
        }
        return found;
    }

    public static XDocument Load(string file) => XDocument.Load(file, LoadOptions.SetLineInfo);

    /// <summary>A section, or a service of one, found in a `.config` file.</summary>
    internal sealed record Entry(int Line, int Column, string Detail, string? ServiceType, string? ConnectionString);

    /// <summary>The `workflowRuntime` sections of a configuration file and their `<Services>` entries.</summary>
    public static List<Entry> Sections(XDocument document)
    {
        var names = new HashSet<string>(StringComparer.Ordinal) { "workflowRuntime", "WorkflowRuntime" };
        foreach (var section in document.Descendants().Where(e => e.Name.LocalName == "section"
                     && Attribute(e, "type")?.Contains("WorkflowRuntimeSection", StringComparison.Ordinal) == true))
        {
            if (Attribute(section, "name") is { } name)
                names.Add(name);
        }
        var entries = new List<Entry>();
        foreach (var element in document.Descendants().Where(e => names.Contains(e.Name.LocalName)
                     && !e.Ancestors().Any(a => a.Name.LocalName == "configSections")))
        {
            var (line, column) = Position(element);
            entries.Add(new Entry(line, column, element.Name.LocalName, null, null));
            var common = element.Elements().Where(e => e.Name.LocalName.Equals("CommonParameters", StringComparison.OrdinalIgnoreCase))
                .Elements().FirstOrDefault(e => e.Name.LocalName == "add"
                    && string.Equals(Attribute(e, "name"), "ConnectionString", StringComparison.OrdinalIgnoreCase));
            var commonConnection = common is null ? null : Attribute(common, "value");
            foreach (var add in element.Elements().Where(e => e.Name.LocalName.Equals("Services", StringComparison.OrdinalIgnoreCase))
                         .Elements().Where(e => e.Name.LocalName == "add"))
            {
                var type = TypeName(Attribute(add, "type") ?? "");
                if (type.Length == 0)
                    continue;
                (line, column) = Position(add);
                entries.Add(new Entry(line, column, type, Catalog.ShortName(type), Attribute(add, "connectionString") ?? commonConnection));
            }
        }
        return entries;
    }

    /// <summary>An assembly-qualified type name without its assembly (`T, Assembly, Version=…` → `T`).</summary>
    public static string TypeName(string qualified)
    {
        var depth = 0;
        for (var i = 0; i < qualified.Length; i++)
        {
            switch (qualified[i])
            {
                case '[':
                    depth++;
                    break;
                case ']':
                    depth--;
                    break;
                case ',' when depth == 0:
                    return qualified[..i].Trim();
            }
        }
        return qualified.Trim();
    }

    /// <summary>An attribute by name, ignoring case (configuration files are not consistent).</summary>
    private static string? Attribute(XElement element, string name) =>
        element.Attributes().FirstOrDefault(a => a.Name.LocalName.Equals(name, StringComparison.OrdinalIgnoreCase))?.Value;

    /// <summary>1-based line and column of the element's `&lt;`.</summary>
    private static (int Line, int Column) Position(XElement element)
    {
        IXmlLineInfo info = element;
        return info.HasLineInfo() ? (info.LineNumber, Math.Max(1, info.LinePosition - 1)) : (1, 1);
    }
}
