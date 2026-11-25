/*
 * Demo engine: a legacy .NET Framework 4.8 solution (issue #37), compile-checked outside Windows
 * (demoNetfx.ts): an ASP.NET MVC 5 application with one error, a library with packages.config,
 * a resource library, an SDK-style net48 library, a legacy WPF tool and an SSDT database project
 * (skipped), and a Windows Workflow Foundation 3 library (ADR 0020, demoWf3.ts). Fictitious
 * names only.
 */
import type { CompileCheck, EvaluatedProject, NetfxBuild, Workspace } from '../types';
import { WF3_CONTENTS, WF3_COUNTS, WF3_PROJECT } from './demoWf3';

export const NETFX_ROOT = '/demo/tailspin-intranet';

const WEB = 'src/Tailspin.Intranet.Web/Tailspin.Intranet.Web.csproj';
const CORE = 'src/Tailspin.Intranet.Core/Tailspin.Intranet.Core.csproj';
const RESOURCES = 'src/Tailspin.Intranet.Resources/Tailspin.Intranet.Resources.csproj';
const CONTRACTS = 'src/Tailspin.Intranet.Contracts/Tailspin.Intranet.Contracts.csproj';
const ADMIN = 'tools/Tailspin.Intranet.Admin/Tailspin.Intranet.Admin.csproj';
const DATABASE = 'db/Tailspin.Intranet.Database/Tailspin.Intranet.Database.sqlproj';
const WORKFLOWS = WF3_PROJECT;
/** NUnit 3 tests as Visual Studio 2015 created them: `packages.config`, v4.6. */
const TESTS = 'tests/Tailspin.Intranet.Tests/Tailspin.Intranet.Tests.csproj';
/** A WCF service as a Visual Studio "Web Site": a folder, no project file. */
const SITE = 'services/Tailspin.Intranet.Services/';

/** Projects in build order. */
export const NETFX_PROJECTS = [CONTRACTS, RESOURCES, CORE, WEB, ADMIN, DATABASE, WORKFLOWS, TESTS];

export const NETFX_WORKSPACE: Workspace = {
  kind: 'sln',
  name: 'Tailspin.Intranet',
  path: `${NETFX_ROOT}/Tailspin.Intranet.sln`,
  root: NETFX_ROOT,
  attached: [],
  solution: {
    configurations: ['Debug|Any CPU', 'Release|Any CPU'],
    nodes: [
      {
        type: 'folder',
        name: 'src',
        children: [WEB, CORE, RESOURCES, CONTRACTS, WORKFLOWS].map((path) => ({
          type: 'project' as const,
          name: path.split('/')[1],
          path,
          kind: 'c-sharp' as const,
        })),
      },
      {
        type: 'folder',
        name: 'tools',
        children: [
          { type: 'project', name: 'Tailspin.Intranet.Admin', path: ADMIN, kind: 'c-sharp' },
        ],
      },
      {
        type: 'folder',
        name: 'db',
        children: [
          { type: 'project', name: 'Tailspin.Intranet.Database', path: DATABASE, kind: 'other' },
        ],
      },
      {
        type: 'folder',
        name: 'services',
        children: [
          { type: 'project', name: 'Tailspin.Intranet.Services', path: SITE, kind: 'web-site' },
        ],
      },
      {
        type: 'folder',
        name: 'tests',
        children: [
          { type: 'project', name: 'Tailspin.Intranet.Tests', path: TESTS, kind: 'c-sharp' },
        ],
      },
    ],
  },
};

