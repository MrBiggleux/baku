//! SARIF 2.1.0 → findings of the plugin API (`FindingsBatch` of `@baku/plugin-api`), the `sarif`
//! core service: CodeQL, Semgrep, Roslyn analyzers (`ErrorLog`), ESLint… write SARIF; a plugin
//! asks the core to read it rather than parsing tens of megabytes of JSON in its worker.
//!
//! The log is read by the Bestiaire kit (`bestiaire_analysis::sarif`: tolerant reading, rules of
//! the CodeQL packs found by `toolComponent`, plain messages, resolved levels and severities)
//! and converted here to the plugin API's shapes: rules (help Markdown, `security-severity`,
//! tags), results (level, message, primary location relative to the workspace root, code flows,
//! fingerprint). Results suppressed in the code or by the tool are left out (`suppressed` counts
//! them), as GitHub closes them.

use std::collections::HashSet;
use std::path::Path;

use bestiaire_analysis::sarif;
use serde::Serialize;
use serde_json::{Map, Value};

use crate::Error;

/// Results read at most from one log (a larger log is cut, `truncated` set).
pub const MAX_RESULTS: usize = 100_000;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    pub path: String,
    pub start_line: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_column: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_line: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_column: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeFlow {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    pub steps: Vec<Location>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub short_description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub help_markdown: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub help_uri: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub security_severity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    pub id: String,
    pub rule_id: String,
    pub level: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub security_severity: Option<f64>,
    pub locations: Vec<Location>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub code_flows: Vec<CodeFlow>,
    #[serde(skip_serializing_if = "Map::is_empty")]
    pub fingerprints: Map<String, Value>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FindingsBatch {
    pub rules: Vec<Rule>,
    pub findings: Vec<Finding>,
    pub truncated: bool,
    /// Results suppressed in the code or by the tool, left out.
    pub suppressed: usize,
}

/// A SARIF path as a path relative to `root` when inside it (`/` separators), else as written
/// (the kit has already removed `file://` and decoded `%20`).
pub fn relative_path(path: &str, root: &Path) -> String {
    let path = path.replace('\\', "/");
    let root = root.display().to_string().replace('\\', "/");
    let root = root.trim_end_matches('/');
    let relative = if cfg!(windows) {
        path.to_lowercase()
            .strip_prefix(&format!("{}/", root.to_lowercase()))
            .map(|_| path[root.len() + 1..].to_owned())
    } else {
        path.strip_prefix(&format!("{root}/")).map(str::to_owned)
    };
    relative.unwrap_or_else(|| path.trim_start_matches("./").to_owned())
}

fn location_of(place: &sarif::Place, root: &Path) -> Option<Location> {
    let number = |n: Option<u64>| n.map(|n| n.min(u32::MAX as u64) as u32);
    Some(Location {
        path: relative_path(place.path.as_deref()?, root),
        start_line: number(place.start_line).unwrap_or(1),
        start_column: number(place.start_column),
        end_line: number(place.end_line),
        end_column: number(place.end_column),
        message: place.message.clone(),
    })
}

fn rule_of(rule: &sarif::Rule) -> Rule {
    Rule {
        id: rule.id.clone(),
        name: rule.name.clone(),
        short_description: rule.short_description.clone(),
        help_markdown: rule
            .help_markdown
            .clone()
            .or_else(|| rule.help_text.clone())
            .or_else(|| rule.full_description.clone()),
        help_uri: rule.help_uri.clone(),
        tags: rule.tags.clone(),
        security_severity: rule.security_severity,
        level: Some(rule.level.as_str().to_owned()),
    }
}

/// Reads a SARIF log (`root`: workspace root, to make the paths relative).
pub fn parse(text: &str, root: &Path) -> Result<FindingsBatch, Error> {
    parse_filtered(text, root, None)
}

/// Same, keeping only the findings whose primary location is one of `only` (paths relative to
/// the workspace root): the changed files of an analysis of a change.
pub fn parse_filtered(
    text: &str,
    root: &Path,
    only: Option<&HashSet<String>>,
) -> Result<FindingsBatch, Error> {
    let report = sarif::SarifLog::parse(text)
        .map_err(|e| Error::from(e).subject("SARIF"))?
        .report();
    let mut batch = FindingsBatch::default();
    let mut cited = HashSet::new();
    for (i, finding) in report.findings.iter().enumerate() {
        if finding.suppressed {
            batch.suppressed += 1;
            continue;
        }
        let primary = finding.location.as_ref().and_then(|p| location_of(p, root));
        if let Some(only) = only {
            if !primary.as_ref().is_some_and(|l| only.contains(&l.path)) {
                continue;
            }
        }
        if batch.findings.len() >= MAX_RESULTS {
            batch.truncated = true;
            break;
        }
        let code_flows = finding
            .flows
            .iter()
            .map(|flow| CodeFlow {
                message: flow.message.clone(),
                steps: flow
                    .steps
                    .iter()
                    .filter_map(|p| location_of(p, root))
                    .collect(),
            })
            .filter(|f| !f.steps.is_empty())
            .collect();
        let mut fingerprints = Map::new();
        if let Some(fingerprint) = &finding.fingerprint {
            // The kit keeps `primaryLocationLineHash` first (CodeQL), else another fingerprint.
            fingerprints.insert(
                "primaryLocationLineHash".into(),
                Value::String(fingerprint.clone()),
            );
        }
        cited.insert(finding.rule_id.clone());
        batch.findings.push(Finding {
            id: format!("{}:{i}", finding.run),
            rule_id: finding.rule_id.clone(),
            level: finding.level.as_str().to_owned(),
            message: finding.message.clone(),
            security_severity: finding.security_severity,
            locations: primary.into_iter().collect(),
            code_flows,
            fingerprints,
        });
    }
    batch.rules = report
        .rules
        .iter()
        .filter(|r| cited.contains(&r.id))
        .map(rule_of)
        .collect();
    Ok(batch)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const CSHARP: &str = include_str!(
        "../../../../vendor/bestiaire/crates/bestiaire-analysis/fixtures/sarif/codeql-csharp.sarif"
    );

    #[test]
    fn reads_a_codeql_log() {
        let log = json!({
            "version": "2.1.0",
            "runs": [{
                "tool": { "driver": { "name": "CodeQL", "rules": [{
                    "id": "cs/sql-injection",
                    "name": "SqlInjection",
                    "shortDescription": { "text": "SQL query built from user-controlled sources" },
                    "help": { "text": "t", "markdown": "# SQL injection\nUse parameters." },
                    "defaultConfiguration": { "level": "error" },
                    "properties": { "tags": ["security", "external/cwe/cwe-089"], "security-severity": "8.8" }
                }] } },
                "results": [{
                    "ruleIndex": 0,
                    "message": { "text": "This query depends on {0} ([source](1)).", "arguments": ["user input"] },
                    "locations": [{ "physicalLocation": {
                        "artifactLocation": { "uri": "src/Contoso.Shop.Api/Orders%20Controller.cs", "uriBaseId": "%SRCROOT%" },
                        "region": { "startLine": 42, "startColumn": 9, "endColumn": 30 }
                    } }],
                    "partialFingerprints": { "primaryLocationLineHash": "abc:1" },
                    "codeFlows": [{ "threadFlows": [{ "locations": [
                        { "location": { "message": { "text": "source" }, "physicalLocation": {
                            "artifactLocation": { "uri": "file:///work/shop/src/A.cs" }, "region": { "startLine": 3 } } } },
                        { "location": { "physicalLocation": {
                            "artifactLocation": { "uri": "src/B.cs" }, "region": { "startLine": 9 } } } }
                    ] }] }]
                }, {
                    "ruleIndex": 0,
                    "message": { "text": "Suppressed in the code." },
                    "locations": [{ "physicalLocation": {
                        "artifactLocation": { "uri": "src/C.cs" }, "region": { "startLine": 1 } } }],
                    "suppressions": [{ "kind": "inSource" }]
                }]
            }]
        });
        let batch = parse(&log.to_string(), Path::new("/work/shop")).unwrap();
        assert_eq!(batch.rules.len(), 1);
        assert_eq!(batch.rules[0].security_severity, Some(8.8));
        assert_eq!(
            batch.rules[0].help_markdown.as_deref(),
            Some("# SQL injection\nUse parameters.")
        );
        assert_eq!(batch.findings.len(), 1);
        assert_eq!(batch.suppressed, 1);
        let finding = &batch.findings[0];
        assert_eq!(finding.rule_id, "cs/sql-injection");
        assert_eq!(finding.level, "error");
        assert_eq!(finding.security_severity, Some(8.8));
        // Plain text: the arguments filled, the links replaced by their text.
        assert_eq!(
            finding.message,
            "This query depends on user input (source)."
        );
        assert_eq!(
            finding.locations[0].path,
            "src/Contoso.Shop.Api/Orders Controller.cs"
        );
        assert_eq!(finding.locations[0].start_column, Some(9));
        assert_eq!(finding.code_flows[0].steps.len(), 2);
        assert_eq!(finding.code_flows[0].steps[0].path, "src/A.cs");
        assert_eq!(
            finding.code_flows[0].steps[0].message.as_deref(),
            Some("source")
        );
        assert_eq!(finding.fingerprints["primaryLocationLineHash"], "abc:1");
        // Serialised as the plugin API's types.
        let json = serde_json::to_value(finding).unwrap();
        assert_eq!(json["ruleId"], "cs/sql-injection");
        assert_eq!(json["locations"][0]["startLine"], 42);
    }

    #[test]
    fn reads_the_kit_fixture_and_filters_by_path() {
        let all = parse(CSHARP, Path::new("/src")).unwrap();
        assert_eq!(all.findings.len(), 3);
        // Rules of the CodeQL pack (`toolComponent`).
        assert!(all.rules.iter().any(|r| r.id == "cs/web/xss"));
        let sql = &all.findings[0];
        assert!(sql.code_flows[0].steps.len() >= 2);
        let only: HashSet<String> = ["Services/Report Builder.cs".to_owned()].into();
        let changed = parse_filtered(CSHARP, Path::new("/src"), Some(&only)).unwrap();
        assert_eq!(changed.findings.len(), 1);
        assert_eq!(
            changed.findings[0].rule_id,
            "cs/useless-assignment-to-local"
        );
        assert_eq!(changed.rules.len(), 1);
    }

    #[test]
    fn refuses_what_is_not_sarif() {
        assert!(parse("{}", Path::new("/")).is_err());
        assert!(parse("nope", Path::new("/")).is_err());
        assert!(parse(r#"{"runs":[]}"#, Path::new("/"))
            .unwrap()
            .findings
            .is_empty());
    }
}
