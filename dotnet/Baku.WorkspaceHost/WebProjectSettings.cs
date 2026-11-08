using System.Security;
using System.Text.RegularExpressions;
using Microsoft.Build.Construction;

namespace Baku.WorkspaceHost;

/// <summary>
/// The Web section of a legacy ASP.NET project (MVC 5, Web Forms, Web API 2): its IIS Express
/// address and server settings, which Visual Studio keeps in
/// <c>ProjectExtensions/VisualStudio/FlavorProperties/WebProjectProperties</c> rather than in
/// properties. Read and written as text, so that the rest of the block keeps its formatting.
/// </summary>
internal static partial class WebProjectSettings
{
    /// <summary>The web application flavour (<c>ProjectTypeGuids</c> and <c>FlavorProperties</c>).</summary>
    public const string FlavorGuid = "{349c5851-65df-11da-9384-00065b846f21}";

    /// <summary>Settings of <c>WebProjectProperties</c> the properties window shows.</summary>
    public static readonly IReadOnlySet<string> Names = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "IISUrl", "UseIIS", "DevelopmentServerPort", "AutoAssignPort", "DevelopmentServerVPath",
    };

    private const string Extension = "VisualStudio";
    private const string MsBuildNamespace = " xmlns=\"http://schemas.microsoft.com/developer/msbuild/2003\"";

    /// <summary>A setting of the project file (its value and line), or <c>null</c>.</summary>
    public static (string Value, int Line)? Read(string projectFile, string name)
    {
        // The file's text, for the line: the evaluation's XML keeps no whitespace.
        var text = File.ReadAllText(projectFile);
        var extensions = text.IndexOf("<ProjectExtensions", StringComparison.Ordinal);
        if (extensions < 0)
            return null;
        var properties = Properties(text[extensions..]);
        if (properties is null)
            return null;
        var match = Element(name).Match(properties.Value);
        if (!match.Success)
            return null;
        var at = extensions + properties.Index + match.Index;
        return (Unescape(match.Groups["value"].Value.Trim()), 1 + text[..at].Count(c => c == '\n'));
    }

    /// <summary>Sets a setting (removes it when <paramref name="value"/> is <c>null</c>).</summary>
    public static void Write(ProjectRootElement root, string name, string? value)
    {
        var extensions = root.Children.OfType<ProjectExtensionsElement>().FirstOrDefault();
        var inner = extensions?[Extension] ?? "";
        var properties = Properties(inner);
        string next;
        if (properties is not null)
        {
            var body = properties.Value;
            var element = Element(name).Match(body);
            string changed;
            if (element.Success)
            {
                changed = value is null
                    ? RemoveLine(body, element)
                    : body[..element.Groups["value"].Index] + Escape(value) + body[(element.Groups["value"].Index + element.Groups["value"].Length)..];
            }
            else if (value is null)
            {
                return;
            }
            else
            {
                // A new line, indented as the last one of the block.
                var indent = ElementStart().Matches(body) is { Count: > 0 } starts ? starts[^1].Groups[1].Value : "\n          ";
                var end = body.TrimEnd().Length;
                changed = body[..end] + indent + $"<{name}>{Escape(value)}</{name}>" + body[end..];
            }
            next = inner[..properties.Index] + changed + inner[(properties.Index + properties.Length)..];
        }
        else if (value is null)
        {
            return;
        }
        else
        {
            next = inner.TrimEnd() + $"""

      <FlavorProperties GUID="{FlavorGuid}">
        <WebProjectProperties>
          <{name}>{Escape(value)}</{name}>
        </WebProjectProperties>
      </FlavorProperties>
    """;
        }
        if (extensions is null)
        {
            extensions = root.CreateProjectExtensionsElement();
            root.AppendChild(extensions);
        }
        // The fragment is parsed in the project's namespace: the declaration MSBuild adds when it
        // reads the inner XML would otherwise be written on each element.
        extensions[Extension] = next.Replace(MsBuildNamespace, "", StringComparison.Ordinal);
    }

    /// <summary>The content of <c>WebProjectProperties</c> in the <c>VisualStudio</c> block.</summary>
    private static Group? Properties(string inner) =>
        PropertiesBlock().Match(inner) is { Success: true } match ? match.Groups["body"] : null;

    private static Regex Element(string name) =>
        new($@"<{Regex.Escape(name)}\s*>(?<value>[^<]*)</{Regex.Escape(name)}\s*>|<{Regex.Escape(name)}\s*/>", RegexOptions.IgnoreCase);

    private static string RemoveLine(string body, Match element)
    {
        var start = element.Index;
        while (start > 0 && body[start - 1] is ' ' or '\t')
            start--;
        if (start > 0 && body[start - 1] == '\n')
            start--;
        if (start > 0 && body[start - 1] == '\r')
            start--;
        return body[..start] + body[(element.Index + element.Length)..];
    }

    private static string Escape(string value) => SecurityElement.Escape(value);

    private static string Unescape(string value) => value
        .Replace("&lt;", "<").Replace("&gt;", ">").Replace("&quot;", "\"").Replace("&apos;", "'").Replace("&amp;", "&");

    [GeneratedRegex(@"<WebProjectProperties[^>]*>(?<body>.*?)</WebProjectProperties\s*>", RegexOptions.Singleline | RegexOptions.IgnoreCase)]
    private static partial Regex PropertiesBlock();

    [GeneratedRegex(@"(\r?\n[ \t]*)<[A-Za-z]")]
    private static partial Regex ElementStart();
}