export const NETFX_FILES = [
  '.editorconfig',
  'Tailspin.Intranet.sln',
  'README.md',
  WEB,
  'src/Tailspin.Intranet.Web/Global.asax',
  'src/Tailspin.Intranet.Web/Global.asax.cs',
  'src/Tailspin.Intranet.Web/Web.config',
  // Configuration transforms (the preview) and the AngularJS front end (its navigation).
  'src/Tailspin.Intranet.Web/Web.Debug.config',
  'src/Tailspin.Intranet.Web/Web.Release.config',
  'src/Tailspin.Intranet.Web/Scripts/app/app.module.js',
  'src/Tailspin.Intranet.Web/Scripts/app/reports/reports.controller.js',
  'src/Tailspin.Intranet.Web/Scripts/app/reports/reports.html',
  'src/Tailspin.Intranet.Web/Scripts/app/reports/report-list.component.js',
  'src/Tailspin.Intranet.Web/Scripts/app/reports/report-list.html',
  'src/Tailspin.Intranet.Web/Scripts/app/reports/report.service.js',
  'src/Tailspin.Intranet.Web/Controllers/HomeController.cs',
  'src/Tailspin.Intranet.Web/Views/Home/Index.cshtml',
  CORE,
  'src/Tailspin.Intranet.Core/packages.config',
  'src/Tailspin.Intranet.Core/Reports/ReportService.cs',
  RESOURCES,
  'src/Tailspin.Intranet.Resources/Strings.resx',
  'src/Tailspin.Intranet.Resources/Strings.fr.resx',
  'src/Tailspin.Intranet.Resources/Strings.de.resx',
  CONTRACTS,
  'src/Tailspin.Intranet.Contracts/ReportRequest.cs',
  ADMIN,
  'tools/Tailspin.Intranet.Admin/App.xaml',
  'tools/Tailspin.Intranet.Admin/MainWindow.xaml',
  'tools/Tailspin.Intranet.Admin/MainWindow.xaml.cs',
  DATABASE,
  'db/Tailspin.Intranet.Database/Tables/Report.sql',
  `${SITE}Reports.svc`,
  `${SITE}App_Code/IReports.cs`,
  `${SITE}App_Code/Reports.cs`,
  `${SITE}Web.config`,
  TESTS,
  'tests/Tailspin.Intranet.Tests/packages.config',
  'tests/Tailspin.Intranet.Tests/ReportServiceTests.cs',
  ...Object.keys(WF3_CONTENTS),
].map((path) => ({ path }));

/** The file of the demo error, at its line and column. */
export const NETFX_ERROR = {
  file: 'src/Tailspin.Intranet.Web/Controllers/HomeController.cs',
  line: 17,
  column: 26,
};

/**
 * What the engine would compile-check (`dotnet_compile_check`) for a target of the demo, as on
 * macOS: no Visual Studio, so its MSBuild is "not found" when the setting asks for it (#69).
 */
export function netfxCheckOf(target: string, netfx: NetfxBuild = 'auto'): CompileCheck | null {
  if (!target.startsWith(`${NETFX_ROOT}/`) || netfx === 'dotnet') return null;
  const all = NETFX_PROJECTS.map((path) => {
    const name = path
      .split('/')
      .pop()!
      .replace(/\.\w+$/, '');
    return {
      path: `${NETFX_ROOT}/${path}`,
      name,
      legacy: path !== CONTRACTS,
      frameworks:
        path === DATABASE
          ? []
          : path === WORKFLOWS
            ? ['net35']
            : path === TESTS
              ? ['net46']
              : ['net48'],
      netfx: path !== DATABASE,
      ...(path === DATABASE ? { skipped: 'ssdt' as const } : {}),
      ...(path === WORKFLOWS ? { wf3: WF3_COUNTS } : {}),
    };
  });
  const projects = target.endsWith('.sln') ? all : all.filter((p) => p.path === target);
  const builder = netfx === 'visual-studio' ? 'visual-studio' : 'compile-check';
  return projects.some((p) => p.netfx && !p.skipped) ? { target, projects, builder } : null;
}

