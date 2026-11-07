// Demo engine of the WF3 migration assistant (ADR 0020, WF-M1): a Windows Workflow Foundation 3
// project in the Tailspin.Intranet solution (demoNetfxData.ts), made of the corpus
// `examples/wf3` (code-only sequential and state machine workflows, `.rules`, a XOML workflow,
// a custom activity) renamed into one project, and `wf3Read` answering with the real output of
// `Baku.Wf3` on that corpus (demoWf3.json: paths and namespaces renamed the same way, so the
// lines of the model match the files shown).
import approvalCs from '../../../examples/wf3/Contoso.Orders.Workflows/ApprovalWorkflow.cs?raw';
import approvalDesigner from '../../../examples/wf3/Contoso.Orders.Workflows/ApprovalWorkflow.designer.cs?raw';
import orderCs from '../../../examples/wf3/Contoso.Orders.Workflows/OrderWorkflow.cs?raw';
import orderDesigner from '../../../examples/wf3/Contoso.Orders.Workflows/OrderWorkflow.designer.cs?raw';
import orderRules from '../../../examples/wf3/Contoso.Orders.Workflows/OrderWorkflow.rules?raw';
import shippingXoml from '../../../examples/wf3/Contoso.Orders.Shipping/ShippingWorkflow.xoml?raw';
import shippingCs from '../../../examples/wf3/Contoso.Orders.Shipping/ShippingWorkflow.xoml.cs?raw';
import auditCs from '../../../examples/wf3/Contoso.Orders.Activities/AuditActivity.cs?raw';
import auditDesigner from '../../../examples/wf3/Contoso.Orders.Activities/AuditActivity.Designer.cs?raw';
import orderService from '../../../examples/wf3/Contoso.Orders.Activities/IOrderService.cs?raw';
import orderEventArgs from '../../../examples/wf3/Contoso.Orders.Activities/OrderEventArgs.cs?raw';
import type { Wf3Conversion, Wf3ConvertRequest } from '../wf3/conversion';
import type { Wf3ReadResult } from '../wf3/types';
import read from './demoWf3.json';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The WF3 project of the demo, relative to the root of Tailspin.Intranet. */
export const WF3_PROJECT = 'src/Tailspin.Intranet.Workflows/Tailspin.Intranet.Workflows.csproj';
const DIR = 'src/Tailspin.Intranet.Workflows';

/** The corpus's namespaces, as one project of Tailspin.Intranet (same lines). */
const renamed = (text: string) =>
  text
    .replace(/Contoso\.Orders\.(Workflows|Shipping|Activities)/g, 'Tailspin.Intranet.Workflows')
    .replace(/Contoso\.Orders/g, 'Tailspin.Intranet');

const CSPROJ = `<?xml version="1.0" encoding="utf-8"?>
<Project ToolsVersion="3.5" DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <PropertyGroup>
    <Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration>
    <ProjectGuid>{4B8E6C21-0F3A-4D7B-9E15-6A2C8F0D3B47}</ProjectGuid>
    <ProjectTypeGuids>{14822709-B5A1-4724-98CA-57A101D1B079};{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}</ProjectTypeGuids>
    <OutputType>Library</OutputType>
    <RootNamespace>Tailspin.Intranet.Workflows</RootNamespace>
    <AssemblyName>Tailspin.Intranet.Workflows</AssemblyName>
    <TargetFrameworkVersion>v3.5</TargetFrameworkVersion>
  </PropertyGroup>
  <ItemGroup>
    <Reference Include="System" />
    <Reference Include="System.Workflow.Activities" />
    <Reference Include="System.Workflow.ComponentModel" />
    <Reference Include="System.Workflow.Runtime" />
  </ItemGroup>
  <ItemGroup>
    <Compile Include="ApprovalWorkflow.cs"><SubType>Component</SubType></Compile>
    <Compile Include="ApprovalWorkflow.designer.cs"><DependentUpon>ApprovalWorkflow.cs</DependentUpon></Compile>
    <Compile Include="AuditActivity.cs"><SubType>Component</SubType></Compile>
    <Compile Include="AuditActivity.Designer.cs"><DependentUpon>AuditActivity.cs</DependentUpon></Compile>
    <Compile Include="IOrderService.cs" />
    <Compile Include="OrderEventArgs.cs" />
    <Compile Include="OrderWorkflow.cs"><SubType>Component</SubType></Compile>
    <Compile Include="OrderWorkflow.designer.cs"><DependentUpon>OrderWorkflow.cs</DependentUpon></Compile>
    <EmbeddedResource Include="OrderWorkflow.rules"><DependentUpon>OrderWorkflow.cs</DependentUpon></EmbeddedResource>
    <Content Include="ShippingWorkflow.xoml" />
    <Compile Include="ShippingWorkflow.xoml.cs"><DependentUpon>ShippingWorkflow.xoml</DependentUpon></Compile>
  </ItemGroup>
  <Import Project="$(MSBuildToolsPath)\\Microsoft.CSharp.targets" />
  <Import Project="$(MSBuildExtensionsPath)\\Microsoft\\Windows Workflow Foundation\\v3.5\\Workflow.Targets" />
</Project>
`;

/** Contents of the files of the WF3 project (relative to the root of Tailspin.Intranet). */
export const WF3_CONTENTS: Record<string, string> = Object.fromEntries(
  Object.entries({
    'ApprovalWorkflow.cs': approvalCs,
    'ApprovalWorkflow.designer.cs': approvalDesigner,
    'AuditActivity.cs': auditCs,
    'AuditActivity.Designer.cs': auditDesigner,
    'IOrderService.cs': orderService,
    'OrderEventArgs.cs': orderEventArgs,
    'OrderWorkflow.cs': orderCs,
    'OrderWorkflow.designer.cs': orderDesigner,
    'OrderWorkflow.rules': orderRules,
    'ShippingWorkflow.xoml': shippingXoml,
    'ShippingWorkflow.xoml.cs': shippingCs,
  })
    .map(([name, text]) => [`${DIR}/${name}`, renamed(text)])
    .concat([[WF3_PROJECT, CSPROJ]]),
);

/** What the compile check's plan finds in it (`baku_core::dotnet::wf3`). */
export const WF3_COUNTS = { xoml: 1, codeOnly: 2, rules: 1 };

export async function demoWf3Read(project: string): Promise<Wf3ReadResult> {
  await sleep(400);
  if (project.endsWith(WF3_PROJECT)) return read as Wf3ReadResult;
  return {
    formatVersion: 1,
    project,
    workflows: [],
    customActivities: [],
    problems: [],
    durationMs: 90,
  };
}

/** The conversion of the demo (WF-M2): the reader's real output on the corpus. */
export async function demoWf3Convert(request: Wf3ConvertRequest): Promise<Wf3Conversion> {
  await sleep(700);
  return {
    formatVersion: 1,
    target: request.target,
    project: { path: `${request.output.directory}/${request.output.name}.csproj`, text: '' },
    files: [],
    workflows: [],
    durationMs: 700,
  };
}
