//! SARIF 2.1.0 → findings of the plugin API (`FindingsBatch` of `@baku/plugin-api`), the `sarif`
//! core service: CodeQL, Semgrep, Roslyn analyzers (`ErrorLog`), ESLint… write SARIF; a plugin
//! asks the core to read it rather than parsing tens of megabytes of JSON in its worker.
//!
//! Kept: rules (help Markdown, `security-severity`, tags), results (level, message with its
//! arguments, locations relative to the workspace root, code flows, fingerprints).

use std::path::Path;

use serde::Serialize;
use serde_json::{Map, Value};

use crate::{Error, ErrorCode};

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
}

fn text_of(value: &Value) -> Option<String> {
    value
        .get("markdown")
        .or_else(|| value.get("text"))
        .and_then(Value::as_str)
        .map(str::to_owned)
}

/// `{0}` placeholders of a message filled with its `arguments`.
fn message_of(message: &Value) -> String {
    let mut text = message
        .get("text")
        .or_else(|| message.get("markdown"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();
    if let Some(arguments) = message.get("arguments").and_then(Value::as_array) {
        for (i, argument) in arguments.iter().enumerate() {
            text = text.replace(&format!("{{{i}}}"), argument.as_str().unwrap_or_default());
        }
    }
    text
}

fn severity(properties: Option<&Value>) -> Option<f64> {
    let value = properties?.get("security-severity")?;
    value
        .as_f64()
        .or_else(|| value.as_str().and_then(|s| s.trim().parse().ok()))
}

/// `%20` and friends.
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = |b: u8| (b as char).to_digit(16);
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(high), Some(low)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push((high * 16 + low) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A SARIF URI as a path relative to `root` when inside it (`/` separators), else as written.
fn path_of(uri: &str, root: &Path) -> String {
    let decoded = percent_decode(uri);
    let path = decoded
        .strip_prefix("file:///")
        .map(|p| {
            // `file:///C:/x` on Windows, `file:///home/x` elsewhere.
            if p.as_bytes().get(1) == Some(&b':') {
                p.to_owned()
            } else {
                format!("/{p}")
            }
        })
        .or_else(|| decoded.strip_prefix("file://").map(str::to_owned))
        .unwrap_or(decoded);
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

fn location_of(location: &Value, root: &Path) -> Option<Location> {
    let physical = location.get("physicalLocation")?;
    let uri = physical.get("artifactLocation")?.get("uri")?.as_str()?;
    let region = physical.get("region");
    let number = |key: &str| {
        region
            .and_then(|r| r.get(key))
            .and_then(Value::as_u64)
            .map(|n| n as u32)
    };
    Some(Location {
        path: path_of(uri, root),
        start_line: number("startLine").unwrap_or(1),
        start_column: number("startColumn"),
        end_line: number("endLine"),
        end_column: number("endColumn"),
        message: location
            .get("message")
            .map(message_of)
            .filter(|m| !m.is_empty()),
    })
}

fn rule_of(rule: &Value) -> Option<Rule> {
    let properties = rule.get("properties");
    Some(Rule {
        id: rule.get("id")?.as_str()?.to_owned(),
        name: rule.get("name").and_then(Value::as_str).map(str::to_owned),
        short_description: rule.get("shortDescription").and_then(text_of),
        help_markdown: rule
            .get("help")
            .and_then(text_of)
            .or_else(|| rule.get("fullDescription").and_then(text_of)),
        help_uri: rule
            .get("helpUri")
            .and_then(Value::as_str)
            .map(str::to_owned),
        tags: properties
            .and_then(|p| p.get("tags"))
            .and_then(Value::as_array)
            .map(|tags| {
                tags.iter()
                    .filter_map(|t| t.as_str().map(str::to_owned))
                    .collect()
            })
            .unwrap_or_default(),
        security_severity: severity(properties),
        level: rule
            .get("defaultConfiguration")
            .and_then(|c| c.get("level"))
            .and_then(Value::as_str)
            .map(str::to_owned),
    })
}

/// Reads a SARIF log (`root`: workspace root, to make the paths relative).
pub fn parse(text: &str, root: &Path) -> Result<FindingsBatch, Error> {
    let log: Value = serde_json::from_str(text).map_err(|e| {
        Error::new(ErrorCode::InvalidData)
            .subject("SARIF")
            .detail(e)
    })?;
    let runs = log.get("runs").and_then(Value::as_array).ok_or_else(|| {
        Error::new(ErrorCode::InvalidData)
            .subject("SARIF")
            .detail("no runs")
    })?;
    let mut batch = FindingsBatch::default();
    let mut known = std::collections::HashSet::new();
    for (r, run) in runs.iter().enumerate() {
        let tool = run.get("tool");
        let mut rules: Vec<Rule> = Vec::new();
        let components = tool.and_then(|t| t.get("driver")).into_iter().chain(
            tool.and_then(|t| t.get("extensions"))
                .and_then(Value::as_array)
                .into_iter()
                .flatten(),
        );
        for component in components {
            for rule in component
                .get("rules")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
            {
                if let Some(rule) = rule_of(rule) {
                    rules.push(rule);
                }
            }
        }
        // Rules of the driver, by index (`ruleIndex`).
        let driver_rules: Vec<&Rule> = rules.iter().collect();
        for (i, result) in run
            .get("results")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .enumerate()
        {
            if batch.findings.len() >= MAX_RESULTS {
                batch.truncated = true;
                break;
            }
            let rule_id = result
                .get("ruleId")
                .and_then(Value::as_str)
                .or_else(|| {
                    result
                        .get("rule")
                        .and_then(|r| r.get("id"))
                        .and_then(Value::as_str)
                })
                .map(str::to_owned)
                .or_else(|| {
                    result
                        .get("ruleIndex")
                        .and_then(Value::as_u64)
                        .and_then(|i| driver_rules.get(i as usize))
                        .map(|r| r.id.clone())
                })
                .unwrap_or_else(|| "unknown".into());
            let rule = rules.iter().find(|x| x.id == rule_id);
            let level = result
                .get("level")
                .and_then(Value::as_str)
                .map(str::to_owned)
                .or_else(|| rule.and_then(|x| x.level.clone()))
                .unwrap_or_else(|| "warning".into());
            let locations: Vec<Location> = result
                .get("locations")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|l| location_of(l, root))
                .collect();
            let code_flows = result
                .get("codeFlows")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .flat_map(|flow| {
                    let message = flow
                        .get("message")
                        .map(message_of)
                        .filter(|m| !m.is_empty());
                    flow.get("threadFlows")
                        .and_then(Value::as_array)
                        .into_iter()
                        .flatten()
                        .map(move |thread| CodeFlow {
                            message: message.clone(),
                            steps: thread
                                .get("locations")
                                .and_then(Value::as_array)
                                .into_iter()
                                .flatten()
                                .filter_map(|l| l.get("location"))
                                .filter_map(|l| location_of(l, root))
                                .collect(),
                        })
                })
                .filter(|f| !f.steps.is_empty())
                .collect();
            let mut fingerprints = Map::new();
            for key in ["fingerprints", "partialFingerprints"] {
                if let Some(map) = result.get(key).and_then(Value::as_object) {
                    fingerprints.extend(map.clone());
                }
            }
            batch.findings.push(Finding {
                id: result
                    .get("guid")
                    .and_then(Value::as_str)
                    .map(str::to_owned)
                    .unwrap_or_else(|| format!("{r}:{i}")),
                security_severity: severity(result.get("properties"))
                    .or_else(|| rule.and_then(|x| x.security_severity)),
                rule_id,
                level,
                message: result.get("message").map(message_of).unwrap_or_default(),
                locations,
                code_flows,
                fingerprints,
            });
        }
        for rule in rules {
            if known.insert(rule.id.clone()) {
                batch.rules.push(rule);
            }
        }
    }
    Ok(batch)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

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
                    "message": { "text": "This query depends on [{0}](1).", "arguments": ["user input"] },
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
        let finding = &batch.findings[0];
        assert_eq!(finding.rule_id, "cs/sql-injection");
        assert_eq!(finding.level, "error");
        assert_eq!(finding.security_severity, Some(8.8));
        assert_eq!(finding.message, "This query depends on [user input](1).");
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
    fn refuses_what_is_not_sarif() {
        assert!(parse("{}", Path::new("/")).is_err());
        assert!(parse("nope", Path::new("/")).is_err());
        assert!(parse(r#"{"runs":[]}"#, Path::new("/"))
            .unwrap()
            .findings
            .is_empty());
    }
}