/** MSBuild evaluations of the demo projects (explorer dependencies). */
export function netfxEvaluations(): Record<string, EvaluatedProject> {
  const project = (path: string, values: Partial<EvaluatedProject> = {}): EvaluatedProject => {
    const name = path
      .split('/')
      .pop()!
      .replace(/\.\w+$/, '');
    return {
      path,
      targetFramework: 'net48',
      targetFrameworks: ['net48'],
      outputType: 'Library',
      assemblyName: name,
      rootNamespace: name,
      langVersion: '7.3',
      packageReferences: [],
      projectReferences: [],
      items: { compile: 9, none: 1, content: 0 },
      imports: [],
      durationMs: 70,
      cached: false,
      ...values,
    };
  };
  const pkg = (name: string, version: string) => ({
    name,
    version,
    central: false,
    implicit: false,
  });
  return Object.fromEntries(
    [
      project(WEB, {
        // ASP.NET web application, C# (issue #67: listed, started by IIS Express).
        projectTypeGuids:
          '{349c5851-65df-11da-9384-00065b846f21};{fae04ec0-301f-11d3-bf4b-00c04f79efbc}',
        packageReferences: [
          pkg('Microsoft.AspNet.Mvc', '5.3.0'),
          pkg('Microsoft.AspNet.Razor', '3.3.0'),
          pkg('Microsoft.AspNet.WebPages', '3.3.0'),
        ],
        projectReferences: [
          '../Tailspin.Intranet.Core/Tailspin.Intranet.Core.csproj',
          '../Tailspin.Intranet.Resources/Tailspin.Intranet.Resources.csproj',
        ],
        // Assembly references (issue #65), as written in WEB_CSPROJ.
        assemblyReferences: [
          { include: 'System', com: false, inProject: true },
          { include: 'System.Web', com: false, inProject: true },
        ],
        items: { compile: 14, none: 2, content: 38 },
      }),
      project(CORE, {
        packageReferences: [pkg('Newtonsoft.Json', '13.0.3'), pkg('EntityFramework', '6.5.1')],
        projectReferences: ['../Tailspin.Intranet.Contracts/Tailspin.Intranet.Contracts.csproj'],
        assemblyReferences: [
          { include: 'System', com: false, inProject: true },
          {
            include: 'Newtonsoft.Json',
            hintPath: '../../packages/Newtonsoft.Json.13.0.3/lib/net45/Newtonsoft.Json.dll',
            com: false,
            inProject: true,
          },
        ],
      }),
      project(RESOURCES),
      project(WORKFLOWS, {
        targetFramework: 'net35',
        targetFrameworks: ['net35'],
        langVersion: '3',
        projectTypeGuids:
          '{14822709-b5a1-4724-98ca-57a101d1b079};{fae04ec0-301f-11d3-bf4b-00c04f79efbc}',
        assemblyReferences: [
          { include: 'System', com: false, inProject: true },
          { include: 'System.Workflow.Activities', com: false, inProject: true },
          { include: 'System.Workflow.ComponentModel', com: false, inProject: true },
          { include: 'System.Workflow.Runtime', com: false, inProject: true },
        ],
        items: { compile: 9, none: 0, content: 1 },
      }),
      project(CONTRACTS, { sdk: 'Microsoft.NET.Sdk', langVersion: 'latest' }),
      project(TESTS, {
        targetFramework: 'net46',
        targetFrameworks: ['net46'],
        projectReferences: ['../../src/Tailspin.Intranet.Core/Tailspin.Intranet.Core.csproj'],
        assemblyReferences: [
          { include: 'System', com: false, inProject: true },
          {
            include:
              'nunit.framework, Version=3.13.3.0, Culture=neutral, PublicKeyToken=2638cd05610744eb',
            hintPath: '../../packages/NUnit.3.13.3/lib/net45/nunit.framework.dll',
            com: false,
            inProject: true,
          },
        ],
        items: { compile: 1, none: 1, content: 0 },
      }),
      project(ADMIN, {
        outputType: 'WinExe',
        packageReferences: [pkg('MvvmLightLibs', '5.4.1.1')],
        projectReferences: ['../../src/Tailspin.Intranet.Core/Tailspin.Intranet.Core.csproj'],
      }),
    ].map((p) => [p.path, p]),
  );
}

