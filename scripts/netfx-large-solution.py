#!/usr/bin/env python3
"""A large legacy .NET Framework solution for crates/baku-core/tests/netfx_large.rs.

Usage: python3 scripts/netfx-large-solution.py <folder> [projects=120] [files=40]

Projects in the Visual Studio 2017 format (`ToolsVersion`, `<Compile>` items), half on v4.6 and
half on v4.8, each referencing the two before it; every tenth one is an NUnit 3 test project with
a `packages.config` whose package is downloaded from nuget.org into the solution's `packages`
folder, as `nuget restore` would. Fictitious names only.
"""
import io
import os
import shutil
import sys
import urllib.request
import uuid
import zipfile

NUNIT = "https://api.nuget.org/v3-flatcontainer/nunit/3.13.3/nunit.3.13.3.nupkg"


def main():
    root = sys.argv[1]
    count = int(sys.argv[2]) if len(sys.argv) > 2 else 120
    files = int(sys.argv[3]) if len(sys.argv) > 3 else 40
    shutil.rmtree(root, ignore_errors=True)
    os.makedirs(root)
    with urllib.request.urlopen(NUNIT) as response:
        zipfile.ZipFile(io.BytesIO(response.read())).extractall(f"{root}/packages/NUnit.3.13.3")
    sln = ["Microsoft Visual Studio Solution File, Format Version 12.00", "# Visual Studio Version 17"]
    for i in range(count):
        name = f"Contoso.Module{i:03d}"
        folder = f"{root}/src/{name}"
        os.makedirs(folder)
        test = i % 10 == 9
        references = "".join(
            f'    <ProjectReference Include="..\\Contoso.Module{j:03d}\\Contoso.Module{j:03d}.csproj" />\n'
            for j in (i - 1, i - 2)
            if j >= 0
        )
        compile_items = "".join(f'    <Compile Include="Class{k}.cs" />\n' for k in range(files))
        nunit = (
            '    <Reference Include="nunit.framework"><HintPath>..\\..\\packages\\NUnit.3.13.3\\lib\\net45\\nunit.framework.dll</HintPath></Reference>\n'
            if test
            else ""
        )
        with open(f"{folder}/{name}.csproj", "w") as project:
            project.write(f"""<?xml version="1.0" encoding="utf-8"?>
<Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <Import Project="$(MSBuildExtensionsPath)\\$(MSBuildToolsVersion)\\Microsoft.Common.props" Condition="Exists('$(MSBuildExtensionsPath)\\$(MSBuildToolsVersion)\\Microsoft.Common.props')" />
  <PropertyGroup>
    <Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration>
    <Platform Condition=" '$(Platform)' == '' ">AnyCPU</Platform>
    <OutputType>Library</OutputType>
    <RootNamespace>{name}</RootNamespace>
    <AssemblyName>{name}</AssemblyName>
    <TargetFrameworkVersion>{"v4.6" if i % 2 else "v4.8"}</TargetFrameworkVersion>
  </PropertyGroup>
  <PropertyGroup Condition=" '$(Configuration)|$(Platform)' == 'Debug|AnyCPU' "><OutputPath>bin\\Debug\\</OutputPath></PropertyGroup>
  <ItemGroup>
    <Reference Include="System" /><Reference Include="System.Core" /><Reference Include="System.Data" /><Reference Include="System.Xml" />
{nunit}  </ItemGroup>
  <ItemGroup>
{compile_items}  </ItemGroup>
  <ItemGroup>
{references}  </ItemGroup>
  <Import Project="$(MSBuildToolsPath)\\Microsoft.CSharp.targets" />
</Project>
""")
        if test:
            with open(f"{folder}/packages.config", "w") as packages:
                packages.write('<packages><package id="NUnit" version="3.13.3" targetFramework="net46" /></packages>')
        for k in range(files):
            using = "using NUnit.Framework;" if test and k == 0 else ""
            method = (
                "[Test] public void Works() { Assert.That(Values(3).Count(), Is.EqualTo(3)); }"
                if test and k == 0
                else ""
            )
            with open(f"{folder}/Class{k}.cs", "w") as source:
                source.write(f"""using System;
using System.Linq;
using System.Collections.Generic;
{using}
namespace {name}
{{
    public class Class{k}
    {{
        public int Id {{ get; set; }}
        public string Name {{ get; set; }}
        public IEnumerable<int> Values(int count) => Enumerable.Range(0, count).Select(v => v * {k});
        public override string ToString() => $"{{Id}} {{Name}}";
        {method}
    }}
}}
""")
        guid = str(uuid.UUID(int=i + 1)).upper()
        sln.append(
            f'Project("{{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}}") = "{name}", "src\\{name}\\{name}.csproj", "{{{guid}}}"\nEndProject'
        )
    sln += ["Global", "\tGlobalSection(SolutionConfigurationPlatforms) = preSolution",
            "\t\tDebug|Any CPU = Debug|Any CPU", "\tEndGlobalSection", "EndGlobal", ""]
    with open(f"{root}/Large.sln", "w") as solution:
        solution.write("\n".join(sln))


if __name__ == "__main__":
    main()
