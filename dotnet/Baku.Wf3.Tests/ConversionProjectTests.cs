// The conversion of activities the corpus does not have, on a small XOML project written in a
// temp folder: Replicator, Throw, Terminate, FaultHandlers, a transaction scope and Suspend (not
// converted), a local service call with a return value, a handler using WF3, a condition setting
// its result in several places, rules with forward chaining, Halt, Update and an inactive rule.
// The generated code must compile too, for both targets.
namespace Baku.Wf3.Tests;

public sealed class ConversionProjectTests : IDisposable
{
    private readonly string dir = Path.Combine(Path.GetTempPath(), "baku-wf3-" + Guid.NewGuid().ToString("N"));

    public ConversionProjectTests() => Directory.CreateDirectory(dir);

    public void Dispose() => Directory.Delete(dir, true);

    private const string Xoml = """
        <SequentialWorkflowActivity x:Class="Acme.Flows.BatchWorkflow" x:Name="BatchWorkflow" xmlns:p="clr-namespace:Acme.Flows;Assembly=Acme.Flows" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" xmlns="http://schemas.microsoft.com/winfx/2006/xaml/workflow">
          <ReplicatorActivity x:Name="eachItem" ExecutionType="Sequence" InitialChildData="{ActivityBind BatchWorkflow,Path=Items}">
            <CodeActivity x:Name="handleItem" ExecuteCode="HandleItem" />
          </ReplicatorActivity>
          <ParallelActivity x:Name="both">
            <SequenceActivity x:Name="left">
              <DelayActivity x:Name="shortWait" TimeoutDuration="00:00:01" />
            </SequenceActivity>
            <SequenceActivity x:Name="right">
              <CallExternalMethodActivity x:Name="lookup" InterfaceType="{x:Type p:IStock}" MethodName="Count">
                <CallExternalMethodActivity.ParameterBindings>
                  <WorkflowParameterBinding ParameterName="sku" Value="{ActivityBind BatchWorkflow,Path=Sku}" />
                  <WorkflowParameterBinding ParameterName="(ReturnValue)" Value="{ActivityBind BatchWorkflow,Path=Stock}" />
                </CallExternalMethodActivity.ParameterBindings>
              </CallExternalMethodActivity>
            </SequenceActivity>
          </ParallelActivity>
          <PolicyActivity x:Name="scoring">
            <PolicyActivity.RuleSetReference>
              <RuleSetReference RuleSetName="Scoring" />
            </PolicyActivity.RuleSetReference>
          </PolicyActivity>
          <IfElseActivity x:Name="check">
            <IfElseBranchActivity x:Name="tooLow">
              <IfElseBranchActivity.Condition>
                <CodeCondition Condition="IsTooLow" />
              </IfElseBranchActivity.Condition>
              <ThrowActivity x:Name="fail" FaultType="{x:Type ArgumentException}" />
            </IfElseBranchActivity>
            <IfElseBranchActivity x:Name="tooHigh">
              <IfElseBranchActivity.Condition>
                <RuleConditionReference ConditionName="IsTooHigh" />
              </IfElseBranchActivity.Condition>
              <TerminateActivity x:Name="stop" Error="Too many items" />
            </IfElseBranchActivity>
          </IfElseActivity>
          <SuspendActivity x:Name="pause" />
          <TransactionScopeActivity x:Name="transaction">
            <CodeActivity x:Name="save" ExecuteCode="Save" />
          </TransactionScopeActivity>
          <FaultHandlersActivity x:Name="faults">
            <FaultHandlerActivity x:Name="onArgument" FaultType="{x:Type ArgumentException}">
              <CodeActivity x:Name="logFault" ExecuteCode="LogFault" />
            </FaultHandlerActivity>
          </FaultHandlersActivity>
        </SequentialWorkflowActivity>
        """;

