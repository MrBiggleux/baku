// A small WF3 project written in a temp folder: a custom activity without source (an assembly
// compiled here by Roslyn, referenced by HintPath), an unknown type, an activity that is not
// converted, a rule set with forward chaining and dynamic update.
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace Baku.Wf3.Tests;

public sealed class ProjectTests : IDisposable
{
    private readonly string dir = Path.Combine(Path.GetTempPath(), "baku-wf3-" + Guid.NewGuid().ToString("N"));

    public ProjectTests() => Directory.CreateDirectory(dir);

    public void Dispose() => Directory.Delete(dir, true);

    /// <summary>
    /// `Acme.Activities.dll`: stand-ins of WF3's `Activity` and `DependencyProperty` (enough for
    /// the metadata: the reader matches them by name) and a custom activity overriding `Execute`.
    /// </summary>
    private const string ActivityLibrary = """
        namespace System.Workflow.ComponentModel
        {
            public enum ActivityExecutionStatus { Closed }
            public class ActivityExecutionContext { }
            public sealed class DependencyProperty
            {
                public static DependencyProperty Register(string name, System.Type type, System.Type owner) => new DependencyProperty();
            }
            public class Activity
            {
                protected virtual ActivityExecutionStatus Execute(ActivityExecutionContext context) => ActivityExecutionStatus.Closed;
                public object GetValue(DependencyProperty property) => null;
                public void SetValue(DependencyProperty property, object value) { }
            }
        }
        namespace Acme.Activities
        {
            using System.Workflow.ComponentModel;
            public class SendMailActivity : Activity
            {
                public static readonly DependencyProperty ToProperty = DependencyProperty.Register("To", typeof(string), typeof(SendMailActivity));
                public static readonly DependencyProperty RetriesProperty = DependencyProperty.Register("Retries", typeof(int), typeof(SendMailActivity));
                public string To { get => (string)GetValue(ToProperty); set => SetValue(ToProperty, value); }
                public int Retries { get => (int)GetValue(RetriesProperty); set => SetValue(RetriesProperty, value); }
                protected override ActivityExecutionStatus Execute(ActivityExecutionContext context) => ActivityExecutionStatus.Closed;
            }
            public class Helper { }
        }
        """;

    private const string Designer = """
        namespace Acme.Flows
        {
            partial class MailWorkflow
            {
                private void InitializeComponent()
                {
                    this.CanModifyActivities = true;
                    System.Workflow.Activities.Rules.RuleSetReference rulesetreference1 = new System.Workflow.Activities.Rules.RuleSetReference();
                    this.sendMail = new Acme.Activities.SendMailActivity();
                    this.mystery = new Acme.Missing.MysteryActivity();
                    this.pause = new System.Workflow.ComponentModel.SuspendActivity();
                    this.pricing = new System.Workflow.Activities.PolicyActivity();
                    this.sendMail.Name = "sendMail";
                    this.sendMail.To = "ops@example.com";
                    this.sendMail.Retries = 3;
                    this.mystery.Name = "mystery";
                    this.pause.Name = "pause";
                    rulesetreference1.RuleSetName = "Pricing";
                    this.pricing.RuleSetReference = rulesetreference1;
                    this.pricing.Name = "pricing";
                    this.Activities.Add(this.pricing);
                    this.Activities.Add(this.sendMail);
                    this.Activities.Add(this.mystery);
                    this.Activities.Add(this.pause);
                    this.Name = "MailWorkflow";
                    this.CanModifyActivities = false;
                }
                private Acme.Activities.SendMailActivity sendMail;
                private Acme.Missing.MysteryActivity mystery;
                private System.Workflow.ComponentModel.SuspendActivity pause;
                private System.Workflow.Activities.PolicyActivity pricing;
            }
        }
        """;