const WEB_CSPROJ = `<?xml version="1.0" encoding="utf-8"?>
<Project ToolsVersion="15.0" DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <Import Project="$(MSBuildExtensionsPath)\\$(MSBuildToolsVersion)\\Microsoft.Common.props" Condition="Exists('$(MSBuildExtensionsPath)\\$(MSBuildToolsVersion)\\Microsoft.Common.props')" />
  <PropertyGroup>
    <Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration>
    <Platform Condition=" '$(Platform)' == '' ">AnyCPU</Platform>
    <ProjectGuid>{6D3A1F52-7B1C-4E8E-9C2A-1F0B6E2D4A10}</ProjectGuid>
    <ProjectTypeGuids>{349c5851-65df-11da-9384-00065b846f21};{fae04ec0-301f-11d3-bf4b-00c04f79efbc}</ProjectTypeGuids>
    <OutputType>Library</OutputType>
    <RootNamespace>Tailspin.Intranet.Web</RootNamespace>
    <AssemblyName>Tailspin.Intranet.Web</AssemblyName>
    <TargetFrameworkVersion>v4.8</TargetFrameworkVersion>
    <MvcBuildViews>false</MvcBuildViews>
  </PropertyGroup>
  <ItemGroup>
    <Reference Include="System" />
    <Reference Include="System.Web" />
  </ItemGroup>
  <ItemGroup>
    <PackageReference Include="Microsoft.AspNet.Mvc" Version="5.3.0" />
  </ItemGroup>
  <ItemGroup>
    <Compile Include="Controllers\\HomeController.cs" />
    <Compile Include="Global.asax.cs">
      <DependentUpon>Global.asax</DependentUpon>
    </Compile>
  </ItemGroup>
  <ItemGroup>
    <Content Include="Global.asax" />
    <Content Include="Web.config" />
    <Content Include="Views\\Home\\Index.cshtml" />
  </ItemGroup>
  <ItemGroup>
    <ProjectReference Include="..\\Tailspin.Intranet.Core\\Tailspin.Intranet.Core.csproj" />
    <ProjectReference Include="..\\Tailspin.Intranet.Resources\\Tailspin.Intranet.Resources.csproj" />
  </ItemGroup>
  <PropertyGroup>
    <VisualStudioVersion Condition="'$(VisualStudioVersion)' == ''">17.0</VisualStudioVersion>
    <VSToolsPath Condition="'$(VSToolsPath)' == ''">$(MSBuildExtensionsPath32)\\Microsoft\\VisualStudio\\v$(VisualStudioVersion)</VSToolsPath>
  </PropertyGroup>
  <Import Project="$(MSBuildToolsPath)\\Microsoft.CSharp.targets" />
  <Import Project="$(VSToolsPath)\\WebApplications\\Microsoft.WebApplication.targets" Condition="'$(VSToolsPath)' != ''" />
  <ProjectExtensions>
    <VisualStudio>
      <FlavorProperties GUID="{349c5851-65df-11da-9384-00065b846f21}">
        <WebProjectProperties>
          <UseIIS>True</UseIIS>
          <DevelopmentServerPort>51834</DevelopmentServerPort>
          <IISUrl>http://localhost:51834/</IISUrl>
        </WebProjectProperties>
      </FlavorProperties>
    </VisualStudio>
  </ProjectExtensions>
</Project>
`;

const HOME_CONTROLLER_CS = `using System.Web.Mvc;
using Tailspin.Intranet.Core.Reports;

namespace Tailspin.Intranet.Web.Controllers
{
    public class HomeController : Controller
    {
        private readonly ReportService _reports = new ReportService();

        public ActionResult Index()
        {
            return View(_reports.Latest(10));
        }

        public ActionResult Report(int id)
        {
            var report = ReportServce.Find(id);
            if (report == null)
                return HttpNotFound();
            return View(report);
        }
    }
}
`;

// Written by an older Visual Studio (issue #63): tabs, CRLF line ends, trailing whitespace, and
// titles pasted from the old intranet with a no-break space and a zero-width space in them.
const REPORT_SERVICE_CS = `using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json;
using Tailspin.Intranet.Contracts;

namespace Tailspin.Intranet.Core.Reports
{
\tpublic class ReportService
\t{
\t\tprivate static readonly List<ReportRequest> Reports = new List<ReportRequest>();
\t\t
\t\t// Titles pasted from the old intranet.
\t\tpublic const string MonthlyTitle = "Rapport\u00a0mensuel";  
\t\tpublic const string YearlyTitle = "Rapport\u200bannuel";

\t\tpublic IReadOnlyList<ReportRequest> Latest(int count) =>
\t\t\tReports.OrderByDescending(r => r.CreatedAt).Take(count).ToList();   

        public static ReportRequest Find(int id) => Reports.FirstOrDefault(r => r.Id == id);

\t\tpublic string ToJson(ReportRequest report) => JsonConvert.SerializeObject(report);
\t}
}
`.replace(/\n/g, '\r\n');

/** `.editorconfig` of the legacy solution (issue #63): tabs, CRLF and a BOM for C#. */
const NETFX_EDITORCONFIG = `root = true

[*]
end_of_line = crlf
insert_final_newline = true

[*.cs]
indent_style = tab
tab_width = 4
charset = utf-8-bom
trim_trailing_whitespace = true

[*.{config,csproj,xml,resx}]
indent_style = space
indent_size = 2
`;

const PACKAGES_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<packages>
  <package id="EntityFramework" version="6.5.1" targetFramework="net48" />
  <package id="Newtonsoft.Json" version="13.0.3" targetFramework="net48" />
</packages>
`;

const CONTRACTS_CSPROJ = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net48</TargetFramework>
    <LangVersion>latest</LangVersion>
  </PropertyGroup>
</Project>
`;

