namespace Baku.WorkspaceHost.Tests;

/// <summary>The C# editor's patterns checked by .NET itself (<c>regex/check</c>).</summary>
public class RegexCheckTests
{
    [Fact]
    public void Accepts_valid_patterns_and_locates_the_faults()
    {
        var results = RegexCheck.Check(new RegexCheckParams(
        [
            new RegexCheckItem(@"^(?<year>\d{4})-(?<open>\()[^()]*(?<close-open>\))$", ["IgnoreCase"]),
            new RegexCheckItem(@"^(\d+-[a-z]$", null),
            new RegexCheckItem(@"[z-a]", null),
            new RegexCheckItem(@"a\q", null),
            new RegexCheckItem(@"a", ["ECMAScript", "Singleline"]),
        ]));

        Assert.True(results[0].Ok);
        Assert.False(results[1].Ok);
        Assert.Equal("InsufficientClosingParentheses", results[1].Error);
        Assert.Equal(12, results[1].Offset);
        Assert.Equal("ReversedCharacterRange", results[2].Error);
        Assert.Equal("UnrecognizedEscape", results[3].Error);
        // Options that do not go together: refused without a position.
        Assert.False(results[4].Ok);
        Assert.Null(results[4].Offset);
    }
}
