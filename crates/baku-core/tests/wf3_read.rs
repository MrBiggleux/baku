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

#[test]
#[ignore = "needs a .NET runtime and the published Baku.Wf3"]
fn converts_the_corpus_to_plain_csharp() {
    converts_the_corpus("csharp", "public async Task RunAsync(");
}

#[test]
#[ignore = "needs a .NET runtime and the published Baku.Wf3"]
fn converts_the_corpus_to_corewf() {
    let conversion = converts_the_corpus("corewf", "public sealed class OrderWorkflow : Activity");
    assert!(conversion.project.text.contains("UiPath.Workflow"));
    assert!(conversion
        .files
        .iter()
        .any(|f| f.path.ends_with("FileInstanceStore.cs")));
}

fn converts_the_corpus(target: &str, shape: &str) -> wf3::Wf3Conversion {
    let dotnet = locate().expect("a .NET installation");
    let reader = std::env::var_os("BAKU_WF3_READER")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            repo()
                .join("src-tauri/resources/dotnet/wf3")
                .join(wf3::READER_DLL)
        });
    let temp = std::env::temp_dir().join(format!("baku-wf3-{target}-{}", std::process::id()));
    let request = wf3::Wf3ConvertRequest {
        project: repo()
            .join("examples/wf3/Contoso.Orders.Workflows/Contoso.Orders.Workflows.csproj")
            .display()
            .to_string(),
        workflows: vec![],
        target: target.into(),
        output: wf3::Wf3ConvertOutput {
            name: "Contoso.Orders.Modern".into(),
            directory: temp.join("Contoso.Orders.Modern").display().to_string(),
            target_framework: "net8.0".into(),
            root_namespace: "Contoso.Orders.Modern".into(),
        },
    };
    let conversion = wf3::convert(&dotnet, &reader, &request, &temp, wf3::CONVERT_TIMEOUT)
        .expect("the corpus is converted");
    let _ = std::fs::remove_dir_all(&temp);
    // Nothing is written by the engine: the files come back.
    assert!(!Path::new(&request.output.directory).exists());
    assert!(conversion.project.text.contains("Microsoft.NET.Sdk"));
    let order = conversion
        .files
        .iter()
        .find(|f| f.path.ends_with("OrderWorkflow.cs"))
        .expect("OrderWorkflow.cs");
    assert!(order.text.contains(shape), "{}", order.text);
    for workflow in &conversion.workflows {
        for todo in &workflow.todos {
            let file = conversion
                .files
                .iter()
                .find(|f| f.path == todo.file)
                .expect("the file of a TODO");
            let line = file
                .text
                .lines()
                .nth(todo.line as usize - 1)
                .unwrap_or_default();
            assert!(
                line.contains("TODO(wf3)"),
                "{}:{} {line}",
                todo.file,
                todo.line
            );
        }
    }
    conversion
}

#[test]
#[ignore = "needs a .NET runtime and the published Baku.Wf3"]
fn finds_the_host_code_of_the_corpus() {
    let dotnet = locate().expect("a .NET installation");
    let reader = std::env::var_os("BAKU_WF3_READER")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            repo()
                .join("src-tauri/resources/dotnet/wf3")
                .join(wf3::READER_DLL)
        });
    let temp = std::env::temp_dir().join(format!("baku-wf3-hosts-{}", std::process::id()));
    let projects = ["Activities", "Workflows", "Shipping", "Host"]
        .iter()
        .map(|p| {
            repo()
                .join(format!(
                    "examples/wf3/Contoso.Orders.{p}/Contoso.Orders.{p}.csproj"
                ))
                .display()
                .to_string()
        })
        .collect();
    let result = wf3::hosts(
        &dotnet,
        &reader,
        &wf3::Wf3HostsRequest { projects },
        &temp,
        wf3::CONVERT_TIMEOUT,
    )
    .expect("the host code is found");
    let _ = std::fs::remove_dir_all(&temp);
    let kinds: Vec<&str> = result.usages.iter().map(|u| u.kind.as_str()).collect();
    for kind in [
        "runtime",
        "create-workflow",
        "sql-persistence",
        "local-service-event",
        "config",
    ] {
        assert!(kinds.contains(&kind), "{kind} in {kinds:?}");
    }
    let persistence = result.persistence.expect("SQL persistence");
    assert!(persistence.persistence && persistence.tracking);
    assert_eq!(persistence.connection_strings, ["WorkflowStore"]);
    // Never a connection string's value.
    assert!(!serde_json::to_string(&result.usages)
        .unwrap()
        .contains("Integrated Security"));
}