const legacyCsproj = (
  name: string,
  extra: string,
  outputType = 'Library',
) => `<?xml version="1.0" encoding="utf-8"?>
<Project ToolsVersion="15.0" DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <Import Project="$(MSBuildExtensionsPath)\\$(MSBuildToolsVersion)\\Microsoft.Common.props" Condition="Exists('$(MSBuildExtensionsPath)\\$(MSBuildToolsVersion)\\Microsoft.Common.props')" />
  <PropertyGroup>
    <Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration>
    <Platform Condition=" '$(Platform)' == '' ">AnyCPU</Platform>
    <OutputType>${outputType}</OutputType>
    <RootNamespace>${name}</RootNamespace>
    <AssemblyName>${name}</AssemblyName>
    <TargetFrameworkVersion>v4.8</TargetFrameworkVersion>
  </PropertyGroup>
${extra}  <Import Project="$(MSBuildToolsPath)\\Microsoft.CSharp.targets" />
</Project>
`;

const resx = (value: string) => `<?xml version="1.0" encoding="utf-8"?>
<root>
  <resheader name="resmimetype"><value>text/microsoft-resx</value></resheader>
  <resheader name="version"><value>2.0</value></resheader>
  <data name="Welcome" xml:space="preserve"><value>${value}</value></data>
</root>
`;

const TESTS_CSPROJ = `<?xml version="1.0" encoding="utf-8"?>
<Project ToolsVersion="14.0" DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <Import Project="..\\..\\packages\\NUnit3TestAdapter.3.17.0\\build\\net35\\NUnit3TestAdapter.props" Condition="Exists('..\\..\\packages\\NUnit3TestAdapter.3.17.0\\build\\net35\\NUnit3TestAdapter.props')" />
  <Import Project="$(MSBuildExtensionsPath)\\$(MSBuildToolsVersion)\\Microsoft.Common.props" Condition="Exists('$(MSBuildExtensionsPath)\\$(MSBuildToolsVersion)\\Microsoft.Common.props')" />
  <PropertyGroup>
    <Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration>
    <Platform Condition=" '$(Platform)' == '' ">AnyCPU</Platform>
    <ProjectTypeGuids>{3AC096D0-A1C2-E12C-1390-A8335801FDAB};{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}</ProjectTypeGuids>
    <OutputType>Library</OutputType>
    <RootNamespace>Tailspin.Intranet.Tests</RootNamespace>
    <AssemblyName>Tailspin.Intranet.Tests</AssemblyName>
    <TargetFrameworkVersion>v4.6</TargetFrameworkVersion>
  </PropertyGroup>
  <PropertyGroup Condition=" '$(Configuration)|$(Platform)' == 'Debug|AnyCPU' ">
    <OutputPath>bin\\Debug\\</OutputPath>
  </PropertyGroup>
  <ItemGroup>
    <Reference Include="nunit.framework, Version=3.13.3.0, Culture=neutral, PublicKeyToken=2638cd05610744eb, processorArchitecture=MSIL">
      <HintPath>..\\..\\packages\\NUnit.3.13.3\\lib\\net45\\nunit.framework.dll</HintPath>
    </Reference>
    <Reference Include="System" />
  </ItemGroup>
  <ItemGroup>
    <Compile Include="ReportServiceTests.cs" />
  </ItemGroup>
  <ItemGroup>
    <None Include="packages.config" />
  </ItemGroup>
  <ItemGroup>
    <ProjectReference Include="..\\..\\src\\Tailspin.Intranet.Core\\Tailspin.Intranet.Core.csproj" />
  </ItemGroup>
  <Import Project="$(MSBuildToolsPath)\\Microsoft.CSharp.targets" />
</Project>
`;

const REPORT_SERVICE_TESTS_CS = `using System.Linq;
using NUnit.Framework;
using Tailspin.Intranet.Core.Reports;

namespace Tailspin.Intranet.Tests
{
    [TestFixture]
    public class ReportServiceTests
    {
        [Test]
        public void Latest_is_empty_at_first()
        {
            var service = new ReportService();
            Assert.That(service.Latest(10), Is.Empty);
        }

        [TestCase(1)]
        [TestCase(25)]
        public void Latest_never_returns_more_than_asked(int count)
        {
            var service = new ReportService();
            Assert.That(service.Latest(count).Count(), Is.LessThanOrEqualTo(count));
        }

        [Test]
        public void Titles_have_no_hidden_characters()
        {
            Assert.That(ReportService.MonthlyTitle, Does.Not.Contain("\\u00a0"));
        }
    }
}
`;

