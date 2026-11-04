//! `sonar` service of the built-in SonarQube plugin (issue #52): the kit's SonarQube / SonarCloud
//! scanners, settings files and Web API client (`bestiaire_analysis::sonar`), as the plugin.
//!
//! - **Server**: the `server` setting (SonarQube, or `https://sonarcloud.io` by default) and the
//!   `organization` of SonarCloud; checked against the plugin's `network` permission (a host
//!   the user typed may be on the local network). The token is the plugin's keychain entry
//!   `token`, put into the requests here: the plugin never sees it. `auth: basic` for SonarQube
//!   9.9 and older.
//! - **Project**: the `projectKey` setting, else `sonar-project.properties` or
//!   `SonarQube.Analysis.xml` at the workspace root (`binding`).
//! - **Branch or pull request**: the `pullRequest` or `branch` settings, else the checked-out
//!   Git branch; when the server does not know that branch (SonarQube Community Build analyses
//!   the main branch only), the main branch (`fallback: true`).
//!
//! Methods: `binding`, `test`, `findings` (issues, security hotspots and the quality gate as
//! findings batches, rules with their help, in parallel), `transition` (accept, false positive,
//! reopen), `assign`, `reviewHotspot`, `begin` / `build` / `end` / `cli` (command lines of the
//! scanners: `{ program, args, secretEnv }`, the token as `SONAR_TOKEN`), `waitTask` (the
//! server's background task of the last analysis, from `report-task.txt`, then its gate).

use std::collections::HashSet;
use std::path::Path;
use std::sync::OnceLock;
use std::time::Duration;

use bestiaire_analysis::sonar::{
    self, Flavor, Hotspot, HotspotQuery, Issue, IssueFlow, IssueQuery, ProjectBinding, ReportTask,
    RuleDetail, Scanner, ScannerSettings, SonarClient, SonarServer, Target, TextRange, TokenScheme,
};
use bestiaire_analysis::Severity;
use bestiaire_net::reqwest::Url;
use serde_json::{json, Map, Value};

use super::kit::{self, required, text, unknown};
use super::services::{PluginService, ServiceContext};
use crate::{Error, ErrorCode};

/// SonarCloud, the default server.
pub const SONARCLOUD: &str = "https://sonarcloud.io";
/// Rules whose help is asked for at most per refresh (in cache afterwards).
const MAX_RULES: usize = 80;
/// Longest wait for the server's background task.
const MAX_WAIT: Duration = Duration::from_secs(30 * 60);

pub struct SonarService {
    client: OnceLock<SonarClient>,
}

impl Default for SonarService {
    fn default() -> Self {
        Self::new()
    }
}

/// The branch or pull request asked about, and whether it was guessed from Git.
struct Wanted {
    target: Target,
    guessed: bool,
}

impl SonarService {
    pub fn new() -> Self {
        Self {
            client: OnceLock::new(),
        }
    }

    /// Built on first use (never at start-up).
    fn client(&self) -> &SonarClient {
        self.client
            .get_or_init(|| SonarClient::new(kit::client_config()))
    }
}

/// The server of the settings, with the plugin's token, checked against `network`.
fn server(context: &ServiceContext, binding: &ProjectBinding) -> Result<SonarServer, Error> {
    let url = context.setting("server").unwrap_or(SONARCLOUD);
    let token = context.secret("token")?.unwrap_or_default();
    let mut server = SonarServer::sonarqube(url, token.clone())?;
    let host = server.label().to_ascii_lowercase();
    if host == "sonarcloud.io" || host.ends_with(".sonarcloud.io") {
        let organization = context
            .setting("organization")
            .map(str::to_owned)
            .or_else(|| binding.organization.clone())
            .unwrap_or_default();
        server = SonarServer::sonarcloud(&organization, token);
        server.flavor = Flavor::Sonarcloud;
    }
    let grant = context
        .plugin
        .permissions
        .check_url(&server.url, &context.plugin.settings)?;
    if context.setting("auth") == Some("basic") {
        server = server.scheme(TokenScheme::Basic);
    }
    Ok(server.local_network(grant.local_network))
}

