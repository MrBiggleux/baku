//! Integration test of the C# language server on a legacy .NET Framework project (a
//! `packages.config` NUnit 3 project targeting v4.6, as Visual Studio 2015 created them): the
//! .NET SDK alone has no reference assemblies for it, so Roslyn LS loads it without `mscorlib`
//! and every type is unknown. Baku downloads them (`netfx::language_service`) and gives them to
//! the server's build hosts; an undefined name typed in a test is then the only error, and the
//! load problems Roslyn logs reach the UI (`LspEvent::LoadProblems`).
//!
//! Skipped like tests/roslyn.rs (`BAKU_ROSLYN_DLL` or `BAKU_TOOLS_DIR`, a .NET 10 runtime); needs
//! nuget.org (reference assemblies, NUnit).

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::dotnet::netfx;
use baku_core::lsp::{roslyn, EventSink, LspEvent, LspManager, ServerState, Starter};
use baku_core::tools::Manifest;

const PROJECT: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <Import Project="$(MSBuildExtensionsPath)\$(MSBuildToolsVersion)\Microsoft.Common.props" Condition="Exists('$(MSBuildExtensionsPath)\$(MSBuildToolsVersion)\Microsoft.Common.props')" />
  <PropertyGroup>
    <Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration>
    <Platform Condition=" '$(Platform)' == '' ">AnyCPU</Platform>
    <OutputType>Library</OutputType>
    <RootNamespace>LegacyTests</RootNamespace>
    <AssemblyName>LegacyTests</AssemblyName>
    <TargetFrameworkVersion>v4.6</TargetFrameworkVersion>
    <VisualStudioVersion Condition="'$(VisualStudioVersion)' == ''">10.0</VisualStudioVersion>
    <VSToolsPath Condition="'$(VSToolsPath)' == ''">$(MSBuildExtensionsPath32)\Microsoft\VisualStudio\v$(VisualStudioVersion)</VSToolsPath>
  </PropertyGroup>
  <PropertyGroup Condition=" '$(Configuration)|$(Platform)' == 'Debug|AnyCPU' ">
    <OutputPath>bin\Debug\</OutputPath>
  </PropertyGroup>
  <ItemGroup>
    <Reference Include="nunit.framework, Version=3.13.3.0, Culture=neutral, PublicKeyToken=2638cd05610744eb, processorArchitecture=MSIL">
      <HintPath>..\packages\NUnit.3.13.3\lib\net45\nunit.framework.dll</HintPath>
    </Reference>
    <Reference Include="System" />
    <Reference Include="System.Core" />
  </ItemGroup>
  <ItemGroup>
    <Compile Include="CalculatorTests.cs" />
  </ItemGroup>
  <ItemGroup>
    <None Include="packages.config" />
  </ItemGroup>
  <Import Project="$(MSBuildToolsPath)\Microsoft.CSharp.targets" />
  <!-- Unconditional, as the old test project templates wrote it: Visual Studio only. -->
  <Import Project="$(VSToolsPath)\TeamTest\Microsoft.TestTools.targets" />
</Project>
"#;

const PACKAGES: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<packages>
  <package id="NUnit" version="3.13.3" targetFramework="net46" />
</packages>
"#;

