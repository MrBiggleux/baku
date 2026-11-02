//! Real `dotnet build` through `baku_core::process` and the kit's `dotnet-build` profile: a
//! console project with one error and one warning. Needs a .NET 8 SDK or newer, and takes a few
//! seconds: ignored by default (`cargo test -p baku-core --test dotnet_build -- --ignored`), to
//! run by hand on each system (Windows: paths with a drive letter, `dotnet.exe`).

use std::sync::mpsc;
use std::sync::Mutex;
use std::time::Duration;

use baku_core::dotnet::locate;
use baku_core::process::{OutputEntry, ProcessEvent, Processes};
use baku_core::tasks::{dotnet_build_spec, BuildAction};

#[test]
#[ignore = "needs a .NET SDK; run by hand"]
fn builds_a_real_project_and_reads_its_diagnostics() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("no .NET SDK: skipped");
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("App.csproj"),
        r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net8.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
  </PropertyGroup>
</Project>
"#,
    )
    .unwrap();
    // CS8602 (warning: possible null dereference), CS0029 (error: string to int).
    std::fs::write(
        dir.path().join("Program.cs"),
        "string? s = null;\nConsole.WriteLine(s.Length);\nint x = \"a\";\n",
    )
    .unwrap();

    let (tx, rx) = mpsc::channel();
    let tx = Mutex::new(tx);
    let processes = Processes::new(move |event| {
        let _ = tx.lock().unwrap().send(event);
    });
    let spec = dotnet_build_spec(
        &dotnet.executable,
        BuildAction::Build,
        &dir.path().join("App.csproj"),
        Some("Debug|Any CPU"),
        dir.path(),
    );
    let id = processes.start("tab", spec).unwrap();
    let mut entries: Vec<OutputEntry> = Vec::new();
    let exit = loop {
        match rx
            .recv_timeout(Duration::from_secs(300))
            .expect("build event")
        {
            ProcessEvent::Output { entries: batch, .. } => entries.extend(batch),
            ProcessEvent::Exit { id: from, exit } => {
                assert_eq!(from, id);
                break exit;
            }
        }
    };
    for entry in &entries {
        eprintln!("{:?} {}", entry.level, entry.text);
    }
    assert_eq!(exit.code, Some(1));
    let error = entries
        .iter()
        .find(|e| e.code.as_deref() == Some("CS0029"))
        .expect("CS0029");
    assert_eq!(error.level.as_deref(), Some("ERROR"));
    assert_eq!((error.line, error.column), (Some(3), Some(9)));
    let program = dir.path().join("Program.cs").canonicalize().unwrap();
    let file = std::path::Path::new(error.file.as_deref().unwrap())
        .canonicalize()
        .unwrap();
    assert_eq!(file, program);
    assert!(error.project.as_deref().unwrap().ends_with("App.csproj"));
    let warning = entries
        .iter()
        .find(|e| e.code.as_deref() == Some("CS8602"))
        .expect("CS8602");
    assert_eq!(warning.level.as_deref(), Some("WARN"));
    assert!(entries
        .iter()
        .any(|e| e.text.contains("Build FAILED") && e.level.as_deref() == Some("ERROR")));
}