/// Project of the workspace: the `projectKey` setting, else the scanner's files at the root.
pub fn binding(context: &ServiceContext) -> ProjectBinding {
    let setting = ProjectBinding {
        project_key: context.setting("projectKey").map(str::to_owned),
        organization: context.setting("organization").map(str::to_owned),
        ..ProjectBinding::default()
    };
    let mut files = ProjectBinding::default();
    if let (Ok(root), Ok(())) = (
        context.root(),
        context.plugin.permissions.check_workspace(false),
    ) {
        let read = |name: &str| std::fs::read_to_string(root.join(name)).ok();
        if let Some(text) = read("sonar-project.properties") {
            files = ProjectBinding::from_properties(&sonar::read_properties(&text));
        }
        for name in [
            "SonarQube.Analysis.xml",
            ".sonarqube/SonarQube.Analysis.xml",
        ] {
            if let Some(text) = read(name) {
                files = files.or(ProjectBinding::from_properties(&sonar::read_analysis_xml(
                    &text,
                )));
            }
        }
    }
    setting.or(files)
}

fn project_key(binding: &ProjectBinding) -> Result<String, Error> {
    binding
        .project_key
        .clone()
        .ok_or_else(|| Error::new(ErrorCode::NotFound).subject("sonar.projectKey"))
}

/// Checked-out branch of the Git repository holding `root` (`.git/HEAD`, worktrees too).
pub fn current_branch(root: &Path) -> Option<String> {
    for dir in root.ancestors() {
        let dot_git = dir.join(".git");
        let git_dir = if dot_git.is_dir() {
            dot_git
        } else if let Ok(text) = std::fs::read_to_string(&dot_git) {
            dir.join(text.trim().strip_prefix("gitdir:")?.trim())
        } else {
            continue;
        };
        let head = std::fs::read_to_string(git_dir.join("HEAD")).ok()?;
        return head
            .trim()
            .strip_prefix("ref: refs/heads/")
            .map(str::to_owned);
    }
    None
}

fn wanted(context: &ServiceContext) -> Wanted {
    if let Some(pr) = context.setting("pullRequest") {
        return Wanted {
            target: Target::pull_request(pr),
            guessed: false,
        };
    }
    if let Some(branch) = context.setting("branch") {
        return Wanted {
            target: Target::branch(branch),
            guessed: false,
        };
    }
    match context.root().ok().and_then(current_branch) {
        Some(branch) => Wanted {
            target: Target::branch(branch),
            guessed: true,
        },
        None => Wanted {
            target: Target::default(),
            guessed: false,
        },
    }
}

/// A branch the server does not know (or cannot analyse): try the main branch.
fn unknown_branch(error: &Error) -> bool {
    matches!(
        error.code,
        ErrorCode::Kit("notFound" | "projectNotFound" | "api")
    )
}

/// Score of a severity for Baku's grouping (critical ≥ 9, high ≥ 7, medium ≥ 4, low).
fn score(level: Severity) -> Option<f64> {
    match level {
        Severity::Critical => Some(9.5),
        Severity::High => Some(7.5),
        Severity::Medium => Some(5.0),
        Severity::Low => Some(2.5),
        Severity::Note => None,
    }
}

fn level(severity: Severity) -> &'static str {
    match severity {
        Severity::Critical | Severity::High => "error",
        Severity::Medium => "warning",
        Severity::Low | Severity::Note => "note",
    }
}

fn location(path: Option<&str>, range: Option<&TextRange>, line: Option<u64>) -> Option<Value> {
    let path = path?;
    let mut place = Map::new();
    place.insert("path".into(), json!(path));
    let start = range.map(|r| r.start_line).or(line).unwrap_or(1).max(1);
    place.insert("startLine".into(), json!(start));
    if let Some(range) = range {
        place.insert("endLine".into(), json!(range.end_line.max(start)));
        if let Some(offset) = range.start_offset {
            place.insert("startColumn".into(), json!(offset + 1));
        }
        if let Some(offset) = range.end_offset {
            place.insert("endColumn".into(), json!(offset + 1));
        }
    }
    Some(Value::Object(place))
}

