//! Real compile check of .NET Framework projects outside Windows (issue #37) on the fixture
//! solution `tests/fixtures/netfx` (copied to a temporary folder): a legacy class library with
//! a PackageReference and a French `.resx` (workarounds A, B, C, and D on Linux: one file differs
//! by case), a legacy library with `packages.config`, a legacy web application (F), an
//! SDK-style `net48` library, a legacy WPF tool (E, skipped without Windows desktop support: G),
//! a legacy library with a T4 template transformed on build and an unconditional import of
//! `$(VSToolsPath)\TextTemplating\Microsoft.TextTemplating.targets` (issue #69: stand-ins of
//! Visual Studio's targets, note `BAKU006`) and an SSDT database project (skipped).
//!
//! Needs a .NET SDK and nuget.org, and takes a while (cold restore: about 140 MB): ignored by
//! default, run by hand on Linux and macOS:
//! `cargo test -p baku-core --test netfx_build -- --ignored --nocapture`. Set
//! `BAKU_NETFX_CACHE` to keep the downloaded reference assemblies between runs.

#![cfg(not(windows))]

use std::path::Path;
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use baku_core::dotnet::locate;
use baku_core::dotnet::netfx::{self, ChainedEnvironment, CheckOptions, Host};
use baku_core::process::{ExitInfo, OutputEntry, ProcessEvent, Processes};
use baku_core::tasks::BuildAction;

fn copy_dir(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_dir(&entry.path(), &target);
        } else {
            std::fs::copy(entry.path(), target).unwrap();
        }
    }
}

fn run(
    processes: &Processes,
    rx: &mpsc::Receiver<ProcessEvent>,
    spec: baku_core::process::ProcessSpec,
) -> (Vec<OutputEntry>, ExitInfo) {
    let id = processes.start("tab", spec).unwrap();
    let mut entries = Vec::new();
    loop {
        match rx
            .recv_timeout(Duration::from_secs(600))
            .expect("build event")
        {
            ProcessEvent::Output { entries: batch, .. } => entries.extend(batch),
            ProcessEvent::Exit { id: from, exit } if from == id => return (entries, exit),
            ProcessEvent::Exit { .. } => {}
        }
    }
}

