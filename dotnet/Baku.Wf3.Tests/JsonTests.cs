// The JSON shape of `src/lib/wf3/types.ts`: camelCase names, kebab-case enums, optional members
// omitted when absent, lists always written.
using System.Text.Json;

namespace Baku.Wf3.Tests;

public sealed class JsonTests
{
    private static readonly Lazy<JsonElement> Order = new(() =>
    {
        var result = Reader.Read(Path.Combine(CorpusTests.Corpus, "Contoso.Orders.Workflows", "Contoso.Orders.Workflows.csproj"));
        using var document = JsonDocument.Parse(Json.Serialize(result));
        return document.RootElement.Clone();
    });

    private static string[] Names(JsonElement element) => element.EnumerateObject().Select(p => p.Name).ToArray();

    private static JsonElement Workflow(string name) =>
        Order.Value.GetProperty("workflows").EnumerateArray().Single(w => w.GetProperty("name").GetString() == name);

    [Fact]
    public void Result_and_workflow_members()
    {
        Assert.Equal(["formatVersion", "project", "workflows", "customActivities", "problems", "durationMs"], Names(Order.Value));
        Assert.Equal(1, Order.Value.GetProperty("formatVersion").GetInt32());
        Assert.Equal(
            ["name", "fullName", "kind", "source", "file", "codeFile", "rulesFile", "root", "fields", "ruleSets", "conditions", "findings",
             "activityCount", "complexity", "recommended", "recommendedBecause"],
            Names(Workflow("OrderWorkflow")));
        // No rules file: `rulesFile` is left out, never `null`.
        Assert.DoesNotContain("rulesFile", Names(Workflow("ApprovalWorkflow")));
        var approval = Workflow("ApprovalWorkflow");
        Assert.Equal("state-machine", approval.GetProperty("kind").GetString());
        Assert.Equal("code", approval.GetProperty("source").GetString());
        Assert.Equal("corewf", approval.GetProperty("recommended").GetString());
        Assert.Equal(JsonValueKind.Array, approval.GetProperty("ruleSets").ValueKind);
    }

    [Fact]
    public void Activities_properties_fields_and_findings()
    {
        var order = Workflow("OrderWorkflow");
        var root = order.GetProperty("root");
        Assert.Equal(["name", "type", "fullType", "kind", "properties", "children", "location"], Names(root));
        Assert.Equal("sequential-workflow", root.GetProperty("kind").GetString());
        var checkSize = root.GetProperty("children").EnumerateArray().Single(a => a.GetProperty("name").GetString() == "checkSize");
        Assert.Equal("if-else", checkSize.GetProperty("kind").GetString());
        var branch = checkSize.GetProperty("children")[0];
        Assert.Equal("if-else-branch", branch.GetProperty("kind").GetString());
        var condition = branch.GetProperty("properties")[0];
        Assert.Equal(["name", "value", "kind"], Names(condition));
        Assert.Equal("rule-condition", condition.GetProperty("kind").GetString());
        Assert.Equal(["file", "line", "column"], Names(branch.GetProperty("location")));
        var field = order.GetProperty("fields")[0];
        Assert.Equal(["name", "type"], Names(field));
        var finding = order.GetProperty("findings")[0];
        Assert.Equal(["code", "severity", "activity", "detail"], Names(finding));
        Assert.Equal("local-service", finding.GetProperty("code").GetString());
        Assert.Equal("warning", finding.GetProperty("severity").GetString());
    }

    [Fact]
    public void Rules_and_custom_activities()
    {
        var ruleSet = Workflow("OrderWorkflow").GetProperty("ruleSets")[0];
        Assert.Equal(["name", "chaining", "rules"], Names(ruleSet));
        Assert.Equal("full", ruleSet.GetProperty("chaining").GetString());
        var rule = ruleSet.GetProperty("rules")[1];
        Assert.Equal(["name", "priority", "active", "reevaluation", "condition", "then", "else"], Names(rule));
        Assert.Equal("never", rule.GetProperty("reevaluation").GetString());
        Assert.Equal(["name", "expression"], Names(Workflow("OrderWorkflow").GetProperty("conditions")[0]));
        var custom = Order.Value.GetProperty("customActivities")[0];
        Assert.Equal(["fullName", "baseType", "file", "properties", "overridesExecute"], Names(custom));
        Assert.Equal(["name", "type", "dependencyProperty"], Names(custom.GetProperty("properties")[0]));
    }

    [Fact]
    public void Every_kind_is_a_value_of_the_contract()
    {
        // The `Wf3ActivityKind` union of src/lib/wf3/types.ts.
        var contract = File.ReadAllText(Path.Combine(CorpusTests.Corpus, "..", "..", "src", "lib", "wf3", "types.ts"));
        foreach (var kind in Enum.GetValues<Wf3ActivityKind>())
            Assert.Contains($"| '{Json.Kebab(kind)}'", contract, StringComparison.Ordinal);
        foreach (var code in Enum.GetValues<Wf3FindingCode>())
            Assert.Contains($"'{Json.Kebab(code)}'", contract, StringComparison.Ordinal);
        foreach (var kind in Enum.GetValues<Wf3PropertyKind>())
            Assert.Contains($"'{Json.Kebab(kind)}'", contract, StringComparison.Ordinal);
    }
}