fn flows(flows: &[IssueFlow]) -> Vec<Value> {
    flows
        .iter()
        .filter_map(|flow| {
            let steps: Vec<Value> = flow
                .locations
                .iter()
                .filter_map(|l| {
                    let mut step = location(l.path.as_deref(), l.text_range.as_ref(), None)?;
                    if let Some(message) = &l.message {
                        step["message"] = json!(message);
                    }
                    Some(step)
                })
                .collect();
            (!steps.is_empty()).then(|| {
                let mut flow_value = json!({ "steps": steps });
                if let Some(description) = &flow.description {
                    flow_value["message"] = json!(description);
                }
                flow_value
            })
        })
        .collect()
}

/// A page of the server (`project/issues?id=…&open=…`), with the branch or PR.
fn page(server: &SonarServer, path: &str, query: &[(&str, &str)], target: &Target) -> String {
    let Ok(mut url) = Url::parse(&format!("{}/{path}", server.url)) else {
        return server.url.clone();
    };
    {
        let mut pairs = url.query_pairs_mut();
        for (k, v) in query {
            pairs.append_pair(k, v);
        }
        if let Some(pr) = &target.pull_request {
            pairs.append_pair("pullRequest", pr);
        } else if let Some(branch) = &target.branch {
            pairs.append_pair("branch", branch);
        }
    }
    url.to_string()
}

/// A Sonar issue as a finding of the plugin API.
fn issue_finding(issue: &Issue, server: &SonarServer, project: &str, target: &Target) -> Value {
    let mut actions = Vec::new();
    let can = |t: &str| issue.transitions.iter().any(|x| x == t);
    if can("accept") || can("wontfix") {
        actions.push("accept");
    }
    if can("falsepositive") {
        actions.push("falsePositive");
    }
    if issue.actions.iter().any(|a| a == "assign") {
        actions.push("assign");
    }
    let status = issue
        .issue_status
        .as_deref()
        .or(issue.status.as_deref())
        .unwrap_or("open")
        .to_ascii_lowercase()
        .replace('_', " ");
    let mut finding = json!({
        "id": issue.key,
        "ruleId": issue.rule,
        "level": level(issue.level),
        "message": issue.message,
        "locations": location(issue.path.as_deref(), issue.text_range.as_ref(), issue.line)
            .into_iter()
            .collect::<Vec<_>>(),
        "codeFlows": flows(&issue.flows),
        "fingerprints": { "sonarKey": issue.key },
        "url": page(server, "project/issues", &[("id", project), ("open", &issue.key)], target),
        "status": status,
        "actions": actions,
    });
    if let Some(score) = score(issue.level) {
        finding["securitySeverity"] = json!(score);
    }
    finding
}

fn hotspot_finding(
    hotspot: &Hotspot,
    server: &SonarServer,
    project: &str,
    target: &Target,
) -> Value {
    let mut finding = json!({
        "id": hotspot.key,
        "ruleId": hotspot.rule_key.clone().or_else(|| hotspot.security_category.clone()).unwrap_or_default(),
        "level": "warning",
        "message": hotspot.message,
        "locations": location(hotspot.path.as_deref(), hotspot.text_range.as_ref(), hotspot.line)
            .into_iter()
            .collect::<Vec<_>>(),
        "codeFlows": flows(&hotspot.flows),
        "fingerprints": { "sonarKey": hotspot.key },
        "url": page(server, "security_hotspots", &[("id", project), ("hotspots", &hotspot.key)], target),
        "status": hotspot.status.as_deref().unwrap_or("TO_REVIEW").to_ascii_lowercase().replace('_', " "),
        "actions": ["hotspotSafe", "hotspotFixed", "hotspotAcknowledged"],
    });
    let probability = match hotspot.level {
        Severity::Critical | Severity::High => Some(8.0),
        Severity::Medium => Some(5.5),
        Severity::Low => Some(3.0),
        Severity::Note => None,
    };
    if let Some(score) = probability {
        finding["securitySeverity"] = json!(score);
    }
    finding
}

