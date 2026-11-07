// The CodeDOM → C# printer and the rules reader on inline `.rules` XML.
using System.Xml.Linq;

namespace Baku.Wf3.Tests;

public sealed class RulesTests
{
    private const string CodeDom = "clr-namespace:System.CodeDom;Assembly=System, Version=2.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089";
    private const string Sys = "clr-namespace:System;Assembly=mscorlib, Version=2.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089";

    /// <summary>A CodeDOM fragment with the `c:` (System.CodeDom) and `s:` (System) prefixes.</summary>
    private static XElement Parse(string xml) =>
        XElement.Parse($"<Root xmlns=\"{XomlReader.WorkflowNamespace}\" xmlns:c=\"{CodeDom}\" xmlns:s=\"{Sys}\">{xml}</Root>").Elements().Single();

    private static string Field(string name) =>
        $"<c:CodeFieldReferenceExpression FieldName=\"{name}\"><c:CodeFieldReferenceExpression.TargetObject><c:CodeThisReferenceExpression /></c:CodeFieldReferenceExpression.TargetObject></c:CodeFieldReferenceExpression>";

    private static string Property(string name, string target) =>
        $"<c:CodePropertyReferenceExpression PropertyName=\"{name}\"><c:CodePropertyReferenceExpression.TargetObject>{target}</c:CodePropertyReferenceExpression.TargetObject></c:CodePropertyReferenceExpression>";

    private static string Primitive(string type, string value) =>
        $"<c:CodePrimitiveExpression><c:CodePrimitiveExpression.Value><s:{type}>{value}</s:{type}></c:CodePrimitiveExpression.Value></c:CodePrimitiveExpression>";

    private static string Binary(string op, string left, string right) =>
        $"<c:CodeBinaryOperatorExpression Operator=\"{op}\"><c:CodeBinaryOperatorExpression.Left>{left}</c:CodeBinaryOperatorExpression.Left><c:CodeBinaryOperatorExpression.Right>{right}</c:CodeBinaryOperatorExpression.Right></c:CodeBinaryOperatorExpression>";

    private static string Print(string xml) => CodeDomPrinter.Expression(Parse(xml));

    [Theory]
    [InlineData("Decimal", "1000", "1000m")]
    [InlineData("Decimal", "12.50", "12.50m")]
    [InlineData("Double", "0.05", "0.05")]
    [InlineData("Double", "2", "2.0")]
    [InlineData("Single", "1.5", "1.5f")]
    [InlineData("Int32", "-3", "-3")]
    [InlineData("Int64", "7", "7L")]
    [InlineData("Boolean", "True", "true")]
    [InlineData("Boolean", "false", "false")]
    [InlineData("String", "say \"hi\"\n", "\"say \\\"hi\\\"\\n\"")]
    [InlineData("Char", "x", "'x'")]
    public void Primitives(string type, string value, string expected) =>
        Assert.Equal(expected, Print(Primitive(type, value)));

    [Fact]
    public void Null_primitive() => Assert.Equal("null", Print("<c:CodePrimitiveExpression />"));

    [Fact]
    public void Member_access_on_a_property_chain() =>
        Assert.Equal("this.Order.Total > 1000m",
            Print(Binary("GreaterThan", Property("Total", Property("Order", "<c:CodeThisReferenceExpression />")), Primitive("Decimal", "1000"))));

    [Fact]
    public void Precedence_adds_only_the_needed_parentheses()
    {
        var sum = Binary("Add", Field("a"), Field("b"));
        Assert.Equal("(this.a + this.b) * 2", Print(Binary("Multiply", sum, Primitive("Int32", "2"))));
        Assert.Equal("this.a + this.b + 2", Print(Binary("Add", sum, Primitive("Int32", "2"))));
        Assert.Equal("2 - (this.a + this.b)", Print(Binary("Subtract", Primitive("Int32", "2"), sum)));
        var comparison = Binary("LessThan", Field("a"), Field("b"));
        Assert.Equal("this.a < this.b && this.ok == true || this.done",
            Print(Binary("BooleanOr", Binary("BooleanAnd", comparison, Binary("ValueEquality", Field("ok"), Primitive("Boolean", "True"))), Field("done"))));
    }