const SOLUTION: &str = "Microsoft Visual Studio Solution File, Format Version 12.00
# Visual Studio 14
Project(\"{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}\") = \"LegacyTests\", \"LegacyTests\\LegacyTests.csproj\", \"{8D4C1A33-2B3E-4C55-9C11-0A1B2C3D4E5F}\"
EndProject
Global
\tGlobalSection(SolutionConfigurationPlatforms) = preSolution
\t\tDebug|Any CPU = Debug|Any CPU
\tEndGlobalSection
EndGlobal
";

/// Line 13 (0-based) assigns `testv`, never declared.
const TESTS: &str = "using System;
using System.Linq;
using NUnit.Framework;

namespace LegacyTests
{
    [TestFixture]
    public class CalculatorTests
    {
        [Test]
        public void Adds()
        {
            Assert.AreEqual(3, new[] { 1, 2 }.Sum());
            testv = \"test\";
            Console.WriteLine(\"done\");
        }
    }
}
";

fn server_dll() -> Option<PathBuf> {
    if let Some(dll) = std::env::var_os("BAKU_ROSLYN_DLL") {
        return Some(PathBuf::from(dll));
    }
    let tools = PathBuf::from(std::env::var_os("BAKU_TOOLS_DIR")?);
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).ok()?;
    let spec = manifest.get(roslyn::TOOL)?;
    Some(tools.join(&spec.name).join(&spec.version).join(&spec.entry))
}

#[test]
fn roslyn_loads_a_legacy_net_framework_project() {
    let Some(dll) = server_dll().filter(|p| p.is_file()) else {
        eprintln!("skipped: Roslyn LS not installed (BAKU_ROSLYN_DLL or BAKU_TOOLS_DIR)");
        return;
    };
    let Some(dotnet) = baku_core::dotnet::locate().filter(|d| d.runs("10.0")) else {
        eprintln!("skipped: no .NET 10 runtime for Roslyn LS");
        return;
    };

    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    std::fs::create_dir_all(root.join("LegacyTests")).unwrap();
    std::fs::write(root.join("LegacyTests/LegacyTests.csproj"), PROJECT).unwrap();
    std::fs::write(root.join("LegacyTests/packages.config"), PACKAGES).unwrap();
    std::fs::write(root.join("LegacyTests/CalculatorTests.cs"), TESTS).unwrap();
    let sln = root.join("Legacy.sln");
    std::fs::write(&sln, SOLUTION).unwrap();

    // What the starter of src-tauri/src/lsp.rs does.
    let host = netfx::Host::detect(Some(&dotnet));
    let check = netfx::plan(&sln, &host)
        .unwrap()
        .expect("a .NET Framework project");
    let cache = root.join(".cache");
    let options = netfx::CheckOptions {
        cache: &cache,
        configuration: None,
        host,
        env: netfx::ChainedEnvironment::default(),
    };
    let service = netfx::language_service(&dotnet.executable, &check, &options, false).unwrap();
    let restore = service.restore.as_ref().expect("downloads on first use");
    let start = Instant::now();
    netfx::run_restore(restore).expect("reference assemblies downloaded");
    eprintln!("downloads: {:?}", start.elapsed());
    assert!(
        root.join("packages/NUnit.3.13.3/lib/net45/nunit.framework.dll")
            .is_file(),
        "packages.config package copied into the solution's folder"
    );
    assert!(
        netfx::language_service(&dotnet.executable, &check, &options, false)
            .unwrap()
            .restore
            .is_none()
    );

    let events = Arc::new(Mutex::new(Vec::<LspEvent>::new()));
    let recorded = events.clone();
    let sink: EventSink = Arc::new(move |event| recorded.lock().unwrap().push(event));
    let logs = root.join(".logs");
    let env = service.env.clone();
    let starter: Starter = Arc::new(move |request, _sink| {
        let mut config = roslyn::config(
            &dotnet,
            &dll,
            &request.root,
            &request.workspace,
            &logs,
            &roslyn::Options::default(),
        );
        config
            .env
            .extend(env.iter().map(|(k, v)| (k.clone(), PathBuf::from(v))));
        Ok(config)
    });
    let manager = LspManager::new(HashMap::from([("csharp".to_owned(), starter)]), sink);
    let file = "LegacyTests/CalculatorTests.cs";
    manager
        .open("tab", "csharp", &root, &sln, file, 1, TESTS)
        .expect("server started");

    let wait = |timeout: Duration, found: &dyn Fn(&LspEvent) -> bool| {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            if events.lock().unwrap().iter().any(found) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        false
    };
    assert!(
        wait(Duration::from_secs(180), &|e| matches!(
            e,
            LspEvent::State {
                state: ServerState::Ready,
                ..
            }
        )),
        "projects not loaded"
    );
    // The load problems are reported each time the projects are loaded: none here.
    assert!(wait(Duration::from_secs(10), &|e| matches!(
        e,
        LspEvent::LoadProblems { .. }
    )));
    let problems: Vec<String> = events
        .lock()
        .unwrap()
        .iter()
        .filter_map(|e| match e {
            LspEvent::LoadProblems { problems, .. } => Some(format!("{problems:?}")),
            _ => None,
        })
        .collect();
    assert!(
        !problems.iter().any(|p| p.contains("reference assemblies")),
        "{problems:?}"
    );

    // `testv` is unknown, and nothing else is wrong (`mscorlib`, LINQ and NUnit resolve).
    let diagnostics_of = |e: &LspEvent| match e {
        LspEvent::Diagnostics {
            path, diagnostics, ..
        } if path == file => Some(diagnostics.to_string()),
        _ => None,
    };
    assert!(
        wait(Duration::from_secs(120), &|e| diagnostics_of(e)
            .is_some_and(|d| d.contains("CS0103"))),
        "testv reported"
    );
    let last = events
        .lock()
        .unwrap()
        .iter()
        .rev()
        .find_map(diagnostics_of)
        .unwrap();
    let errors: Vec<&str> = ["CS0518", "CS0012", "CS0246", "CS1061"]
        .into_iter()
        .filter(|code| last.contains(code))
        .collect();
    assert!(errors.is_empty(), "unexpected errors {errors:?}: {last}");
    manager.stop_all();
}