/// HTML of a rule's description (SonarQube's) as the Markdown Baku renders (no raw HTML):
/// headings, paragraphs, lists, code blocks and inline code, emphasis; other tags dropped.
pub fn html_to_markdown(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    let mut in_pre = false;
    while let Some(start) = rest.find('<') {
        out.push_str(&decode(&rest[..start], in_pre));
        let Some(end) = rest[start..].find('>') else {
            rest = &rest[start..];
            break;
        };
        let tag = rest[start + 1..start + end].trim().to_ascii_lowercase();
        rest = &rest[start + end + 1..];
        let closing = tag.starts_with('/');
        let name: String = tag
            .trim_start_matches('/')
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric())
            .collect();
        match (name.as_str(), closing) {
            ("h1" | "h2" | "h3" | "h4" | "h5" | "h6", false) => out.push_str("\n\n### "),
            ("h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p" | "div" | "ul" | "ol" | "table", _) => {
                out.push_str("\n\n")
            }
            ("br", _) => out.push('\n'),
            ("li", false) => out.push_str("\n- "),
            ("tr", false) => out.push('\n'),
            ("td" | "th", false) => out.push_str(" | "),
            ("pre", false) => {
                in_pre = true;
                out.push_str("\n\n```\n");
            }
            ("pre", true) => {
                in_pre = false;
                out.push_str("\n```\n\n");
            }
            ("code", _) if !in_pre => out.push('`'),
            ("strong" | "b", _) => out.push_str("**"),
            ("em" | "i", _) => out.push('*'),
            _ => {}
        }
    }
    out.push_str(&decode(rest, in_pre));
    // At most one empty line, no trailing spaces.
    let mut clean = String::with_capacity(out.len());
    let mut blank = 0;
    for line in out.lines() {
        let line = line.trim_end();
        if line.trim().is_empty() {
            blank += 1;
            if blank > 1 {
                continue;
            }
        } else {
            blank = 0;
        }
        clean.push_str(line);
        clean.push('\n');
    }
    clean.trim().to_owned()
}

fn decode(text: &str, keep_spaces: bool) -> String {
    let text = text
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
        .replace("&amp;", "&");
    if keep_spaces {
        text
    } else {
        // Outside a code block, the line breaks of the HTML source are spaces.
        text.replace(['\n', '\r'], " ")
    }
}

fn rule_value(
    detail: Option<&RuleDetail>,
    key: &str,
    name: Option<&str>,
    server: &SonarServer,
) -> Value {
    let mut rule = json!({ "id": key });
    if let Some(name) = detail
        .map(|d| d.name.as_str())
        .filter(|n| !n.is_empty())
        .or(name)
    {
        rule["name"] = json!(name);
        rule["shortDescription"] = json!(name);
    }
    if let Some(detail) = detail {
        let help = detail
            .md_desc
            .clone()
            .filter(|m| !m.trim().is_empty())
            .or_else(|| detail.html_desc.as_deref().map(html_to_markdown));
        if let Some(help) = help {
            rule["helpMarkdown"] = json!(format!("# {}\n\n{help}", detail.name));
        }
        if !detail.tags.is_empty() {
            rule["tags"] = json!(detail.tags);
        }
    }
    let path = match server.organization.as_deref() {
        Some(organization) if server.flavor == Flavor::Sonarcloud => {
            format!("organizations/{organization}/rules")
        }
        _ => "coding_rules".to_owned(),
    };
    rule["helpUri"] = json!(page(
        server,
        &path,
        &[("open", key), ("rule_key", key)],
        &Target::default()
    ));
    rule
}