    private const string CodeBeside = """
        using System;
        using System.Collections.Generic;
        using System.Text;
        using System.Workflow.Activities;
        using System.Workflow.ComponentModel;

        namespace Acme.Flows
        {
            [ExternalDataExchange]
            public interface IStock
            {
                int Count(string sku);
            }

            public partial class BatchWorkflow : SequentialWorkflowActivity
            {
                public static readonly DependencyProperty SkuProperty =
                    DependencyProperty.Register("Sku", typeof(string), typeof(BatchWorkflow));

                private List<string> items = new List<string>();
                private int stock;
                private int score;
                private int handled;

                /// <summary>The item looked up.</summary>
                public string Sku
                {
                    get { return (string)GetValue(SkuProperty); }
                    set { SetValue(SkuProperty, value); }
                }

                public List<string> Items
                {
                    get { return items; }
                }

                public int Stock
                {
                    get { return stock; }
                    set { stock = value; }
                }

                private void HandleItem(object sender, EventArgs e)
                {
                    handled++;
                }

                private void IsTooLow(object sender, ConditionalEventArgs e)
                {
                    if (stock < 0)
                    {
                        e.Result = true;
                        return;
                    }
                    e.Result = score < 10;
                }

                private void Save(object sender, EventArgs e)
                {
                    Console.WriteLine(new StringBuilder().Append(WorkflowInstanceId));
                }

                private void LogFault(object sender, EventArgs e)
                {
                    Console.WriteLine("Fault after {0} items", handled);
                }
            }
        }
        """;