const SITE_WEB_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <appSettings>
    <add key="Reports.MaxResults" value="100" />
  </appSettings>
  <system.web>
    <compilation debug="true" targetFramework="4.6" />
  </system.web>
  <system.serviceModel>
    <services>
      <service name="Reports">
        <endpoint address="" binding="basicHttpBinding" contract="IReports" />
      </service>
    </services>
    <serviceHostingEnvironment multipleSiteBindingsEnabled="true" />
  </system.serviceModel>
</configuration>
`;

const SLN = `Microsoft Visual Studio Solution File, Format Version 12.00
# Visual Studio Version 17
${[
  ['FAE04EC0-301F-11D3-BF4B-00C04F79EFBC', WEB],
  ['FAE04EC0-301F-11D3-BF4B-00C04F79EFBC', CORE],
  ['FAE04EC0-301F-11D3-BF4B-00C04F79EFBC', RESOURCES],
  ['9A19103F-16F7-4668-BE54-9A1E7A4F7556', CONTRACTS],
  ['FAE04EC0-301F-11D3-BF4B-00C04F79EFBC', ADMIN],
  ['00D1A9C2-B5F0-4AF3-8072-F6C62B433612', DATABASE],
  ['E24C65DC-7377-472B-9ABA-BC803B73C61A', SITE],
  ['FAE04EC0-301F-11D3-BF4B-00C04F79EFBC', TESTS],
]
  .map(
    ([kind, path], i) =>
      `Project("{${kind}}") = "${path.split('/')[1]}", "${path.replace(/\//g, '\\')}", "{6D3A1F52-7B1C-4E8E-9C2A-1F0B6E2D4A1${i}}"\nEndProject`,
  )
  .join('\n')}
Global
	GlobalSection(SolutionConfigurationPlatforms) = preSolution
		Debug|Any CPU = Debug|Any CPU
		Release|Any CPU = Release|Any CPU
	EndGlobalSection
EndGlobal
`;

/** Contents of the demo files that are opened (the others are empty). */
export const NETFX_CONTENTS: Record<string, string> = {
  ...WF3_CONTENTS,
  '.editorconfig': NETFX_EDITORCONFIG,
  'README.md':
    '# Tailspin.Intranet\n\nIntranet of Tailspin Toys: ASP.NET MVC 5 on .NET Framework 4.8.\n\nOn macOS and Linux, Baku compile-checks it with the .NET SDK alone.\n',
  [WEB]: WEB_CSPROJ,
  'src/Tailspin.Intranet.Web/Controllers/HomeController.cs': HOME_CONTROLLER_CS,
  'src/Tailspin.Intranet.Core/Reports/ReportService.cs': REPORT_SERVICE_CS,
  'src/Tailspin.Intranet.Core/packages.config': PACKAGES_CONFIG,
  [CONTRACTS]: CONTRACTS_CSPROJ,
  [TESTS]: TESTS_CSPROJ,
  'tests/Tailspin.Intranet.Tests/ReportServiceTests.cs': REPORT_SERVICE_TESTS_CS,
  'tests/Tailspin.Intranet.Tests/packages.config': `<?xml version="1.0" encoding="utf-8"?>
<packages>
  <package id="NUnit" version="3.13.3" targetFramework="net46" />
  <package id="NUnit3TestAdapter" version="3.17.0" targetFramework="net46" />
</packages>
`,
  [`${SITE}Web.config`]: SITE_WEB_CONFIG,
  [`${SITE}Reports.svc`]:
    '<%@ ServiceHost Language="C#" Debug="true" Service="Reports" CodeBehind="~/App_Code/Reports.cs" %>\n',
  [`${SITE}App_Code/IReports.cs`]: `using System.ServiceModel;

[ServiceContract]
public interface IReports
{
    [OperationContract]
    string[] Latest(int count);
}
`,
  [`${SITE}App_Code/Reports.cs`]: `using System.Linq;
using Tailspin.Intranet.Core.Reports;

public class Reports : IReports
{
    public string[] Latest(int count) =>
        new ReportService().Latest(count).Select(r => r.Title).ToArray();
}
`,
  'Tailspin.Intranet.sln': SLN,
  'src/Tailspin.Intranet.Web/Global.asax':
    '<%@ Application Codebehind="Global.asax.cs" Inherits="Tailspin.Intranet.Web.MvcApplication" Language="C#" %>\n',
  'src/Tailspin.Intranet.Web/Global.asax.cs': `using System.Web.Mvc;