impl SonarService {
    fn findings(&self, context: &ServiceContext) -> Result<Value, Error> {
        let binding = binding(context);
        let project = project_key(&binding)?;
        let server = server(context, &binding)?;
        let wanted = wanted(context);
        let client = self.client();
        let fetch = |target: Target| {
            let server = &server;
            let project = &project;
            async move {
                let issues_query = IssueQuery {
                    resolved: Some(false),
                    ..IssueQuery::default()
                };
                let hotspots_query = HotspotQuery {
                    status: Some("TO_REVIEW".into()),
                    ..HotspotQuery::default()
                };
                let (issues, hotspots, gate) = tokio::join!(
                    client.issues(server, project, &target, &issues_query),
                    client.hotspots(server, project, &target, &hotspots_query),
                    client.quality_gate(server, project, &target),
                );
                Ok::<_, Error>((target, issues?, hotspots?, gate?))
            }
        };
        let (target, issues, hotspots, gate, fallback) = kit::block_on(context.cancel, async {
            match fetch(wanted.target.clone()).await {
                Ok((t, i, h, g)) => Ok((t, i, h, g, false)),
                Err(e) if wanted.guessed && unknown_branch(&e) => {
                    let (t, i, h, g) = fetch(Target::default()).await?;
                    Ok((t, i, h, g, true))
                }
                Err(e) => Err(e),
            }
        })?;
        // Help of the rules cited (in the client's cache afterwards).
        let mut keys: Vec<String> = Vec::new();
        let mut seen = HashSet::new();
        for key in issues
            .items
            .iter()
            .map(|i| i.rule.clone())
            .chain(hotspots.items.iter().filter_map(|h| h.rule_key.clone()))
        {
            if seen.insert(key.clone()) {
                keys.push(key);
            }
        }
        let wanted_keys: Vec<&str> = keys.iter().take(MAX_RULES).map(String::as_str).collect();
        let details = kit::block_on(context.cancel, async {
            Ok(client
                .rules(&server, &wanted_keys)
                .await
                .unwrap_or_default())
        })?;
        let detail = |key: &str| details.iter().find(|d| d.key == key);
        let issue_rules: Vec<Value> = {
            let mut cited = HashSet::new();
            issues
                .items
                .iter()
                .filter(|i| cited.insert(i.rule.clone()))
                .map(|i| {
                    let name = issues
                        .rules
                        .iter()
                        .find(|r| r.key == i.rule)
                        .and_then(|r| r.name.as_deref());
                    rule_value(detail(&i.rule), &i.rule, name, &server)
                })
                .collect()
        };
        let hotspot_rules: Vec<Value> = {
            let mut cited = HashSet::new();
            hotspots
                .items
                .iter()
                .filter_map(|h| h.rule_key.clone().or_else(|| h.security_category.clone()))
                .filter(|k| cited.insert(k.clone()))
                .map(|k| rule_value(detail(&k), &k, None, &server))
                .collect()
        };
        Ok(json!({
            "project": project,
            "server": server.url,
            "flavor": server.flavor,
            "target": target,
            "fallback": fallback,
            "gate": gate,
            "dashboard": page(&server, "dashboard", &[("id", &project)], &target),
            "issues": {
                "rules": issue_rules,
                "findings": issues.items.iter().map(|i| issue_finding(i, &server, &project, &target)).collect::<Vec<_>>(),
                "total": issues.total,
                "truncated": issues.truncated,
            },
            "hotspots": {
                "rules": hotspot_rules,
                "findings": hotspots.items.iter().map(|h| hotspot_finding(h, &server, &project, &target)).collect::<Vec<_>>(),
                "total": hotspots.total,
                "truncated": hotspots.truncated,
            },
        }))
    }

    fn transition(&self, context: &ServiceContext, params: &Value) -> Result<Value, Error> {
        let issue = required(params, "issue")?;
        let wanted = match required(params, "transition")? {
            "accept" => "accept",
            "falsePositive" | "falsepositive" => "falsepositive",
            "reopen" => "reopen",
            "confirm" => "confirm",
            other => {
                return Err(Error::new(ErrorCode::InvalidData)
                    .subject("transition")
                    .detail(other.to_owned()))
            }
        };
        let server = server(context, &binding(context))?;
        let client = self.client();
        let updated = kit::block_on(context.cancel, async {
            match client.transition(&server, issue, wanted).await {
                // SonarQube before 10.4: "won't fix" instead of "accept".
                Err(e) if wanted == "accept" && e.code == bestiaire_analysis::ErrorCode::Api => {
                    Ok(client.transition(&server, issue, "wontfix").await?)
                }
                other => Ok(other?),
            }
        })?;
        Ok(json!({
            "key": updated.key,
            "status": updated.issue_status.or(updated.status),
            "resolution": updated.resolution,
        }))
    }