    /// <summary>Scoring (full chaining): Bonus writes `score`, which Cap reads; Cap halts; Old is inactive.</summary>
    private const string Rules = """
        <RuleDefinitions xmlns="http://schemas.microsoft.com/winfx/2006/xaml/workflow">
          <RuleDefinitions.RuleSets>
            <RuleSet Name="Scoring" ChainingBehavior="Full">
              <RuleSet.Rules>
                <Rule Name="Bonus" Priority="5">
                  <Rule.ThenActions>
                    <RuleStatementAction>
                      <RuleStatementAction.CodeDomStatement>
                        <ns0:CodeAssignStatement xmlns:ns0="clr-namespace:System.CodeDom;Assembly=System">
                          <ns0:CodeAssignStatement.Left>
                            <ns0:CodeFieldReferenceExpression FieldName="score"><ns0:CodeFieldReferenceExpression.TargetObject><ns0:CodeThisReferenceExpression /></ns0:CodeFieldReferenceExpression.TargetObject></ns0:CodeFieldReferenceExpression>
                          </ns0:CodeAssignStatement.Left>
                          <ns0:CodeAssignStatement.Right>
                            <ns0:CodePrimitiveExpression><ns0:CodePrimitiveExpression.Value><ns1:Int32 xmlns:ns1="clr-namespace:System;Assembly=mscorlib">60</ns1:Int32></ns0:CodePrimitiveExpression.Value></ns0:CodePrimitiveExpression>
                          </ns0:CodeAssignStatement.Right>
                        </ns0:CodeAssignStatement>
                      </RuleStatementAction.CodeDomStatement>
                    </RuleStatementAction>
                    <RuleUpdateAction Path="this/score" />
                  </Rule.ThenActions>
                  <Rule.Condition>
                    <RuleExpressionCondition>
                      <RuleExpressionCondition.Expression>
                        <ns0:CodeBinaryOperatorExpression Operator="GreaterThan" xmlns:ns0="clr-namespace:System.CodeDom;Assembly=System">
                          <ns0:CodeBinaryOperatorExpression.Left>
                            <ns0:CodeFieldReferenceExpression FieldName="stock"><ns0:CodeFieldReferenceExpression.TargetObject><ns0:CodeThisReferenceExpression /></ns0:CodeFieldReferenceExpression.TargetObject></ns0:CodeFieldReferenceExpression>
                          </ns0:CodeBinaryOperatorExpression.Left>
                          <ns0:CodeBinaryOperatorExpression.Right>
                            <ns0:CodePrimitiveExpression><ns0:CodePrimitiveExpression.Value><ns1:Int32 xmlns:ns1="clr-namespace:System;Assembly=mscorlib">100</ns1:Int32></ns0:CodePrimitiveExpression.Value></ns0:CodePrimitiveExpression>
                          </ns0:CodeBinaryOperatorExpression.Right>
                        </ns0:CodeBinaryOperatorExpression>
                      </RuleExpressionCondition.Expression>
                    </RuleExpressionCondition>
                  </Rule.Condition>
                </Rule>
                <Rule Name="Cap" Priority="1">
                  <Rule.ThenActions><RuleHaltAction /></Rule.ThenActions>
                  <Rule.Condition>
                    <RuleExpressionCondition>
                      <RuleExpressionCondition.Expression>
                        <ns0:CodeBinaryOperatorExpression Operator="GreaterThan" xmlns:ns0="clr-namespace:System.CodeDom;Assembly=System">
                          <ns0:CodeBinaryOperatorExpression.Left>
                            <ns0:CodeFieldReferenceExpression FieldName="score"><ns0:CodeFieldReferenceExpression.TargetObject><ns0:CodeThisReferenceExpression /></ns0:CodeFieldReferenceExpression.TargetObject></ns0:CodeFieldReferenceExpression>
                          </ns0:CodeBinaryOperatorExpression.Left>
                          <ns0:CodeBinaryOperatorExpression.Right>
                            <ns0:CodePrimitiveExpression><ns0:CodePrimitiveExpression.Value><ns1:Int32 xmlns:ns1="clr-namespace:System;Assembly=mscorlib">50</ns1:Int32></ns0:CodePrimitiveExpression.Value></ns0:CodePrimitiveExpression>
                          </ns0:CodeBinaryOperatorExpression.Right>
                        </ns0:CodeBinaryOperatorExpression>
                      </RuleExpressionCondition.Expression>
                    </RuleExpressionCondition>
                  </Rule.Condition>
                </Rule>
                <Rule Name="Old" Priority="9" Active="False">
                  <Rule.ThenActions><RuleHaltAction /></Rule.ThenActions>
                </Rule>
              </RuleSet.Rules>
            </RuleSet>
          </RuleDefinitions.RuleSets>
          <RuleDefinitions.Conditions>
            <RuleExpressionCondition Name="IsTooHigh">
              <RuleExpressionCondition.Expression>
                <ns0:CodeBinaryOperatorExpression Operator="GreaterThan" xmlns:ns0="clr-namespace:System.CodeDom;Assembly=System">
                  <ns0:CodeBinaryOperatorExpression.Left>
                    <ns0:CodeFieldReferenceExpression FieldName="handled"><ns0:CodeFieldReferenceExpression.TargetObject><ns0:CodeThisReferenceExpression /></ns0:CodeFieldReferenceExpression.TargetObject></ns0:CodeFieldReferenceExpression>
                  </ns0:CodeBinaryOperatorExpression.Left>
                  <ns0:CodeBinaryOperatorExpression.Right>
                    <ns0:CodePrimitiveExpression><ns0:CodePrimitiveExpression.Value><ns1:Int32 xmlns:ns1="clr-namespace:System;Assembly=mscorlib">1000</ns1:Int32></ns0:CodePrimitiveExpression.Value></ns0:CodePrimitiveExpression>
                  </ns0:CodeBinaryOperatorExpression.Right>
                </ns0:CodeBinaryOperatorExpression>
              </RuleExpressionCondition.Expression>
            </RuleExpressionCondition>
          </RuleDefinitions.Conditions>
        </RuleDefinitions>
        """;

    private const string Project = """
        <Project Sdk="Microsoft.NET.Sdk">
          <PropertyGroup>
            <RootNamespace>Acme.Flows</RootNamespace>
          </PropertyGroup>
          <ItemGroup>
            <Content Include="BatchWorkflow.xoml" />
            <EmbeddedResource Include="BatchWorkflow.rules" />
          </ItemGroup>
        </Project>
        """;

