//! Real compile check of the Windows Workflow Foundation 3 corpus `examples/wf3` (ADR 0020,
//! issue #92), copied to a temporary folder: .NET Framework 3.5 projects of Visual Studio 2008
//! importing `$(MSBuildExtensionsPath)\Microsoft\Windows Workflow Foundation\v3.5\Workflow.Targets`
//! (stand-ins, workaround H): a library of activities (custom activity, local service), a
//! library of code-only workflows (sequential and state machine, `.rules`), a XOML workflow
//! with its code-beside (note `BAKU007`) and a console host (`WorkflowRuntime`, SQL
//! persistence). Everything is expected to compile against
//! `Microsoft.NETFramework.ReferenceAssemblies.net35`, the XOML itself excepted.
//!
//! Needs a .NET SDK and nuget.org: ignored by default, run by hand on Linux and macOS:
//! `cargo test -p baku-core --test netfx_wf3 -- --ignored --nocapture`. Set `BAKU_NETFX_CACHE`
//! to keep the downloaded reference assemblies between runs.

#![cfg(not(windows))]

use std::path::Path;
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use baku_core::dotnet::locate;
use baku_core::dotnet::netfx::{self, ChainedEnvironment, CheckOptions, Host};
use baku_core::dotnet::wf3::Wf3Project;
use baku_core::process::{OutputEntry, ProcessEvent, Processes};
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

#[test]
#[ignore = "needs a .NET SDK and nuget.org; run by hand"]
fn compile_checks_the_wf3_corpus() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("no .NET SDK: skipped");
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    let solution = dir.path().join("wf3");
    copy_dir(
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/wf3"),
        &solution,
    );
    let cache = std::env::var_os("BAKU_NETFX_CACHE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| dir.path().join("cache"));

    let host = Host::detect(Some(&dotnet));
    let target = solution.join("Contoso.Orders.sln");
    let check = netfx::plan(&target, &host)
        .unwrap()
        .expect("a compile check");
    let wf3: Vec<(&str, Option<&Wf3Project>)> = check
        .projects
        .iter()
        .map(|p| (p.name.as_str(), p.wf3.as_ref()))
        .collect();
    let counts = |xoml, code_only, rules| Wf3Project {
        xoml,
        code_only,
        rules,
    };
    assert_eq!(
        wf3,
        [
            ("Contoso.Orders.Activities", Some(&counts(0, 0, 0))),
            ("Contoso.Orders.Workflows", Some(&counts(0, 2, 1))),
            ("Contoso.Orders.Shipping", Some(&counts(1, 0, 0))),
            ("Contoso.Orders.Host", Some(&counts(0, 0, 0))),
        ]
    );
    assert_eq!(check.reference_assemblies(), ["net35"]);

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
    let spec = netfx::prepare(&dotnet.executable, &target, BuildAction::Build, &options)
        .unwrap()
        .unwrap();
    eprintln!("{} {}", spec.program, spec.args.join(" "));
    let start = Instant::now();
    let id = processes.start("tab", spec).unwrap();
    let mut entries: Vec<OutputEntry> = Vec::new();
    let exit = loop {
        match rx
            .recv_timeout(Duration::from_secs(600))
            .expect("build event")
        {
            ProcessEvent::Output { entries: batch, .. } => entries.extend(batch),
            ProcessEvent::Exit { id: from, exit } if from == id => break exit,
            ProcessEvent::Exit { .. } => {}
        }
    };
    eprintln!("build: {:.1} s", start.elapsed().as_secs_f64());
    for entry in &entries {
        eprintln!("{:?} {:?} {}", entry.level, entry.code, entry.text);
    }
    assert_eq!(exit.code, Some(0), "compile check failed");

    let out = netfx::target_dir(&cache, &target).join("bin");
    for assembly in [
        "Contoso.Orders.Activities/Debug/Contoso.Orders.Activities.dll",
        "Contoso.Orders.Workflows/Debug/Contoso.Orders.Workflows.dll",
        "Contoso.Orders.Shipping/Debug/Contoso.Orders.Shipping.dll",
        "Contoso.Orders.Host/Debug/Contoso.Orders.Host.exe",
    ] {
        assert!(out.join(assembly).is_file(), "{assembly} missing");
    }
    let note = entries
        .iter()
        .find(|e| e.code.as_deref() == Some("BAKU007"))
        .expect("XOML note");
    assert_eq!(note.level.as_deref(), Some("INFO"));
    assert!(note
        .file
        .as_deref()
        .unwrap()
        .ends_with("Contoso.Orders.Shipping/ShippingWorkflow.xoml"));
    assert!(
        !entries.iter().any(|e| e.code.as_deref() == Some("MSB4019")),
        "Workflow.Targets resolved"
    );
    assert!(
        !entries.iter().any(|e| e.level.as_deref() == Some("ERROR")),
        "no error"
    );
}
