using System.Text.RegularExpressions;

namespace Baku.WorkspaceHost;

/// <summary>
/// The patterns of the C# editor checked by .NET itself (<c>regex/check</c>): the editor's own
/// parser explains and underlines, this one is the reference for what <c>new Regex</c> refuses
/// (position and code of <see cref="RegexParseException"/>). No MSBuild involved.
/// </summary>
internal static class RegexCheck
{
    public static RegexCheckResult[] Check(RegexCheckParams request) =>
        (request.Patterns ?? []).Select(Check).ToArray();

    private static RegexCheckResult Check(RegexCheckItem item)
    {
        var options = RegexOptions.None;
        foreach (var name in item.Options ?? [])
            if (Enum.TryParse<RegexOptions>(name, ignoreCase: false, out var option))
                options |= option;
        try
        {
            _ = new Regex(item.Pattern ?? "", options, TimeSpan.FromSeconds(1));
            return new RegexCheckResult(true, null, null, null);
        }
        catch (RegexParseException e)
        {
            return new RegexCheckResult(false, e.Offset, e.Error.ToString(), e.Message);
        }
        catch (ArgumentException e)
        {
            // Options that do not go together (ECMAScript with Singleline…).
            return new RegexCheckResult(false, null, null, e.Message);
        }
    }
}

internal sealed record RegexCheckItem(string? Pattern, string[]? Options);

internal sealed record RegexCheckParams(RegexCheckItem[]? Patterns);

/// <summary>Accepted, or the offset (where .NET stopped), its error code and message.</summary>
internal sealed record RegexCheckResult(bool Ok, int? Offset, string? Error, string? Message);