    private Wf3Conversion Convert(Wf3Target target = Wf3Target.Csharp)
    {
        File.WriteAllText(Path.Combine(dir, "Acme.Flows.csproj"), Project);
        File.WriteAllText(Path.Combine(dir, "BatchWorkflow.xoml"), Xoml);
        File.WriteAllText(Path.Combine(dir, "BatchWorkflow.xoml.cs"), CodeBeside);
        File.WriteAllText(Path.Combine(dir, "BatchWorkflow.rules"), Rules);
        var request = ConversionTests.Request(Path.Combine(dir, "Acme.Flows.csproj"));
        request.Target = target;
        var conversion = Converter.Convert(request, out var problems);
        Assert.Empty(problems);
        return conversion;
    }

    [Fact]
    public void Other_activities_rules_and_handlers()
    {
        var conversion = Convert();
        Assert.Equal(["BatchWorkflow.cs", "BatchWorkflow.Rules.cs", "IStock.cs"], conversion.Files.Select(f => Path.GetFileName(f.Path)));
        var text = conversion.Files[0].Text;
        Assert.Contains("    public BatchWorkflow(IStock stockService)\n", text, StringComparison.Ordinal);
        Assert.Contains("    public string Sku { get; set; }\n", text, StringComparison.Ordinal);
        Assert.DoesNotContain("SkuProperty", text, StringComparison.Ordinal);
        Assert.Contains("using System.Text;\n", text, StringComparison.Ordinal);
        foreach (var expected in new[]
        {
            "try\n",
            "foreach (var eachItemItem in Items)\n",
            "HandleItem();",
            "Task LeftAsync()",
            "Stock = stockService.Count(Sku);",
            "await Task.WhenAll(LeftAsync(), RightAsync());",
            "Scoring();",
            "if (IsTooLow())\n",
            "throw new ArgumentException();",
            "else if (IsTooHigh())\n",
            "throw new InvalidOperationException(\"Too many items\");",
            "Save();",
            "catch (ArgumentException)\n",
            "LogFault();",
        })
        {
            Assert.Contains(expected, text, StringComparison.Ordinal);
        }
        // A condition setting its result in several places uses a local.
        Assert.Contains("""
                private bool IsTooLow()
                {
                    bool result = false;
                    if (stock < 0)
                    {
                        result = true;
                        return result;
                    }
                    result = score < 10;
                    return result;
                }
            """.Replace("\r\n", "\n", StringComparison.Ordinal), text, StringComparison.Ordinal);
        // A handler using WF3: commented out, with a TODO and a throw.
        Assert.Contains("        // Console.WriteLine(new StringBuilder().Append(WorkflowInstanceId));\n        throw new NotImplementedException(", text, StringComparison.Ordinal);

        var rules = conversion.Files[1].Text;
        Assert.Contains("    private bool IsTooHigh() => this.handled > 1000;", rules, StringComparison.Ordinal);
        var bonus = rules.IndexOf("// Bonus (priority 5)", StringComparison.Ordinal);
        var cap = rules.IndexOf("// Cap (priority 1)", StringComparison.Ordinal);
        var old = rules.IndexOf("// Old (priority 9) is not active: not run.", StringComparison.Ordinal);
        Assert.True(old > 0 && bonus > old && cap > bonus, rules);
        Assert.Contains("            this.score = 60;\n            // Update(\"this/score\") dropped", rules, StringComparison.Ordinal);
        Assert.Contains("            return; // Halt()", rules, StringComparison.Ordinal);

        var todos = conversion.Workflows[0].Todos;
        Assert.Equal(
            ["host", "local-service", "unsupported-activity", "transaction", "handler-body", "forward-chaining"],
            todos.Select(t => t.Code));
        Assert.Equal("pause", todos[2].Activity);
        Assert.Equal("transaction", todos[3].Activity);
        Assert.Equal("Save", todos[4].Detail);
        Assert.Equal("scoring", todos[5].Activity);
        foreach (var todo in todos)
            Assert.StartsWith("// TODO(wf3): ", conversion.Files.Single(f => f.Path == todo.File).Text.Split('\n')[todo.Line - 1].TrimStart(), StringComparison.Ordinal);

        var service = conversion.Files[2].Text;
        Assert.Contains("public interface IStock\n{\n    int Count(string sku);\n}", service, StringComparison.Ordinal);
        Assert.DoesNotContain("ExternalDataExchange", service, StringComparison.Ordinal);

        Assert.Empty(ConversionTests.Compile(conversion.Files).Errors);
    }

