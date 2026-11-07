//! Real read of the Windows Workflow Foundation 3 corpus `examples/wf3` (ADR 0020, issue #93) by
//! the published reader `Baku.Wf3` (`npm run dotnet:build` puts it in
//! `src-tauri/resources/dotnet/wf3/`, or `BAKU_WF3_READER` names it): the code-only sequential
//! and state machine workflows of `Contoso.Orders.Workflows`, the XOML workflow of
//! `Contoso.Orders.Shipping`, read through `baku_core::wf3::read` as the Tauri command does.
//!
//! Needs a .NET runtime (8 or later) and the published reader: ignored by default, run by hand:
//! `cargo test -p baku-core --test wf3_read -- --ignored --nocapture`.

use std::path::{Path, PathBuf};

use baku_core::dotnet::locate;
use baku_core::wf3::{self, Wf3ReadResult};

fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn read(project: &str) -> Wf3ReadResult {
    let dotnet = locate().expect("a .NET installation");
    let reader = std::env::var_os("BAKU_WF3_READER")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            repo()
                .join("src-tauri/resources/dotnet/wf3")
                .join(wf3::READER_DLL)
        });
    // One folder per test: the tests run in parallel.
    let name = project.split('/').next().unwrap_or("wf3");
    let temp = std::env::temp_dir().join(format!("baku-wf3-{name}-{}", std::process::id()));
    let result = wf3::read(
        &dotnet,
        &reader,
        &repo().join("examples/wf3").join(project),
        &temp,
        wf3::READ_TIMEOUT,
    )
    .expect("the corpus is read");
    let _ = std::fs::remove_dir_all(&temp);
    result
}

#[test]
#[ignore = "needs a .NET runtime and the published Baku.Wf3"]
fn reads_the_code_only_workflows_of_the_corpus() {
    let result = read("Contoso.Orders.Workflows/Contoso.Orders.Workflows.csproj");
    println!("read in {} ms", result.duration_ms);
    assert!(result.problems.is_empty(), "{:?}", result.problems);
    let order = result
        .workflows
        .iter()
        .find(|w| w.name == "OrderWorkflow")
        .expect("OrderWorkflow");
    assert_eq!(order.kind, "sequential");
    assert_eq!(order.source, "code");
    assert_eq!(order.root.kind, "sequential-workflow");
    assert_eq!(order.rule_sets.len(), 1);
    assert!(order.findings.iter().any(|f| f.code == "custom-activity"));
    let approval = result
        .workflows
        .iter()
        .find(|w| w.name == "ApprovalWorkflow")
        .expect("ApprovalWorkflow");
    assert_eq!(approval.kind, "state-machine");
    assert_eq!(approval.recommended, "corewf");
    assert!(approval
        .recommended_because
        .iter()
        .any(|b| b == "state-machine"));
    assert!(result
        .custom_activities
        .iter()
        .any(|c| c.full_name.ends_with("AuditActivity") && c.overrides_execute));
}

#[test]
#[ignore = "needs a .NET runtime and the published Baku.Wf3"]
fn reads_the_xoml_workflow_of_the_corpus() {
    let result = read("Contoso.Orders.Shipping/Contoso.Orders.Shipping.csproj");
    let shipping = &result.workflows[0];
    assert_eq!(shipping.source, "xoml");
    assert!(shipping
        .code_file
        .as_deref()
        .unwrap_or_default()
        .ends_with(".xoml.cs"));
    assert!(shipping
        .findings
        .iter()
        .any(|f| f.code == "xoml-code-beside"));
}
