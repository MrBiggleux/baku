// `.rules` files (decision W7): `RuleDefinitions` serialised by WF3 as XAML, with CodeDOM
// expressions and statements inside. Rule sets and declarative conditions are mapped to the
// model with their CodeDOM printed as C# (CodeDomPrinter), and what each rule reads and writes
// (for the forward chaining finding).
using System.Globalization;
using System.Xml;
using System.Xml.Linq;

namespace Baku.Wf3;

internal static class RulesReader
{
    public static (List<Wf3RuleSet> RuleSets, List<Wf3Condition> Conditions) Read(string file)
    {
        var document = XDocument.Load(file, LoadOptions.None);
        return Read(document.Root ?? throw new XmlException("The rules file has no root element."));
    }

    public static (List<Wf3RuleSet> RuleSets, List<Wf3Condition> Conditions) Read(XElement root)
    {
        var ruleSets = new List<Wf3RuleSet>();
        var conditions = new List<Wf3Condition>();
        foreach (var condition in Members(root, "Conditions").Where(e => e.Name.LocalName == "RuleExpressionCondition"))
        {
            var expression = Member(condition, "Expression")?.Elements().FirstOrDefault();
            conditions.Add(new Wf3Condition(condition.Attribute("Name")?.Value ?? "", CodeDomPrinter.Expression(expression)));
        }
        foreach (var ruleSet in Members(root, "RuleSets").Where(e => e.Name.LocalName == "RuleSet"))
        {
            var set = new Wf3RuleSet
            {
                Name = ruleSet.Attribute("Name")?.Value ?? "",
                // WF3's ChainingBehavior: None, UpdateOnly (explicit `Update` only), Full (default).
                Chaining = ruleSet.Attribute("ChainingBehavior")?.Value switch
                {
                    "None" => Wf3Chaining.None,
                    "UpdateOnly" => Wf3Chaining.UpdateOnly,
                    _ => Wf3Chaining.Full,
                },
            };
            foreach (var rule in Members(ruleSet, "Rules").Where(e => e.Name.LocalName == "Rule"))
                set.Rules.Add(Rule(rule));
            ruleSets.Add(set);
        }
        return (ruleSets, conditions);
    }

    private static Wf3Rule Rule(XElement rule)
    {
        var result = new Wf3Rule
        {
            Name = rule.Attribute("Name")?.Value ?? "",
            Priority = int.TryParse(rule.Attribute("Priority")?.Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var priority) ? priority : 0,
            Active = !string.Equals(rule.Attribute("Active")?.Value, "False", StringComparison.OrdinalIgnoreCase),
            Reevaluation = rule.Attribute("ReevaluationBehavior")?.Value == "Never" ? Wf3Reevaluation.Never : Wf3Reevaluation.Always,
        };
        var expression = Member(rule, "Condition")?.Elements().FirstOrDefault(e => e.Name.LocalName == "RuleExpressionCondition") is { } condition
            ? Member(condition, "Expression")?.Elements().FirstOrDefault()
            : null;
        result.Condition = expression is null ? "true" : CodeDomPrinter.Expression(expression);
        if (expression is not null)
            CodeDomPrinter.CollectReads(expression, result.Reads);
        foreach (var action in Members(rule, "ThenActions"))
        {
            result.Then.Add(CodeDomPrinter.Action(action));
            CodeDomPrinter.CollectWrites(action, result.Writes);
        }
        foreach (var action in Members(rule, "ElseActions"))
        {
            result.Else.Add(CodeDomPrinter.Action(action));
            CodeDomPrinter.CollectWrites(action, result.Writes);
        }
        return result;
    }

    /// <summary>The content of `<Owner.Member>`.</summary>
    private static IEnumerable<XElement> Members(XElement owner, string member) =>
        Member(owner, member)?.Elements() ?? [];

    private static XElement? Member(XElement owner, string member) =>
        owner.Elements().FirstOrDefault(e => e.Name.LocalName == $"{owner.Name.LocalName}.{member}");
}