    private const string Code = """
        using System.Workflow.Activities;
        using System.Workflow.ComponentModel;
        namespace Acme.Flows
        {
            public sealed partial class MailWorkflow : SequentialWorkflowActivity
            {
                private int level;
                private int rate;
                public MailWorkflow() { InitializeComponent(); }
                private void Change() { var changes = new WorkflowChanges(this); }
            }
        }
        """;

    private const string Rules = """
        <RuleDefinitions xmlns="http://schemas.microsoft.com/winfx/2006/xaml/workflow">
          <RuleDefinitions.RuleSets>
            <RuleSet Name="Pricing" ChainingBehavior="Full">
              <RuleSet.Rules>
                <Rule Name="Gold" Priority="1">
                  <Rule.ThenActions>
                    <RuleUpdateAction Path="this/level" />
                  </Rule.ThenActions>
                  <Rule.Condition>
                    <RuleExpressionCondition>
                      <RuleExpressionCondition.Expression>
                        <ns0:CodePrimitiveExpression xmlns:ns0="clr-namespace:System.CodeDom;Assembly=System">
                          <ns0:CodePrimitiveExpression.Value><ns1:Boolean xmlns:ns1="clr-namespace:System;Assembly=mscorlib">true</ns1:Boolean></ns0:CodePrimitiveExpression.Value>
                        </ns0:CodePrimitiveExpression>
                      </RuleExpressionCondition.Expression>
                    </RuleExpressionCondition>
                  </Rule.Condition>
                </Rule>
                <Rule Name="Rate">
                  <Rule.ThenActions><RuleHaltAction /></Rule.ThenActions>
                  <Rule.Condition>
                    <RuleExpressionCondition>
                      <RuleExpressionCondition.Expression>
                        <ns0:CodeFieldReferenceExpression FieldName="level" xmlns:ns0="clr-namespace:System.CodeDom;Assembly=System">
                          <ns0:CodeFieldReferenceExpression.TargetObject><ns0:CodeThisReferenceExpression /></ns0:CodeFieldReferenceExpression.TargetObject>
                        </ns0:CodeFieldReferenceExpression>
                      </RuleExpressionCondition.Expression>
                    </RuleExpressionCondition>
                  </Rule.Condition>
                </Rule>
              </RuleSet.Rules>
            </RuleSet>
          </RuleDefinitions.RuleSets>
        </RuleDefinitions>
        """;