    fn assign(&self, context: &ServiceContext, params: &Value) -> Result<Value, Error> {
        let issue = required(params, "issue")?;
        // The `assignee` setting (a login), else the owner of the token.
        let assignee = text(params, "assignee")
            .or_else(|| context.setting("assignee"))
            .unwrap_or("_me");
        let server = server(context, &binding(context))?;
        let client = self.client();
        let updated = kit::block_on(context.cancel, async {
            Ok(client.assign(&server, issue, Some(assignee)).await?)
        })?;
        Ok(
            json!({ "key": issue, "assignee": updated.and_then(|i| i.assignee).unwrap_or_else(|| assignee.to_owned()) }),
        )
    }

    fn review(&self, context: &ServiceContext, params: &Value) -> Result<Value, Error> {
        let hotspot = required(params, "hotspot")?;
        let resolution = match required(params, "resolution")? {
            "safe" | "SAFE" => "SAFE",
            "fixed" | "FIXED" => "FIXED",
            "acknowledged" | "ACKNOWLEDGED" => "ACKNOWLEDGED",
            other => {
                return Err(Error::new(ErrorCode::InvalidData)
                    .subject("resolution")
                    .detail(other.to_owned()))
            }
        };
        let comment = text(params, "comment");
        let server = server(context, &binding(context))?;
        let client = self.client();
        kit::block_on(context.cancel, async {
            Ok(client
                .review_hotspot(&server, hotspot, "REVIEWED", Some(resolution), comment)
                .await?)
        })?;
        Ok(json!({ "key": hotspot, "status": "reviewed", "resolution": resolution }))
    }

    fn test(&self, context: &ServiceContext) -> Result<Value, Error> {
        let binding = binding(context);
        let server = server(context, &binding)?;
        let client = self.client();
        let (version, valid) = kit::block_on(context.cancel, async {
            let version = client.version(&server).await.ok();
            let valid = client.validate(&server).await?;
            Ok((version, valid))
        })?;
        Ok(json!({
            "server": server.url,
            "flavor": server.flavor,
            "version": version,
            "valid": valid,
            "project": binding.project_key,
        }))
    }

    /// `auto`: the .NET scanner for a solution or a project, `sonar-scanner` otherwise.
    fn scanner(context: &ServiceContext) -> Scanner {
        match context.setting("scanner") {
            Some("dotnet") => Scanner::Dotnet,
            Some("cli") => Scanner::Cli,
            _ => {
                let workspace = context.workspace.unwrap_or_default().to_ascii_lowercase();
                if [".sln", ".slnx", ".csproj", ".slnf"]
                    .iter()
                    .any(|e| workspace.ends_with(e))
                {
                    Scanner::Dotnet
                } else {
                    Scanner::Cli
                }
            }
        }
    }

    fn settings(context: &ServiceContext) -> Result<ScannerSettings, Error> {
        let binding = binding(context);
        let server = server(context, &binding)?;
        let mut properties =
            sonar::parse_properties(context.setting("properties").unwrap_or_default());
        if let Some(pr) = context.setting("pullRequest") {
            properties.push(("sonar.pullrequest.key".into(), pr.to_owned()));
        } else if let Some(branch) = context.setting("branch") {
            properties.push(("sonar.branch.name".into(), branch.to_owned()));
        }
        Ok(ScannerSettings {
            host_url: server.url.clone(),
            // Never in the command line: `SONAR_TOKEN` (secretEnv), filled in by the core.
            token: String::new(),
            project_key: project_key(&binding)?,
            project_name: binding.project_name.clone().unwrap_or_default(),
            organization: server.organization.clone().unwrap_or_default(),
            properties,
            wait_quality_gate: false,
        })
    }

