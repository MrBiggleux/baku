//! The `sonar` service against a fake SonarQube server (local `TcpListener`, the kit's recorded
//! answers of `fixtures/sonar/`): no Internet, no real server.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use serde_json::json;

use super::*;
use crate::plugins::permissions::{Permissions, WorkspaceAccess};
use crate::plugins::registry::PluginSource;
use crate::plugins::services::tests::plugin;
use crate::plugins::ActivePlugin;

const FIXTURES: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../vendor/bestiaire/crates/bestiaire-analysis/fixtures/sonar/"
);

fn fixture(name: &str) -> String {
    std::fs::read_to_string(format!("{FIXTURES}{name}")).unwrap()
}

type Seen = Arc<Mutex<Vec<String>>>;

/// Answers `(status, body)` by the request line (`GET /api/…?…`); notes each request with its
/// `Authorization` header.
fn serve(route: impl Fn(&str) -> (u16, String) + Send + 'static) -> (String, Seen) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen: Seen = Arc::default();
    let log = seen.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut data = Vec::new();
            let mut buffer = [0; 8192];
            loop {
                let n = stream.read(&mut buffer).unwrap_or(0);
                if n == 0 {
                    break;
                }
                data.extend_from_slice(&buffer[..n]);
                let text = String::from_utf8_lossy(&data);
                if let Some(end) = text.find("\r\n\r\n") {
                    let length = text[..end]
                        .lines()
                        .find_map(|l| {
                            l.to_ascii_lowercase()
                                .strip_prefix("content-length:")
                                .map(|v| v.trim().parse::<usize>().unwrap_or(0))
                        })
                        .unwrap_or(0);
                    if data.len() >= end + 4 + length {
                        break;
                    }
                }
            }
            let text = String::from_utf8_lossy(&data).into_owned();
            let line = text.lines().next().unwrap_or_default();
            let request = line.rsplit_once(' ').map(|(r, _)| r).unwrap_or(line);
            let auth = text
                .lines()
                .find_map(|l| {
                    l.strip_prefix("authorization: ")
                        .or(l.strip_prefix("Authorization: "))
                })
                .unwrap_or("-");
            let body = text.split_once("\r\n\r\n").map(|(_, b)| b).unwrap_or("");
            log.lock()
                .unwrap()
                .push(format!("{request} | {auth} | {body}"));
            let (status, reply) = route(request);
            let _ = write!(
                stream,
                "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
                reply.len()
            );
        }
    });
    (base, seen)
}

fn sonar_plugin(base: &str, settings: &[(&str, &str)]) -> ActivePlugin {
    let mut p = plugin(
        PluginSource::Builtin,
        Permissions {
            processes: vec!["dotnet".into(), "sonar-scanner".into()],
            network: vec!["setting:server".into(), "sonarcloud.io".into()],
            workspace: Some(WorkspaceAccess::Read),
            secrets: vec!["token".into()],
            services: vec!["sonar".into()],
            findings: true,
            ..Permissions::default()
        },
    );
    p.settings.insert("server".into(), json!(base));
    for (k, v) in settings {
        p.settings.insert((*k).into(), json!(v));
    }
    p
}

fn token(key: &str) -> Result<Option<String>, Error> {
    Ok((key == "plugin:acme.x:token").then(|| "squ_secret".to_owned()))
}

fn workspace(branch: &str) -> tempfile::TempDir {
    let temp = tempfile::tempdir().unwrap();
    std::fs::write(
        temp.path().join("sonar-project.properties"),
        "sonar.projectKey=acme-api\nsonar.projectName=Acme API\n",
    )
    .unwrap();
    std::fs::create_dir_all(temp.path().join(".git")).unwrap();
    std::fs::write(
        temp.path().join(".git/HEAD"),
        format!("ref: refs/heads/{branch}\n"),
    )
    .unwrap();
    temp
}

const ISSUES: &str = r#"{
  "paging": { "pageIndex": 1, "pageSize": 500, "total": 2 },
  "issues": [
    { "key": "I1", "rule": "csharpsquid:S1481", "severity": "MINOR", "project": "acme-api",
      "component": "acme-api:src/Services/ReportBuilder.cs", "line": 18,
      "textRange": { "startLine": 18, "endLine": 18, "startOffset": 16, "endOffset": 21 },
      "status": "OPEN", "issueStatus": "OPEN", "message": "Remove the unused local variable 'total'.",
      "transitions": ["accept", "falsepositive"], "actions": ["assign"],
      "impacts": [{ "softwareQuality": "MAINTAINABILITY", "severity": "LOW" }] },
    { "key": "I2", "rule": "csharpsquid:S2259", "severity": "MAJOR", "project": "acme-api",
      "component": "acme-api:src/Controllers/UsersController.cs", "line": 57,
      "textRange": { "startLine": 57, "endLine": 57, "startOffset": 12, "endOffset": 24 },
      "flows": [{ "locations": [{ "component": "acme-api:src/Controllers/UsersController.cs",
        "textRange": { "startLine": 51, "endLine": 51, "startOffset": 12, "endOffset": 36 }, "msg": "'user' is null." }] }],
      "status": "CONFIRMED", "message": "'user' is null on at least one execution path.",
      "transitions": [], "actions": [],
      "impacts": [{ "softwareQuality": "RELIABILITY", "severity": "HIGH" }] }
  ],
  "components": [],
  "rules": [{ "key": "csharpsquid:S1481", "name": "Unused local variables should be removed" }]
}"#;

