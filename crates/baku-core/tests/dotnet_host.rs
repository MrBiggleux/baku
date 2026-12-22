//! End to end: builds the real .NET workspace host, starts it on a temporary SDK-style
//! solution and evaluates its projects through the protocol. Skipped (with a message) when no
//! .NET SDK is installed.

use std::path::{Path, PathBuf};
use std::process::Command;

use baku_core::dotnet::{
    locate, DotnetInstall, EvaluateRequest, EvaluationCache, EvaluationKey, HostProcess, HOST_DLL,
};
use baku_core::ErrorCode;

/// Builds the host into the test's temporary target folder (incremental after the first run).
fn build_host(dotnet: &DotnetInstall) -> PathBuf {
    let out = Path::new(env!("CARGO_TARGET_TMPDIR")).join("workspace-host");
    let project = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../dotnet/Baku.WorkspaceHost/Baku.WorkspaceHost.csproj");
    let output = Command::new(&dotnet.executable)
        .args(["build", "-c", "Release", "--nologo", "-v", "q", "-o"])
        .arg(&out)
        .arg(&project)
        .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
        .env("DOTNET_NOLOGO", "1")
        .output()
        .expect("dotnet build");
    assert!(
        output.status.success(),
        "the workspace host does not build:\n{}",
        String::from_utf8_lossy(&output.stdout)
    );
    out.join(HOST_DLL)
}

fn write(root: &Path, relative: &str, content: &str) {
    let path = root.join(relative);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, content).unwrap();
}

#[test]
fn evaluates_projects_with_the_real_host() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("skipped: no .NET SDK installed");
        return;
    };
    let host_dll = build_host(&dotnet);

    let work = tempfile::tempdir().unwrap();
    let root = work.path();
    write(
        root,
        "Directory.Build.props",
        "<Project><PropertyGroup><Nullable>enable</Nullable></PropertyGroup></Project>",
    );
    write(
        root,
        "Directory.Packages.props",
        r#"<Project>
  <PropertyGroup><ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally></PropertyGroup>
  <ItemGroup><PackageVersion Include="Serilog" Version="4.1.0" /></ItemGroup>
</Project>"#,
    );
    write(
        root,
        "src/Shop.Api/Shop.Api.csproj",
        r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup><TargetFrameworks>net8.0;netstandard2.0</TargetFrameworks></PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Serilog" />
    <ProjectReference Include="..\Shop.Domain\Shop.Domain.csproj" />
  </ItemGroup>
</Project>"#,
    );
    write(
        root,
        "src/Shop.Domain/Shop.Domain.csproj",
        r#"<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>"#,
    );
    write(
        root,
        "Shop.slnx",
        r#"<Solution><Folder Name="/src/"><Project Path="src/Shop.Api/Shop.Api.csproj" /><Project Path="src/Shop.Domain/Shop.Domain.csproj" /></Folder></Solution>"#,
    );

    let host = HostProcess::start(&dotnet, &host_dll, root).expect("host started");
    assert!(host.is_running());
    let msbuild = host.info.msbuild.clone().expect("MSBuild located");
    assert!(msbuild.version.chars().next().unwrap().is_ascii_digit());

    let solution = host.load_solution(&root.join("Shop.slnx")).unwrap();
    assert_eq!(solution.format, "slnx");
    assert_eq!(solution.projects.len(), 2);

    let requests: Vec<_> = [
        "src/Shop.Api/Shop.Api.csproj",
        "src/Shop.Domain/Shop.Domain.csproj",
    ]
    .iter()
    .map(|path| EvaluateRequest {
        path: (*path).into(),
        ..Default::default()
    })
    .collect();
    let result = host
        .evaluate_many(&requests, Some(&root.join("Shop.slnx")), Some("Debug"))
        .unwrap();
    let api = &result.projects[0];
    assert_eq!(api.error, None);
    assert_eq!(api.target_frameworks, vec!["net8.0", "netstandard2.0"]);
    let serilog = api
        .package_references
        .iter()
        .find(|p| p.name == "Serilog")
        .unwrap();
    assert_eq!(serilog.version.as_deref(), Some("4.1.0"));
    assert!(serilog.central);
    assert_eq!(
        api.project_references,
        vec!["../Shop.Domain/Shop.Domain.csproj"]
    );
    assert!(api
        .imports
        .iter()
        .any(|i| i.ends_with("Directory.Build.props")));
    assert_eq!(result.projects[1].nullable.as_deref(), Some("enable"));

    // Properties window (issue #33): origin of a value, then a write in the project file.
    let domain = root.join("src/Shop.Domain/Shop.Domain.csproj");
    let props = host.project_properties(&domain, None).unwrap();
    let nullable = props["properties"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "Nullable")
        .unwrap();
    assert_eq!(nullable["origin"]["kind"], "import");
    let written = host
        .set_project_properties(
            &domain,
            None,
            &serde_json::json!({ "changes": [{ "name": "RootNamespace", "value": "Shop" }] }),
        )
        .unwrap();
    assert_eq!(written["written"].as_array().unwrap().len(), 1);
    assert!(std::fs::read_to_string(&domain)
        .unwrap()
        .contains("<RootNamespace>Shop</RootNamespace>"));

    // Properties of a file: embedded, then read again; an SDK-style project lists no file.
    let logo = root.join("src/Shop.Domain/logo.svg");
    std::fs::write(&logo, "<svg />").unwrap();
    let file = host.file_properties(&domain, None, &logo).unwrap();
    assert_eq!(file["buildAction"], "None");
    let edit = serde_json::json!({
        "buildAction": "EmbeddedResource",
        "metadata": { "CopyToOutputDirectory": "PreserveNewest" },
    });
    let set = host
        .set_file_properties(&domain, None, &logo, &edit)
        .unwrap();
    assert_eq!(set["properties"]["manifestName"], "Shop.logo.svg");
    let file = host.file_properties(&domain, None, &logo).unwrap();
    assert_eq!(file["buildAction"], "EmbeddedResource");
    assert_eq!(file["copyToOutputDirectory"], "PreserveNewest");
    let included = host.include_files(&domain, None, &[logo]).unwrap();
    assert_eq!(included["written"].as_array().unwrap().len(), 0);

    // Solution editing (issue #34): a folder added, written back as .slnx.
    let edited = host
        .edit_solution(
            &root.join("Shop.slnx"),
            &serde_json::json!([{ "op": "addFolder", "folder": "/tests/" }]),
        )
        .unwrap();
    assert!(edited.folders.iter().any(|f| f.path == "/tests/"));

    // The cache then serves the same evaluation without the host.
    let cache = EvaluationCache::new(root.join(".cache"), Some(dotnet.sdk_dir()));
    let project = root.join("src/Shop.Api/Shop.Api.csproj");
    let key = EvaluationKey {
        project: &project,
        solution: None,
        configuration: Some("Debug"),
        target_framework: None,
    };
    cache.put(&key, api);
    assert_eq!(
        cache.get(&key, &api.path).unwrap().target_frameworks,
        api.target_frameworks
    );

    host.stop();
    assert!(!host.is_running());
}

#[test]
fn reports_a_missing_host() {
    let Some(dotnet) = locate() else {
        eprintln!("skipped: no dotnet installed");
        return;
    };
    let work = tempfile::tempdir().unwrap();
    let error = HostProcess::start(&dotnet, &work.path().join(HOST_DLL), work.path())
        .err()
        .unwrap();
    assert_eq!(error.code, ErrorCode::DotnetHostMissing);
}
