//! End to end: the NuGet manager (issue #35) through the real workspace host, as Baku calls it
//! (`HostProcess::call_cancellable`, the `nuget/*` methods passed through): installed packages
//! with central package management, an edit, a cancelled request. Offline (no feed is asked).
//! Skipped (with a message) when no .NET SDK is installed.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use baku_core::dotnet::nuget::{is_method, timeout};
use baku_core::dotnet::{locate, DotnetInstall, HostProcess, HOST_DLL};
use serde_json::json;

/// Builds the host (and its NuGet plugin, into `nuget/`) in the test's temporary target folder.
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
fn manages_packages_through_the_real_host() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("skipped: no .NET SDK installed");
        return;
    };
    let host_dll = build_host(&dotnet);
    assert!(host_dll
        .parent()
        .unwrap()
        .join("nuget")
        .join("Baku.WorkspaceHost.NuGet.dll")
        .is_file());

    let work = tempfile::tempdir().unwrap();
    let root = work.path();
    write(
        root,
        "Directory.Packages.props",
        r#"<Project>
  <PropertyGroup><ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally></PropertyGroup>
  <ItemGroup>
    <PackageVersion Include="Serilog" Version="4.1.0" />
  </ItemGroup>
</Project>"#,
    );
    write(
        root,
        "src/App/App.csproj",
        r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup>
  <ItemGroup>
    <!-- Logging -->
    <PackageReference Include="Serilog" />
  </ItemGroup>
</Project>"#,
    );
    write(
        root,
        "nuget.config",
        r#"<configuration><packageSources><clear /><add key="local" value="feed" /></packageSources></configuration>"#,
    );
    std::fs::create_dir_all(root.join("feed")).unwrap();

    let host = HostProcess::start(&dotnet, &host_dll, root).expect("host starts");
    let never = AtomicBool::new(false);
    let call = |method: &str, params: serde_json::Value| {
        assert!(is_method(method));
        host.call_cancellable(method, params, timeout(method), &never)
    };

    let sources = call("nuget/sources", json!({ "root": root })).unwrap();
    assert_eq!(sources["sources"][0]["name"], "local");
    assert_eq!(sources["sources"][0]["hasCredentials"], false);

    let project = root.join("src/App/App.csproj");
    let read = call("nuget/projects", json!({ "projects": [project] })).unwrap();
    let app = &read["projects"][0];
    assert_eq!(app["style"], "central");
    assert_eq!(app["packages"][0]["id"], "Serilog");
    assert_eq!(app["packages"][0]["version"], "4.1.0");

    let edit = call(
        "nuget/edit",
        json!({ "operations": [
            { "project": project, "action": "update", "id": "Serilog", "version": "4.2.0" },
            { "project": project, "action": "install", "id": "Polly", "version": "8.4.2" },
        ] }),
    )
    .unwrap();
    assert_eq!(edit["restore"][0], project.to_string_lossy().as_ref());
    let props = std::fs::read_to_string(root.join("Directory.Packages.props")).unwrap();
    assert!(props.contains(r#"<PackageVersion Include="Serilog" Version="4.2.0" />"#));
    assert!(props.contains(r#"<PackageVersion Include="Polly" Version="8.4.2" />"#));
    let csproj = std::fs::read_to_string(&project).unwrap();
    assert!(csproj.contains("<!-- Logging -->"));
    assert!(csproj.contains(r#"<PackageReference Include="Polly" />"#));

    // A search on an empty local feed answers nothing; an invalid edit is refused.
    let search = call(
        "nuget/search",
        json!({ "root": root, "query": "x", "prerelease": false }),
    )
    .unwrap();
    assert_eq!(search["packages"].as_array().unwrap().len(), 0);
    let refused = call(
        "nuget/edit",
        json!({ "operations": [{ "project": project, "action": "install", "id": "bad id", "version": "1.0.0" }] }),
    )
    .unwrap_err();
    assert_eq!(refused.code, baku_core::ErrorCode::DotnetHostFailed);

    // A request cancelled by the caller is cancelled on the host too.
    let cancelled = AtomicBool::new(true);
    let error = host
        .call_cancellable(
            "nuget/projects",
            json!({ "projects": [project] }),
            Duration::from_secs(30),
            &cancelled,
        )
        .unwrap_err();
    assert_eq!(error.code, baku_core::ErrorCode::Cancelled);
    host.stop();
}
