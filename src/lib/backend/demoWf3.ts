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
import hostProgram from '../../../examples/wf3/Contoso.Orders.Host/Program.cs?raw';
import hostService from '../../../examples/wf3/Contoso.Orders.Host/OrderService.cs?raw';
import hostConfig from '../../../examples/wf3/Contoso.Orders.Host/App.config?raw';
import type { Wf3Conversion, Wf3ConvertRequest } from '../wf3/conversion';
import type { Wf3HostsRequest, Wf3HostsResult } from '../wf3/host';
import type { Wf3ReadResult } from '../wf3/types';
import read from './demoWf3.json';
import converted from './demoWf3Convert.json';
import convertedCoreWf from './demoWf3ConvertCoreWf.json';
import hosts from './demoWf3Hosts.json';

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
    // The corpus's host, in a folder of the project (WF-M4: the host code of the report).
    'Host/Program.cs': hostProgram,
    'Host/OrderService.cs': hostService,
    'Host/App.config': hostConfig,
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

/**
 * The conversion of the demo (WF-M2): the real output of `Baku.Wf3 convert` on the corpus
 * for each target (demoWf3Convert.json, demoWf3ConvertCoreWf.json, renamed like demoWf3.json), for the chosen workflows, moved to the folder
 * and name the dialog asked for.
 */
export async function demoWf3Convert(request: Wf3ConvertRequest): Promise<Wf3Conversion> {
  await sleep(700);
  const generated = (request.target === 'corewf' ? convertedCoreWf : converted) as Wf3Conversion;
  if (!request.project.endsWith(WF3_PROJECT))
    return { ...generated, target: request.target, files: [], workflows: [] };
  const defaultDir = generated.project.path.replace(/\/[^/]*$/, '');
  const defaultName = defaultDir.slice(defaultDir.lastIndexOf('/') + 1);
  const moved = (text: string) =>
    text
      .split(defaultDir)
      .join(request.output.directory)
      .split(defaultName)
      .join(request.output.name)
      .replace(/TargetFramework>net8\.0</g, `TargetFramework>${request.output.targetFramework}<`);
  const chosen = (name?: string) =>
    !name || !request.workflows.length || request.workflows.includes(name);
  const result = JSON.parse(moved(JSON.stringify(generated))) as Wf3Conversion;
  return {
    ...result,
    files: result.files.filter((f) => chosen(f.workflow)),
    workflows: result.workflows.filter((w) => chosen(w.fullName)),
  };
}

/**
 * The host code of the demo (WF-M4): the real output of `Baku.Wf3 hosts` on the corpus
 * (demoWf3Hosts.json), its host in the `Host` folder of the WF3 project, renamed like the rest.
 */
export async function demoWf3Hosts(request: Wf3HostsRequest): Promise<Wf3HostsResult> {
  await sleep(500);
  if (!request.projects.some((p) => p.endsWith(WF3_PROJECT)))
    return { formatVersion: 1, usages: [], problems: [], durationMs: 120 };
  return hosts as Wf3HostsResult;
}