fn route(request: &str) -> (u16, String) {
    let path = request.split_once(' ').map(|(_, p)| p).unwrap_or(request);
    if path.contains("branch=feature") {
        return (404, fixture("error-not-found.json"));
    }
    match path.split('?').next().unwrap_or_default() {
        "/api/issues/search" => (200, ISSUES.to_owned()),
        "/api/hotspots/search" => (200, fixture("hotspots-search.json")),
        "/api/qualitygates/project_status" => (200, fixture("project-status.json")),
        "/api/rules/show" => (200, fixture("rules-show.json")),
        "/api/issues/do_transition" => (200, fixture("do-transition.json")),
        "/api/issues/assign" => (204, String::new()),
        "/api/hotspots/change_status" => (204, String::new()),
        "/api/ce/task" => (200, fixture("ce-task-success.json")),
        "/api/server/version" => (200, "10.7.0.96327".into()),
        "/api/authentication/validate" => (200, r#"{"valid":true}"#.into()),
        _ => (404, fixture("error-not-found.json")),
    }
}

#[test]
fn issues_hotspots_and_gate_as_findings_with_the_token_of_the_keychain() {
    let (base, seen) = serve(route);
    let root = workspace("main");
    let p = sonar_plugin(&base, &[]);
    let mut context = ServiceContext::new(&p, Some(root.path()), None);
    context.secrets = &token;
    let service = SonarService::new();
    let result = service.call(&context, "findings", json!({})).unwrap();
    assert_eq!(result["project"], "acme-api");
    assert_eq!(result["target"]["branch"], "main");
    assert_eq!(result["fallback"], false);
    assert_eq!(result["gate"]["status"], "error");
    let issues = result["issues"]["findings"].as_array().unwrap();
    assert_eq!(issues.len(), 2);
    assert_eq!(issues[0]["ruleId"], "csharpsquid:S1481");
    assert_eq!(issues[0]["level"], "note");
    assert_eq!(
        issues[0]["locations"][0]["path"],
        "src/Services/ReportBuilder.cs"
    );
    assert_eq!(issues[0]["locations"][0]["startColumn"], 17);
    assert_eq!(
        issues[0]["actions"],
        json!(["accept", "falsePositive", "assign"])
    );
    assert!(issues[0]["url"]
        .as_str()
        .unwrap()
        .ends_with("/project/issues?id=acme-api&open=I1&branch=main"));
    assert_eq!(issues[1]["level"], "error");
    assert_eq!(issues[1]["securitySeverity"], 7.5);
    assert_eq!(
        issues[1]["codeFlows"][0]["steps"][0]["message"],
        "'user' is null."
    );
    assert_eq!(issues[1]["status"], "confirmed");
    // Rules with their help in Markdown (HTML of the server converted).
    let rule = &result["issues"]["rules"][0];
    assert_eq!(rule["id"], "csharpsquid:S1481");
    assert!(rule["helpMarkdown"]
        .as_str()
        .unwrap()
        .starts_with("# Unused local variables"));
    let hotspots = result["hotspots"]["findings"].as_array().unwrap();
    assert_eq!(hotspots.len(), 2);
    assert_eq!(hotspots[0]["securitySeverity"], 8.0);
    assert_eq!(
        hotspots[0]["actions"],
        json!(["hotspotSafe", "hotspotFixed", "hotspotAcknowledged"])
    );
    // The token goes into the requests, never into the answer.
    let seen = seen.lock().unwrap();
    assert!(seen.iter().all(|r| r.contains("Bearer squ_secret")));
    assert!(!result.to_string().contains("squ_secret"));
}

#[test]
fn an_unknown_branch_falls_back_to_the_main_branch() {
    let (base, _) = serve(route);
    let root = workspace("feature/login");
    let p = sonar_plugin(&base, &[]);
    let context = ServiceContext::new(&p, Some(root.path()), None);
    let result = SonarService::new()
        .call(&context, "findings", json!({}))
        .unwrap();
    assert_eq!(result["fallback"], true);
    assert_eq!(result["target"]["branch"], Value::Null);
    // A branch the user typed is not replaced.
    let p = sonar_plugin(&base, &[("branch", "feature/x")]);
    let context = ServiceContext::new(&p, Some(root.path()), None);
    assert!(SonarService::new()
        .call(&context, "findings", json!({}))
        .is_err());
}

#[test]
fn actions_on_issues_and_hotspots() {
    let (base, seen) = serve(route);
    let root = workspace("main");
    let p = sonar_plugin(&base, &[]);
    let mut context = ServiceContext::new(&p, Some(root.path()), None);
    context.secrets = &token;
    let service = SonarService::new();
    let done = service
        .call(
            &context,
            "transition",
            json!({ "issue": "AZJ7m1f0KQ8w3x2sF9aB", "transition": "falsePositive" }),
        )
        .unwrap();
    assert_eq!(done["key"], "AZJ7m1f0KQ8w3x2sF9aB");
    service
        .call(&context, "assign", json!({ "issue": "I1" }))
        .unwrap();
    service
        .call(
            &context,
            "reviewHotspot",
            json!({ "hotspot": "H1", "resolution": "safe" }),
        )
        .unwrap();
    let seen = seen.lock().unwrap().join("\n");
    assert!(seen.contains("POST /api/issues/do_transition"));
    assert!(seen.contains("transition=falsepositive"));
    assert!(seen.contains("assignee=_me"));
    assert!(seen.contains("status=REVIEWED&resolution=SAFE"));
}

#[test]
fn scanner_command_lines_without_the_token() {
    let root = workspace("main");
    let p = sonar_plugin(
        "https://sonar.acme.fr",
        &[("properties", "sonar.exclusions=**/Migrations/**")],
    );
    let mut context = ServiceContext::new(&p, Some(root.path()), None);
    context.secrets = &token;
    context.workspace = Some("/work/Acme.sln");
    let service = SonarService::new();
    assert_eq!(
        service.call(&context, "scanner", json!({})).unwrap(),
        "dotnet"
    );
    let begin = service.call(&context, "begin", json!({})).unwrap();
    assert_eq!(begin["program"], "dotnet");
    assert_eq!(begin["secretEnv"], json!({ "SONAR_TOKEN": "token" }));
    let args: Vec<String> = serde_json::from_value(begin["args"].clone()).unwrap();
    assert_eq!(&args[..3], ["sonarscanner", "begin", "/k:acme-api"]);
    assert!(args.contains(&"/n:Acme API".to_owned()));
    assert!(args.contains(&"/d:sonar.host.url=https://sonar.acme.fr".to_owned()));
    assert!(args.contains(&"/d:sonar.exclusions=**/Migrations/**".to_owned()));
    assert!(!begin.to_string().contains("squ_secret"));
    let build = service.call(&context, "build", json!({})).unwrap();
    assert_eq!(
        build["args"],
        json!(["build", "/work/Acme.sln", "--no-incremental"])
    );
    let end = service.call(&context, "end", json!({})).unwrap();
    assert_eq!(end["args"], json!(["sonarscanner", "end"]));
    let cli = service.call(&context, "cli", json!({})).unwrap();
    assert_eq!(cli["program"], "sonar-scanner");
    assert!(cli["args"]
        .as_array()
        .unwrap()
        .contains(&json!("-Dsonar.projectKey=acme-api")));
    // A server the permission does not name.
    let mut other = sonar_plugin("https://sonar.acme.fr", &[]);
    other.permissions.network.clear();
    let context = ServiceContext::new(&other, Some(root.path()), None);
    assert_eq!(
        service.call(&context, "begin", json!({})).unwrap_err().code,
        ErrorCode::PluginDenied
    );
}

#[test]
fn waits_for_the_task_of_the_last_analysis() {
    let (base, _) = serve(route);
    let root = workspace("main");
    std::fs::create_dir_all(root.path().join(".scannerwork")).unwrap();
    std::fs::write(
        root.path().join(".scannerwork/report-task.txt"),
        fixture("report-task.txt"),
    )
    .unwrap();
    let p = sonar_plugin(&base, &[]);
    let context = ServiceContext::new(&p, Some(root.path()), None);
    let done = SonarService::new()
        .call(&context, "waitTask", json!({ "pollMs": 50 }))
        .unwrap();
    assert_eq!(done["task"]["status"], "success");
    assert_eq!(done["gate"]["status"], "error");
}

#[test]
fn rule_descriptions_become_markdown() {
    let markdown = html_to_markdown(
        "<h2>Why is this an issue?</h2><p>A <code>total</code> that is\nnever read &amp; <strong>dead</strong>.</p><pre>int total = 0;\nreturn;</pre><ul><li>one</li><li>two</li></ul>",
    );
    assert_eq!(
        markdown,
        "### Why is this an issue?\n\nA `total` that is never read & **dead**.\n\n```\nint total = 0;\nreturn;\n```\n\n- one\n- two"
    );
}

#[test]
fn the_branch_of_a_worktree() {
    let temp = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(temp.path().join("main/.git/worktrees/b")).unwrap();
    std::fs::write(
        temp.path().join("main/.git/worktrees/b/HEAD"),
        "ref: refs/heads/feature/b\n",
    )
    .unwrap();
    std::fs::create_dir_all(temp.path().join("b/src")).unwrap();
    std::fs::write(
        temp.path().join("b/.git"),
        "gitdir: ../main/.git/worktrees/b\n",
    )
    .unwrap();
    assert_eq!(
        current_branch(&temp.path().join("b/src")).as_deref(),
        Some("feature/b")
    );
}
