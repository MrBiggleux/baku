//! `Wf3Model` (ADR 0020, decision W4), as `Baku.Wf3` writes it and the UI reads it
//! (`src/lib/wf3/types.ts`). Kinds and codes stay strings: the reader is the authority on their
//! values and the UI translates them, so a new kind never breaks the engine.

use serde::{Deserialize, Serialize};

/// What `Baku.Wf3 read` gives for one project.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3ReadResult {
    pub format_version: u32,
    pub project: String,
    #[serde(default)]
    pub workflows: Vec<Wf3Workflow>,
    #[serde(default)]
    pub custom_activities: Vec<Wf3CustomActivity>,
    #[serde(default)]
    pub problems: Vec<Wf3Problem>,
    #[serde(default)]
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3Workflow {
    pub name: String,
    pub full_name: String,
    /// `sequential`, `state-machine` or `activity`.
    pub kind: String,
    /// `xoml` or `code`.
    pub source: String,
    pub file: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code_file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rules_file: Option<String>,
    pub root: Wf3Activity,
    #[serde(default)]
    pub fields: Vec<Wf3Field>,
    #[serde(default)]
    pub rule_sets: Vec<Wf3RuleSet>,
    #[serde(default)]
    pub conditions: Vec<Wf3Condition>,
    #[serde(default)]
    pub findings: Vec<Wf3Finding>,
    #[serde(default)]
    pub activity_count: u32,
    #[serde(default)]
    pub complexity: u8,
    /// `csharp` or `corewf`.
    pub recommended: String,
    #[serde(default)]
    pub recommended_because: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3Activity {
    pub name: String,
    #[serde(rename = "type")]
    pub type_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub full_type: Option<String>,
    pub kind: String,
    #[serde(default)]
    pub properties: Vec<Wf3Property>,
    #[serde(default)]
    pub children: Vec<Wf3Activity>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<Wf3Location>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3Property {
    pub name: String,
    pub value: String,
    pub kind: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3Location {
    pub file: String,
    pub line: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub column: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3Field {
    pub name: String,
    #[serde(rename = "type")]
    pub type_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dependency_property: Option<bool>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3RuleSet {
    pub name: String,
    pub chaining: String,
    #[serde(default)]
    pub rules: Vec<Wf3Rule>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3Rule {
    pub name: String,
    #[serde(default)]
    pub priority: i32,
    #[serde(default)]
    pub active: bool,
    pub reevaluation: String,
    pub condition: String,
    #[serde(default)]
    pub then: Vec<String>,
    #[serde(default, rename = "else")]
    pub otherwise: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3Condition {
    pub name: String,
    pub expression: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3Finding {
    pub code: String,
    pub severity: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub activity: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3CustomActivity {
    pub full_name: String,
    pub base_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub assembly: Option<String>,
    #[serde(default)]
    pub properties: Vec<Wf3Field>,
    #[serde(default)]
    pub overrides_execute: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3Problem {
    pub file: String,
    pub message: String,
}