using System.Web.Routing;

namespace Tailspin.Intranet.Web
{
    public class MvcApplication : System.Web.HttpApplication
    {
        protected void Application_Start()
        {
            AreaRegistration.RegisterAllAreas();
            RouteTable.Routes.MapRoute("Default", "{controller}/{action}/{id}",
                new { controller = "Home", action = "Index", id = UrlParameter.Optional });
        }
    }
}
`,
  'src/Tailspin.Intranet.Web/Web.config': `<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <appSettings>
    <add key="Environment" value="Development" />
    <add key="Reports.PageSize" value="25" />
    <add key="Feature.NewDashboard" value="true" />
  </appSettings>
  <connectionStrings>
    <add name="Intranet" connectionString="Server=(localdb)\\MSSQLLocalDB;Database=Intranet;Integrated Security=True" providerName="System.Data.SqlClient" />
  </connectionStrings>
  <system.web>
    <compilation debug="true" targetFramework="4.8" />
    <httpRuntime targetFramework="4.8" />
    <customErrors mode="Off" />
  </system.web>
</configuration>
`,
  'src/Tailspin.Intranet.Web/Web.Debug.config': `<?xml version="1.0" encoding="utf-8"?>
<configuration xmlns:xdt="http://schemas.microsoft.com/XML-Document-Transform">
</configuration>
`,
  'src/Tailspin.Intranet.Web/Web.Release.config': `<?xml version="1.0" encoding="utf-8"?>
<configuration xmlns:xdt="http://schemas.microsoft.com/XML-Document-Transform">
  <appSettings>
    <add key="Environment" value="Production" xdt:Transform="SetAttributes" xdt:Locator="Match(key)" />
    <add key="Feature.NewDashboard" xdt:Transform="Remove" xdt:Locator="Match(key)" />
    <add key="Telemetry.Enabled" value="true" xdt:Transform="Insert" />
  </appSettings>
  <connectionStrings>
    <add name="Intranet" connectionString="Server=sql-prod-01;Database=Intranet;Integrated Security=True" xdt:Transform="SetAttributes(connectionString)" xdt:Locator="Match(name)" />
  </connectionStrings>
  <system.web>
    <compilation xdt:Transform="RemoveAttributes(debug)" />
    <customErrors mode="RemoteOnly" defaultRedirect="~/Error" xdt:Transform="Replace" />
  </system.web>
</configuration>
`,
  'src/Tailspin.Intranet.Web/Scripts/app/app.module.js': `(function () {
    'use strict';

    angular.module('intranet', ['ngRoute'])
        .config(['$routeProvider', function ($routeProvider) {
            $routeProvider.when('/reports', {
                templateUrl: 'Scripts/app/reports/reports.html',
                controller: 'ReportsController',
                controllerAs: 'vm'
            });
        }]);
})();
`,
  'src/Tailspin.Intranet.Web/Scripts/app/reports/reports.controller.js': `(function () {
    'use strict';

    angular.module('intranet').controller('ReportsController', ReportsController);

    ReportsController.$inject = ['reportService'];

    function ReportsController(reportService) {
        var vm = this;
        vm.reports = [];
        reportService.list().then(function (reports) { vm.reports = reports; });
    }
})();
`,
  'src/Tailspin.Intranet.Web/Scripts/app/reports/reports.html': `<section ng-controller="ReportsController as vm">
    <h2>Reports</h2>
    <report-list reports="vm.reports" on-open="vm.open(report)"></report-list>
    <p>{{ vm.reports.length | number }} reports</p>
</section>
`,
  'src/Tailspin.Intranet.Web/Scripts/app/reports/report-list.component.js': `(function () {
    'use strict';

    angular.module('intranet').component('reportList', {
        templateUrl: 'Scripts/app/reports/report-list.html',
        bindings: { reports: '<', onOpen: '&' },
        controller: function () { }
    });
})();
`,
  'src/Tailspin.Intranet.Web/Scripts/app/reports/report-list.html': `<ul class="reports">
    <li ng-repeat="report in $ctrl.reports" ng-click="$ctrl.onOpen({ report: report })">
        {{ report.title }} — {{ report.createdAt | date:'shortDate' }}
    </li>