    private string CompileLibrary()
    {
        var references = ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!)
            .Split(Path.PathSeparator)
            .Where(p => Path.GetFileName(p) is "System.Runtime.dll" or "System.Private.CoreLib.dll")
            .Select(p => MetadataReference.CreateFromFile(p));
        var compilation = CSharpCompilation.Create("Acme.Activities",
            [CSharpSyntaxTree.ParseText(ActivityLibrary)], references,
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, nullableContextOptions: NullableContextOptions.Disable));
        var lib = Path.Combine(dir, "lib");
        Directory.CreateDirectory(lib);
        var path = Path.Combine(lib, "Acme.Activities.dll");
        var emit = compilation.Emit(path);
        Assert.True(emit.Success, string.Join("\n", emit.Diagnostics));
        return path;
    }

    [Fact]
    public void Binary_custom_activity_unknown_type_and_findings()
    {
        var library = CompileLibrary();
        File.WriteAllText(Path.Combine(dir, "MailWorkflow.cs"), Code);
        File.WriteAllText(Path.Combine(dir, "MailWorkflow.designer.cs"), Designer);
        File.WriteAllText(Path.Combine(dir, "MailWorkflow.rules"), Rules);
        var project = Path.Combine(dir, "Acme.Flows.csproj");
        File.WriteAllText(project, """
            <Project ToolsVersion="3.5" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
              <PropertyGroup><RootNamespace>Acme.Flows</RootNamespace></PropertyGroup>
              <ItemGroup>
                <Reference Include="Acme.Activities"><HintPath>lib\Acme.Activities.dll</HintPath></Reference>
                <Reference Include="Missing"><HintPath>lib\Missing.dll</HintPath></Reference>
              </ItemGroup>
              <ItemGroup>
                <Compile Include="MailWorkflow.cs" />
                <Compile Include="MailWorkflow.designer.cs"><DependentUpon>MailWorkflow.cs</DependentUpon></Compile>
              </ItemGroup>
              <ItemGroup><EmbeddedResource Include="MailWorkflow.rules" /></ItemGroup>
            </Project>
            """);

        var result = Reader.Read(project);
        Assert.Empty(result.Problems);
        var custom = Assert.Single(result.CustomActivities);
        Assert.Equal("Acme.Activities.SendMailActivity", custom.FullName);
        Assert.Equal("Activity", custom.BaseType);
        Assert.Null(custom.File);
        Assert.Equal(library, custom.Assembly);
        Assert.True(custom.OverridesExecute);
        Assert.Equal([new Wf3Field("To", "string", true), new Wf3Field("Retries", "int", true)], custom.Properties);

        var workflow = Assert.Single(result.Workflows);
        Assert.Equal(["pricing", "sendMail", "mystery", "pause"], workflow.Root.Children.Select(c => c.Name));
        Assert.Equal(
            [Wf3ActivityKind.Policy, Wf3ActivityKind.Custom, Wf3ActivityKind.Unknown, Wf3ActivityKind.Suspend],
            workflow.Root.Children.Select(c => c.Kind));
        Assert.Equal(
            [new Wf3Property("To", "ops@example.com", Wf3PropertyKind.Literal), new Wf3Property("Retries", "3", Wf3PropertyKind.Literal)],
            workflow.Root.Children[1].Properties);
        Assert.Equal("Acme.Missing.MysteryActivity", workflow.Root.Children[2].FullType);
        Assert.Equal(["level", "rate"], workflow.Fields.Select(f => f.Name));
        Assert.Equal(["Update(\"this/level\");"], workflow.RuleSets[0].Rules[0].Then);
        Assert.Equal(["Halt();"], workflow.RuleSets[0].Rules[1].Then);
        Assert.Equal(
            [
                new Wf3Finding(Wf3FindingCode.UnknownType, Wf3Severity.Warning, "mystery", "Acme.Missing.MysteryActivity"),
                new Wf3Finding(Wf3FindingCode.CustomActivityBinary, Wf3Severity.Warning, "sendMail", "Acme.Activities.SendMailActivity"),
                new Wf3Finding(Wf3FindingCode.UnsupportedActivity, Wf3Severity.Warning, "pause", "System.Workflow.ComponentModel.SuspendActivity"),
                new Wf3Finding(Wf3FindingCode.ForwardChaining, Wf3Severity.Warning, "pricing", "Pricing: level"),
                new Wf3Finding(Wf3FindingCode.DynamicUpdate, Wf3Severity.Warning, null, "WorkflowChanges"),
            ],
            workflow.Findings);
        // 5 activities: 0, + 1 binary custom activity, + 1 forward chaining, + 1 dynamic update,
        // + 1 unknown type, + 2 unsupported: 6, clamped to 5.
        Assert.Equal(5, workflow.Complexity);
        Assert.Equal(Wf3Target.Csharp, workflow.Recommended);
        Assert.Equal(["simple"], workflow.RecommendedBecause);
    }

    [Fact]
    public void Missing_project_is_a_problem_not_a_failure()
    {
        var result = Reader.Read(Path.Combine(dir, "Nope.csproj"));
        Assert.Empty(result.Workflows);
        Assert.Single(result.Problems);
    }

    [Fact]
    public void Visual_basic_projects_are_reported()
    {
        var project = Path.Combine(dir, "Flows.vbproj");
        File.WriteAllText(project, "<Project xmlns=\"http://schemas.microsoft.com/developer/msbuild/2003\" />");
        var problem = Assert.Single(Reader.Read(project).Problems);
        Assert.Equal("Visual Basic workflows are not read yet.", problem.Message);
    }
}