    [Fact]
    public void Other_activities_as_corewf()
    {
        var conversion = Convert(Wf3Target.Corewf);
        Assert.Equal(
            ["BatchWorkflow.cs", "BatchWorkflowData.cs", "BatchWorkflow.Rules.cs", "BatchWorkflowHost.cs", "IStock.cs",
             "WorkflowActivities.cs", "WorkflowHost.cs", "FileInstanceStore.cs"],
            conversion.Files.Select(f => Path.GetFileName(f.Path)));
        var text = conversion.Files[0].Text;
        foreach (var expected in new[]
        {
            // The fault handlers of the workflow: a TryCatch around its activities.
            "        return new TryCatch\n        {\n            DisplayName = \"BatchWorkflow\",\n            Try = new Sequence\n",
            "                new Catch<ArgumentException>\n                {\n                    Action = new ActivityAction<ArgumentException>\n"
                + "                    {\n                        Handler = Code(\"logFault\", data => data.LogFault()),\n",
            "new ForEach<object>\n",
            "Values = Value<IEnumerable<object>>(data => data.Items.Cast<object>()),",
            "Handler = Code(\"handleItem\", data => data.HandleItem()),",
            "Duration = TimeSpan.FromSeconds(1),",
            // A local service call with a return value.
            "Call<IStock>(\"lookup\", (stockService, data) => data.Stock = stockService.Count(data.Sku)),",
            "Code(\"scoring\", data => data.Scoring()),",
            "Condition = When(data => data.IsTooLow()),",
            "Exception = Value<Exception>(data => new ArgumentException()),",
            "Else = new If\n",
            "Condition = When(data => data.IsTooHigh()),",
            "Then = new TerminateWorkflow\n",
            "Reason = \"Too many items\",",
            "Code(\"save\", data => data.Save()),",
        })
        {
            Assert.Contains(expected, text, StringComparison.Ordinal);
        }
        var data = conversion.Files[1].Text;
        Assert.Contains("    public string Sku { get; set; }\n", data, StringComparison.Ordinal);
        Assert.Contains("    internal bool IsTooLow()\n    {\n        bool result = false;\n", data, StringComparison.Ordinal);
        // A private field only the rules read stays private.
        Assert.Contains("    private int handled;\n", data, StringComparison.Ordinal);
        Assert.Contains("    internal bool IsTooHigh() => this.handled > 1000;\n", conversion.Files[2].Text, StringComparison.Ordinal);
        Assert.Contains("    public BatchWorkflowHost(IStock stockService, InstanceStore? store = null)\n", conversion.Files[3].Text, StringComparison.Ordinal);

        var todos = conversion.Workflows[0].Todos;
        Assert.Equal(
            ["unsupported-activity", "transaction", "handler-body", "forward-chaining", "host", "local-service", "persistence"],
            todos.Select(t => t.Code));
        Assert.Equal(["pause", "transaction", "save", "scoring"], todos.Take(4).Select(t => t.Activity));
        foreach (var todo in todos)
            Assert.StartsWith("// TODO(wf3): ", conversion.Files.Single(f => f.Path == todo.File).Text.Split('\n')[todo.Line - 1].TrimStart(), StringComparison.Ordinal);

        Assert.Empty(CoreWfConversionTests.CompileErrors(conversion.Files));
    }
}