#[test]
#[ignore = "needs a .NET SDK and nuget.org; run by hand"]
fn compile_checks_a_legacy_solution() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("no .NET SDK: skipped");
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    let solution = dir.path().join("solution");
    copy_dir(
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/netfx"),
        &solution,
    );
    let kept_cache = std::env::var_os("BAKU_NETFX_CACHE").map(std::path::PathBuf::from);
    let cache = kept_cache
        .clone()
        .unwrap_or_else(|| dir.path().join("cache"));

    let host = Host::detect(Some(&dotnet));
    eprintln!("host: {host:?}, SDKs {:?}", dotnet.sdks);
    let target = solution.join("Netfx.sln");
    let check = netfx::plan(&target, &host)
        .unwrap()
        .expect("a compile check");
    for project in &check.projects {
        eprintln!(
            "  {} {:?} skipped {:?}",
            project.name, project.frameworks, project.skipped
        );
    }
    let options = CheckOptions {
        cache: &cache,
        configuration: Some("Debug|Any CPU"),
        host,
        env: ChainedEnvironment::default(),
    };

    let (tx, rx) = mpsc::channel();
    let tx = Mutex::new(tx);
    let processes = Processes::new(move |event| {
        let _ = tx.lock().unwrap().send(event);
    });
    let mut timings = Vec::new();
    let mut last = Vec::new();
    for (label, action) in [
        (
            "first build (restore, reference assemblies)",
            BuildAction::Build,
        ),
        ("no-op build", BuildAction::Build),
        ("rebuild", BuildAction::Rebuild),
    ] {
        let spec = netfx::prepare(&dotnet.executable, &target, action, &options)
            .unwrap()
            .unwrap();
        if timings.is_empty() {
            eprintln!("{} {}", spec.program, spec.args.join(" "));
        }
        let start = Instant::now();
        let (entries, exit) = run(&processes, &rx, spec);
        timings.push((label, start.elapsed()));
        for entry in &entries {
            eprintln!("{:?} {}", entry.level, entry.text);
        }
        assert_eq!(exit.code, Some(0), "{label} failed");
        last = entries;
    }
    for (label, time) in &timings {
        eprintln!("{label}: {:.1} s", time.as_secs_f64());
    }

    // Real assemblies in Baku's cache, nothing written in the solution (but `packages/` of the
    // packages.config restore, as Visual Studio does).
    let out = netfx::target_dir(&cache, &target).join("bin");
    for assembly in [
        "Legacy/Debug/Legacy.dll",
        "Legacy/Debug/fr/Legacy.resources.dll",
        "Pc/Debug/Pc.dll",
        "Web/Debug/Web.dll",
        "Modern/Debug/net48/Modern.dll",
        "T4/Debug/T4.dll",
    ] {
        assert!(out.join(assembly).is_file(), "{assembly} missing");
    }
    for project in ["Legacy", "Pc", "Web", "Modern", "T4"] {
        assert!(
            !solution.join(project).join("bin").exists(),
            "{project}/bin written"
        );
        assert!(
            !solution.join(project).join("obj").exists(),
            "{project}/obj written"
        );
    }
    // The solution's Directory.Build.props is imported, its CustomAfterMicrosoftCommonTargets
    // chained.
    assert!(
        last.iter()
            .any(|e| e.text.contains("fixture: chained targets of Legacy")),
        "chained targets"
    );
    let code = |code: &str| last.iter().find(|e| e.code.as_deref() == Some(code));
    let ssdt = code("BAKU001").expect("SSDT project skipped");
    assert_eq!(ssdt.level.as_deref(), Some("INFO"));
    assert!(ssdt.file.as_deref().unwrap().ends_with("Db.sqlproj"));
    // The T4 targets of Visual Studio, imported without a condition: a stand-in that says the
    // templates are not transformed (the checked-in output is compiled).
    let t4 = code("BAKU006").expect("T4 note");
    assert_eq!(t4.level.as_deref(), Some("INFO"));
    assert!(t4.file.as_deref().unwrap().ends_with("T4.csproj"));
    assert!(
        !last.iter().any(|e| e.code.as_deref() == Some("MSB4019")),
        "Visual Studio targets resolved"
    );
    if host.case_sensitive {
        let case = code("BAKU004").expect("case warning");
        assert!(case.file.as_deref().unwrap().ends_with("greeter.cs"));
    }
    if host.windows_desktop {
        assert!(
            out.join("Tool/Debug/Tool.exe").is_file(),
            "WPF tool compiled"
        );
    } else {
        assert!(code("BAKU003").is_some(), "WPF tool skipped with a reason");
    }

    // A project alone, with the legacy project it references; then a clean.
    let web = solution.join("Web/Web.csproj");
    let check = netfx::plan(&web, &host).unwrap().expect("a compile check");
    let names: Vec<&str> = check.projects.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(names, ["Web", "Legacy"]);
    let spec = netfx::prepare(&dotnet.executable, &web, BuildAction::Build, &options)
        .unwrap()
        .unwrap();
    let start = Instant::now();
    let (_, exit) = run(&processes, &rx, spec);
    eprintln!("project alone: {:.1} s", start.elapsed().as_secs_f64());
    assert_eq!(exit.code, Some(0));
    let web_out = netfx::target_dir(&cache, &web).join("bin");
    assert!(web_out.join("Web/Debug/Web.dll").is_file());
    assert!(web_out.join("Legacy/Debug/Legacy.dll").is_file());
    let spec = netfx::prepare(&dotnet.executable, &web, BuildAction::Clean, &options)
        .unwrap()
        .unwrap();
    let (_, exit) = run(&processes, &rx, spec);
    assert_eq!(exit.code, Some(0));
    assert!(!web_out.join("Web/Debug/Web.dll").exists(), "cleaned");

    if kept_cache.is_none() {
        eprintln!("cache: {:.0} MB", dir_size(&cache) as f64 / 1e6);
    }
}

fn dir_size(path: &Path) -> u64 {
    std::fs::read_dir(path)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .map(|e| match e.file_type() {
                    Ok(t) if t.is_dir() => dir_size(&e.path()),
                    _ => e.metadata().map(|m| m.len()).unwrap_or(0),
                })
                .sum()
        })
        .unwrap_or(0)
}