    [Fact]
    public void Method_calls_types_casts_and_indexers()
    {
        var call = "<c:CodeMethodInvokeExpression><c:CodeMethodInvokeExpression.Method><c:CodeMethodReferenceExpression MethodName=\"IsNullOrEmpty\">"
            + "<c:CodeMethodReferenceExpression.TargetObject><c:CodeTypeReferenceExpression Type=\"System.String, mscorlib, Version=2.0.0.0\" /></c:CodeMethodReferenceExpression.TargetObject>"
            + $"</c:CodeMethodReferenceExpression></c:CodeMethodInvokeExpression.Method><c:CodeMethodInvokeExpression.Parameters>{Field("name")}</c:CodeMethodInvokeExpression.Parameters></c:CodeMethodInvokeExpression>";
        Assert.Equal("string.IsNullOrEmpty(this.name)", Print(call));
        var cast = $"<c:CodeCastExpression TargetType=\"System.Int32, mscorlib\"><c:CodeCastExpression.Expression>{Binary("Multiply", Field("total"), Primitive("Double", "0.5"))}</c:CodeCastExpression.Expression></c:CodeCastExpression>";
        Assert.Equal("(int)(this.total * 0.5)", Print(cast));
        var indexer = $"<c:CodeIndexerExpression><c:CodeIndexerExpression.TargetObject>{Field("items")}</c:CodeIndexerExpression.TargetObject><c:CodeIndexerExpression.Indices>{Primitive("Int32", "0")}</c:CodeIndexerExpression.Indices></c:CodeIndexerExpression>";
        Assert.Equal("this.items[0]", Print(indexer));
        Assert.Equal("typeof(System.Collections.Generic.List<int>)",
            Print("<c:CodeTypeOfExpression Type=\"System.Collections.Generic.List`1[[System.Int32, mscorlib, Version=2.0.0.0]], mscorlib\" />"));
    }

    [Fact]
    public void Unknown_nodes_are_reported_in_a_comment() =>
        Assert.Equal("/* unsupported: CodeSnippetExpression */ == 1",
            Print(Binary("ValueEquality", "<c:CodeSnippetExpression Value=\"x\" />", Primitive("Int32", "1"))));

    [Fact]
    public void Actions()
    {
        Assert.Equal("Halt();", CodeDomPrinter.Action(Parse("<RuleHaltAction />")));
        Assert.Equal("Update(\"this/discount\");", CodeDomPrinter.Action(Parse("<RuleUpdateAction Path=\"this/discount\" />")));
        var assign = $"<RuleStatementAction><RuleStatementAction.CodeDomStatement><c:CodeAssignStatement><c:CodeAssignStatement.Left>{Field("status")}</c:CodeAssignStatement.Left>"
            + $"<c:CodeAssignStatement.Right>{Primitive("String", "Gold")}</c:CodeAssignStatement.Right></c:CodeAssignStatement></RuleStatementAction.CodeDomStatement></RuleStatementAction>";
        Assert.Equal("this.status = \"Gold\";", CodeDomPrinter.Action(Parse(assign)));
    }

    private static string Rule(string name, string condition, string writes, int priority = 0) =>
        $"<Rule Name=\"{name}\" Priority=\"{priority}\" ReevaluationBehavior=\"Always\" Active=\"True\"><Rule.ThenActions>"
        + $"<RuleStatementAction><RuleStatementAction.CodeDomStatement><c:CodeAssignStatement><c:CodeAssignStatement.Left>{Field(writes)}</c:CodeAssignStatement.Left>"
        + $"<c:CodeAssignStatement.Right>{Primitive("Int32", "1")}</c:CodeAssignStatement.Right></c:CodeAssignStatement></RuleStatementAction.CodeDomStatement></RuleStatementAction>"
        + $"</Rule.ThenActions><Rule.Condition><RuleExpressionCondition><RuleExpressionCondition.Expression>{condition}</RuleExpressionCondition.Expression></RuleExpressionCondition></Rule.Condition></Rule>";

    private static XElement RuleDefinitions(string chaining, params string[] rules) =>
        XElement.Parse($"<RuleDefinitions xmlns=\"{XomlReader.WorkflowNamespace}\" xmlns:c=\"{CodeDom}\" xmlns:s=\"{Sys}\"><RuleDefinitions.RuleSets>"
            + $"<RuleSet Name=\"Pricing\" ChainingBehavior=\"{chaining}\"><RuleSet.Rules>{string.Join("", rules)}</RuleSet.Rules></RuleSet>"
            + "</RuleDefinitions.RuleSets></RuleDefinitions>");

    [Fact]
    public void Forward_chaining_when_an_action_writes_what_a_condition_reads()
    {
        var gold = Rule("Gold", Binary("GreaterThan", Field("total"), Primitive("Int32", "1000")), "level", 10);
        var discount = Rule("Discount", Binary("ValueEquality", Field("level"), Primitive("Int32", "1")), "rate");
        var (ruleSets, _) = RulesReader.Read(RuleDefinitions("Full", gold, discount));
        var set = Assert.Single(ruleSets);
        Assert.Equal(Wf3Chaining.Full, set.Chaining);
        Assert.Equal("this.level == 1", set.Rules[1].Condition);
        Assert.Equal("level", Analysis.ForwardChaining(set));

        // Order-independent rules: nothing reads what another writes.
        var (independent, _) = RulesReader.Read(RuleDefinitions("Full", gold, Rule("Rate", Binary("GreaterThan", Field("count"), Primitive("Int32", "3")), "rate")));
        Assert.Null(Analysis.ForwardChaining(independent[0]));

        var (none, _) = RulesReader.Read(RuleDefinitions("None", gold, discount));
        Assert.Equal(Wf3Chaining.None, none[0].Chaining);
        var (updateOnly, _) = RulesReader.Read(RuleDefinitions("UpdateOnly", gold, discount));
        Assert.Equal(Wf3Chaining.UpdateOnly, updateOnly[0].Chaining);
    }
}