</ul>
`,
  'src/Tailspin.Intranet.Web/Scripts/app/reports/report.service.js': `(function () {
    'use strict';

    angular.module('intranet').factory('reportService', ['$http', function ($http) {
        return {
            list: function () {
                return $http.get('/api/reports').then(function (r) { return r.data; });
            }
        };
    }]);
})();
`,
  'src/Tailspin.Intranet.Web/Views/Home/Index.cshtml':
    '@model IEnumerable<Tailspin.Intranet.Contracts.ReportRequest>\n<h1>@Tailspin.Intranet.Resources.Strings.Welcome</h1>\n',
  [CORE]: legacyCsproj(
    'Tailspin.Intranet.Core',
    `  <ItemGroup>
    <Reference Include="System" />
    <Reference Include="Newtonsoft.Json">
      <HintPath>..\\..\\packages\\Newtonsoft.Json.13.0.3\\lib\\net45\\Newtonsoft.Json.dll</HintPath>
    </Reference>
  </ItemGroup>
  <ItemGroup>
    <Compile Include="Reports\\ReportService.cs" />
    <None Include="packages.config" />
  </ItemGroup>
`,
  ),
  [RESOURCES]: legacyCsproj(
    'Tailspin.Intranet.Resources',
    `  <ItemGroup>
    <EmbeddedResource Include="Strings.resx" />
    <EmbeddedResource Include="Strings.fr.resx" />
    <EmbeddedResource Include="Strings.de.resx" />
  </ItemGroup>
`,
  ),
  'src/Tailspin.Intranet.Resources/Strings.resx': resx('Welcome to the intranet'),
  'src/Tailspin.Intranet.Resources/Strings.fr.resx': resx('Bienvenue sur l’intranet'),
  'src/Tailspin.Intranet.Resources/Strings.de.resx': resx('Willkommen im Intranet'),
  'src/Tailspin.Intranet.Contracts/ReportRequest.cs': `using System;

namespace Tailspin.Intranet.Contracts
{
    public sealed class ReportRequest
    {
        public int Id { get; set; }
        public string Title { get; set; }
        public DateTime CreatedAt { get; set; }
    }
}
`,
  [ADMIN]: legacyCsproj(
    'Tailspin.Intranet.Admin',
    `  <PropertyGroup>
    <ProjectTypeGuids>{60dc8134-eba5-43b8-bcc9-bb4bc16c2548};{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}</ProjectTypeGuids>
  </PropertyGroup>
  <ItemGroup>
    <ApplicationDefinition Include="App.xaml" />
    <Page Include="MainWindow.xaml" />
    <Compile Include="MainWindow.xaml.cs">
      <DependentUpon>MainWindow.xaml</DependentUpon>
    </Compile>
  </ItemGroup>
`,
    'WinExe',
  ),
  'tools/Tailspin.Intranet.Admin/App.xaml':
    '<Application x:Class="Tailspin.Intranet.Admin.App"\n             xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"\n             xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"\n             StartupUri="MainWindow.xaml" />\n',
  'tools/Tailspin.Intranet.Admin/MainWindow.xaml':
    '<Window x:Class="Tailspin.Intranet.Admin.MainWindow"\n        xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"\n        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"\n        Title="Tailspin admin" Width="640" Height="400">\n  <TextBlock x:Name="Status" Margin="12" />\n</Window>\n',
  'tools/Tailspin.Intranet.Admin/MainWindow.xaml.cs': `using System.Windows;

namespace Tailspin.Intranet.Admin
{
    public partial class MainWindow : Window
    {
        public MainWindow()
        {
            InitializeComponent();
            Status.Text = "Ready";
        }
    }
}
`,
  [DATABASE]: `<?xml version="1.0" encoding="utf-8"?>
<Project DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003" ToolsVersion="4.0">
  <PropertyGroup>
    <Name>Tailspin.Intranet.Database</Name>
    <DSP>Microsoft.Data.Tools.Schema.Sql.Sql160DatabaseSchemaProvider</DSP>
  </PropertyGroup>
  <ItemGroup>
    <Build Include="Tables\\Report.sql" />
  </ItemGroup>
  <Import Project="$(MSBuildExtensionsPath)\\Microsoft\\VisualStudio\\v$(VisualStudioVersion)\\SSDT\\Microsoft.Data.Tools.Schema.SqlTasks.targets" />
</Project>
`,
  'db/Tailspin.Intranet.Database/Tables/Report.sql':
    'CREATE TABLE [dbo].[Report]\n(\n    [Id] INT NOT NULL PRIMARY KEY,\n    [Title] NVARCHAR(200) NOT NULL,\n    [CreatedAt] DATETIME2 NOT NULL\n);\n',
};