    fn command(context: &ServiceContext, program: &str, args: Vec<String>) -> Result<Value, Error> {
        let mut secret_env = Map::new();
        if context.secret("token")?.is_some() {
            secret_env.insert("SONAR_TOKEN".into(), json!("token"));
        }
        Ok(json!({ "program": program, "args": args, "secretEnv": secret_env }))
    }

    fn wait_task(&self, context: &ServiceContext, params: &Value) -> Result<Value, Error> {
        context.plugin.permissions.check_workspace(false)?;
        let root = context.root()?;
        let task = sonar::REPORT_TASK_FILES
            .iter()
            .find_map(|f| std::fs::read_to_string(root.join(f)).ok())
            .map(|t| ReportTask::parse(&t))
            .and_then(|t| t.ce_task_id.clone().map(|id| (id, t)));
        let Some((id, report)) = task else {
            return Err(Error::new(ErrorCode::NotFound).subject("report-task.txt"));
        };
        let server = server(context, &binding(context))?;
        let max = params
            .get("timeoutMs")
            .and_then(Value::as_u64)
            .map(Duration::from_millis)
            .unwrap_or(Duration::from_secs(600))
            .min(MAX_WAIT);
        let poll = params
            .get("pollMs")
            .and_then(Value::as_u64)
            .map(Duration::from_millis)
            .unwrap_or(Duration::from_secs(2));
        let client = self.client();
        let (task, gate) = kit::block_on(context.cancel, async {
            let task = client.wait_task(&server, &id, poll, max).await?;
            let gate = match task.analysis_id.as_deref() {
                Some(analysis) => client.analysis_gate(&server, analysis).await.ok(),
                None => None,
            };
            Ok((task, gate))
        })?;
        Ok(json!({ "task": task, "gate": gate, "dashboard": report.dashboard_url }))
    }
}

impl PluginService for SonarService {
    fn name(&self) -> &'static str {
        "sonar"
    }

    fn public(&self) -> bool {
        false
    }

    fn call(&self, context: &ServiceContext, method: &str, params: Value) -> Result<Value, Error> {
        match method {
            "binding" => {
                let binding = binding(context);
                let target = wanted(context).target;
                Ok(json!({
                    "binding": binding,
                    "target": target,
                    "server": context.setting("server").unwrap_or(SONARCLOUD),
                    "scanner": Self::scanner(context),
                }))
            }
            "test" => self.test(context),
            "findings" => self.findings(context),
            "transition" => self.transition(context, &params),
            "assign" => self.assign(context, &params),
            "reviewHotspot" => self.review(context, &params),
            "scanner" => Ok(json!(Self::scanner(context))),
            "begin" => {
                let settings = Self::settings(context)?;
                Self::command(
                    context,
                    "dotnet",
                    sonar::scanner_arguments(Scanner::Dotnet, &settings),
                )
            }
            "build" => {
                let mut args = vec!["build".to_owned()];
                if let Some(target) = context.workspace.filter(|w| {
                    let lower = w.to_ascii_lowercase();
                    [".sln", ".slnx", ".csproj", ".slnf"]
                        .iter()
                        .any(|e| lower.ends_with(e))
                }) {
                    args.push(target.to_owned());
                }
                // The scanner needs every compilation, not only the out-of-date ones.
                args.push("--no-incremental".into());
                Ok(json!({ "program": "dotnet", "args": args, "secretEnv": {} }))
            }
            "end" => Self::command(context, "dotnet", sonar::end_arguments("")),
            "cli" => {
                let settings = Self::settings(context)?;
                Self::command(
                    context,
                    "sonar-scanner",
                    sonar::scanner_arguments(Scanner::Cli, &settings),
                )
            }
            "waitTask" => self.wait_task(context, &params),
            _ => Err(unknown("sonar", method)),
        }
    }
}

#[cfg(test)]
mod tests;
