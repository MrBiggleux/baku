//! Manifest of a plugin (`baku-plugin.json`, ADR 0010): parsing and validation with coded
//! errors. The JSON schema for authors is `packages/plugin-api/baku-plugin.schema.json` and the
//! TypeScript types `packages/plugin-api/src/manifest.ts`; this module is the reference.

use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};

use super::permissions::Permissions;
use crate::{Error, ErrorCode};

/// File name of the manifest at the root of a plugin.
pub const MANIFEST_FILE: &str = "baku-plugin.json";

/// Version of the plugin API implemented by this Baku (`API_VERSION` of `@baku/plugin-api`).
pub const API_VERSION: &str = "1.2.0";

/// Events a plugin can follow (`EVENT_NAMES` of `@baku/plugin-api`).
pub const EVENT_NAMES: &[&str] = &[
    "workspace.opened",
    "file.saved",
    "build.finished",
    "tests.finished",
    "debug.finished",
    "task.finished",
];

/// Icons a plugin may name (`ICON_NAMES` of `@baku/plugin-api`).
pub const ICON_NAMES: &[&str] = &[
    "alert",
    "bug",
    "check",
    "clock",
    "comment",
    "file",
    "folder",
    "git-branch",
    "git-pull-request",
    "info",
    "issue",
    "link",
    "play",
    "refresh",
    "shield",
    "sparkles",
    "star",
    "tag",
    "user",
    "x",
];

/// Largest manifest read (it is small JSON).
const MAX_MANIFEST_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    #[serde(rename = "$schema", default, skip_serializing)]
    pub schema: Option<String>,
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub license: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub homepage: Option<String>,
    pub engines: Engines,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub main: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native: Option<NativeSide>,
    pub activation_events: Vec<String>,
    #[serde(default)]
    pub contributes: Contributions,
    #[serde(default)]
    pub permissions: Permissions,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Engines {
    pub baku: String,
    pub api: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NativeSide {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Contributions {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub commands: Vec<CommandContribution>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub settings: Vec<SettingContribution>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub status_items: Vec<Titled>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub output_channels: Vec<Titled>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub views: Vec<ViewContribution>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub findings: Vec<Titled>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub finding_actions: Vec<FindingAction>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub editor_patterns: Vec<EditorPattern>,
    /// Code templates (design patterns, issue #55): folders of the plugin holding a template
    /// manifest and its files, registered in the same registry as the built-in ones.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub templates: Vec<TemplateContribution>,
    /// Documents offered to the AI panel (API 1.2, issue #64): Confluence pages, Jira issues.
    /// The plugin answers `aiContext.search`, `aiContext.fetch` and, with `comment`,
    /// `aiContext.comment`; what it reads still goes through its own permissions.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ai_context: Vec<AiContextContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AiContextContribution {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    /// Placeholder of the picker's search field.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub placeholder: Option<String>,
    /// The plugin can post a Markdown comment on one of its documents (confirmed by the user).
    #[serde(default)]
    pub comment: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TemplateContribution {
    pub id: String,
    pub title: String,
    /// Folder of the template, relative to the plugin folder.
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Titled {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CommandContribution {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SettingType {
    String,
    Url,
    Boolean,
    Number,
    Enum,
    /// Kept in the OS keychain under the plugin's namespace, never in the settings file.
    Secret,
    /// A list of items edited by the user (Jira sites, GitHub accounts, webhooks), each an
    /// object of the setting's `fields` plus its `id` (`[a-z0-9][a-z0-9_-]{0,31}`, given by
    /// Baku). A `secret` field of item `x` is the keychain entry `<key>.x.<field>`.
    List,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SettingContribution {
    pub key: String,
    #[serde(rename = "type")]
    pub kind: SettingType,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<SettingOption>,
    /// `list`: the fields of an item (any type but `list`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<SettingContribution>,
}

impl SettingContribution {
    /// A field of a `list` setting.
    pub fn field(&self, key: &str) -> Option<&SettingContribution> {
        self.fields.iter().find(|f| f.key == key)
    }
}

/// Id of an item of a `list` setting: `[a-z0-9][a-z0-9_-]{0,31}` (part of keychain names).
pub fn is_item_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 32
        && id
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '_' | '-'))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SettingOption {
    pub value: String,
    pub title: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ViewKind {
    Tree,
    Table,
    Markdown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ViewContribution {
    pub id: String,
    pub title: String,
    pub kind: ViewKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FindingAction {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub collections: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EditorPattern {
    pub id: String,
    pub regex: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub languages: Vec<String>,
    #[serde(default)]
    pub hover: bool,
    #[serde(default)]
    pub link: bool,
    /// Baku asks the plugin which matches of a document are real (`editor.verify`, one batch
    /// per document) and links only those (issue keys that exist).
    #[serde(default)]
    pub verify: bool,
}

fn invalid(subject: impl Into<String>, detail: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::PluginInvalid)
        .subject(subject)
        .detail(detail)
}

/// `baku.codeql`: lower case, at least two dot-separated parts, 64 characters at most.
pub fn is_plugin_id(id: &str) -> bool {
    let parts: Vec<&str> = id.split('.').collect();
    id.len() <= 64
        && parts.len() >= 2
        && parts.iter().all(|p| {
            !p.is_empty()
                && p.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
                && p.chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        })
}

/// Id of a contribution, a setting key: `[A-Za-z0-9][A-Za-z0-9._-]{0,63}`.
pub fn is_local_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

/// A relative path inside the plugin folder (`/` separators, no `..`, not absolute).
pub fn is_inner_path(path: &str) -> bool {
    !path.is_empty()
        && !path.starts_with('/')
        && !path.contains('\\')
        && !path.contains(':')
        && path.split('/').all(|p| !p.is_empty() && p != "..")
}

fn check_text(subject: &str, text: &str) -> Result<(), Error> {
    if text.trim().is_empty() || text.chars().count() > 400 {
        return Err(invalid(subject, "empty or longer than 400 characters"));
    }
    Ok(())
}

/// Title, options and default of a setting (or of a field of a `list` setting).
fn check_setting(subject: &str, setting: &SettingContribution) -> Result<(), Error> {
    check_text(subject, &setting.title)?;
    if setting.kind == SettingType::Enum && setting.options.is_empty() {
        return Err(invalid(subject, "an enum setting needs `options`"));
    }
    if let Some(default) = &setting.default {
        let fits = match setting.kind {
            SettingType::Boolean => default.is_boolean(),
            SettingType::Number => default.is_number(),
            SettingType::Secret => false,
            SettingType::Enum => setting
                .options
                .iter()
                .any(|o| default.as_str() == Some(&o.value)),
            SettingType::String | SettingType::Url => default.is_string(),
            SettingType::List => default.is_array(),
        };
        if !fits {
            return Err(invalid(subject, "default of the wrong type"));
        }
    }
    Ok(())
}

/// Ids unique and well-formed in one list of contributions.
fn check_ids<'a>(
    subject: &str,
    ids: impl Iterator<Item = &'a str>,
) -> Result<HashSet<&'a str>, Error> {
    let mut seen = HashSet::new();
    for id in ids {
        if !is_local_id(id) {
            return Err(invalid(format!("{subject}.{id}"), "invalid id"));
        }
        if !seen.insert(id) {
            return Err(invalid(format!("{subject}.{id}"), "duplicate id"));
        }
    }
    Ok(seen)
}

impl Manifest {
    /// Parses and validates a manifest (`baku_version`: the running Baku). Unknown fields are
    /// refused: a misspelt permission must never be silently ignored.
    pub fn parse(text: &str, baku_version: &str) -> Result<Self, Error> {
        if text.len() > MAX_MANIFEST_BYTES {
            return Err(invalid(MANIFEST_FILE, "larger than 256 KiB"));
        }
        let manifest: Manifest =
            serde_json::from_str(text).map_err(|e| invalid(MANIFEST_FILE, e))?;
        manifest.validate(baku_version)?;
        Ok(manifest)
    }

    /// Checks every rule the types cannot express.
    pub fn validate(&self, baku_version: &str) -> Result<(), Error> {
        if !is_plugin_id(&self.id) {
            return Err(invalid("id", &self.id));
        }
        check_text("name", &self.name)?;
        if let Some(description) = &self.description {
            check_text("description", description)?;
        }
        semver::Version::parse(&self.version).map_err(|e| invalid("version", e))?;
        if self.license.trim().is_empty() {
            return Err(invalid("license", "missing"));
        }
        if let Some(homepage) = &self.homepage {
            if !homepage.starts_with("https://") {
                return Err(invalid("homepage", "https:// address expected"));
            }
        }
        let baku = semver::VersionReq::parse(&self.engines.baku)
            .map_err(|e| invalid("engines.baku", e))?;
        let api =
            semver::VersionReq::parse(&self.engines.api).map_err(|e| invalid("engines.api", e))?;
        let running = semver::Version::parse(baku_version).map_err(|e| invalid("baku", e))?;
        if !baku.matches(&running) {
            return Err(Error::new(ErrorCode::PluginIncompatible)
                .subject(&self.id)
                .detail(format!("Baku {}", self.engines.baku)));
        }
        let implemented = semver::Version::parse(API_VERSION).expect("API_VERSION is semver");
        if !api.matches(&implemented) {
            return Err(Error::new(ErrorCode::PluginIncompatible)
                .subject(&self.id)
                .detail(format!("API {}", self.engines.api)));
        }
        if let Some(main) = &self.main {
            if !is_inner_path(main) || !(main.ends_with(".js") || main.ends_with(".mjs")) {
                return Err(invalid("main", main));
            }
        }
        if self.main.is_none() && self.native.is_none() {
            return Err(invalid("main", "a plugin needs `main` or `native`"));
        }
        self.permissions.validate(&self.contributes)?;
        if let Some(native) = &self.native {
            let inner = native.command.contains('/');
            if inner && !is_inner_path(&native.command) {
                return Err(invalid("native.command", &native.command));
            }
            if !inner
                && !self
                    .permissions
                    .allows_program(&native.command, &BTreeMap::new())
            {
                return Err(invalid(
                    "native.command",
                    "a program of the plugin folder (`bin/server`) or one of `permissions.processes`",
                ));
            }
        }
        self.validate_contributions()?;
        self.validate_activation()
    }

    fn validate_contributions(&self) -> Result<(), Error> {
        let c = &self.contributes;
        check_ids("commands", c.commands.iter().map(|x| x.id.as_str()))?;
        for command in &c.commands {
            check_text(&format!("commands.{}", command.id), &command.title)?;
            if let Some(icon) = &command.icon {
                if !ICON_NAMES.contains(&icon.as_str()) {
                    return Err(invalid(format!("commands.{}.icon", command.id), icon));
                }
            }
        }
        check_ids("settings", c.settings.iter().map(|x| x.key.as_str()))?;
        for setting in &c.settings {
            let subject = format!("settings.{}", setting.key);
            check_setting(&subject, setting)?;
            if setting.kind == SettingType::List {
                if setting.fields.is_empty() {
                    return Err(invalid(subject, "a list setting needs `fields`"));
                }
                check_ids(&subject, setting.fields.iter().map(|x| x.key.as_str()))?;
                for field in &setting.fields {
                    let subject = format!("{subject}.{}", field.key);
                    if field.kind == SettingType::List || field.key == "id" {
                        return Err(invalid(subject, "lists hold no list and no `id` field"));
                    }
                    check_setting(&subject, field)?;
                }
            } else if !setting.fields.is_empty() {
                return Err(invalid(subject, "`fields` is for list settings"));
            }
        }
        for (subject, list) in [
            ("statusItems", &c.status_items),
            ("outputChannels", &c.output_channels),
            ("findings", &c.findings),
        ] {
            check_ids(subject, list.iter().map(|x| x.id.as_str()))?;
            for item in list.iter() {
                check_text(&format!("{subject}.{}", item.id), &item.title)?;
            }
        }
        check_ids("views", c.views.iter().map(|x| x.id.as_str()))?;
        if c.views.iter().any(|v| v.id == "findings") {
            return Err(invalid("views.findings", "reserved id"));
        }
        let collections: HashSet<&str> = c.findings.iter().map(|f| f.id.as_str()).collect();
        check_ids(
            "findingActions",
            c.finding_actions.iter().map(|x| x.id.as_str()),
        )?;
        for action in &c.finding_actions {
            for collection in &action.collections {
                if !collections.contains(collection.as_str()) {
                    return Err(invalid(
                        format!("findingActions.{}", action.id),
                        format!("unknown collection {collection}"),
                    ));
                }
            }
        }
        if !c.findings.is_empty() && !self.permissions.findings {
            return Err(invalid(
                "contributes.findings",
                "needs `permissions.findings`",
            ));
        }
        check_ids(
            "editorPatterns",
            c.editor_patterns.iter().map(|x| x.id.as_str()),
        )?;
        for pattern in &c.editor_patterns {
            if pattern.regex.is_empty() || pattern.regex.len() > 200 {
                return Err(invalid(format!("editorPatterns.{}", pattern.id), "regex"));
            }
        }
        check_ids("templates", c.templates.iter().map(|x| x.id.as_str()))?;
        for template in &c.templates {
            let subject = format!("templates.{}", template.id);
            check_text(&subject, &template.title)?;
            if !is_inner_path(&template.path) {
                return Err(invalid(subject, &template.path));
            }
        }
        check_ids("aiContext", c.ai_context.iter().map(|x| x.id.as_str()))?;
        for provider in &c.ai_context {
            let subject = format!("aiContext.{}", provider.id);
            check_text(&subject, &provider.title)?;
            if let Some(placeholder) = &provider.placeholder {
                check_text(&subject, placeholder)?;
            }
            if let Some(icon) = &provider.icon {
                if !ICON_NAMES.contains(&icon.as_str()) {
                    return Err(invalid(format!("{subject}.icon"), icon));
                }
            }
        }
        if !c.editor_patterns.is_empty() && !self.permissions.decorations {
            return Err(invalid(
                "contributes.editorPatterns",
                "needs `permissions.decorations`",
            ));
        }
        Ok(())
    }

    fn validate_activation(&self) -> Result<(), Error> {
        let c = &self.contributes;
        for event in &self.activation_events {
            let (kind, value) = event
                .split_once(':')
                .filter(|(_, v)| !v.is_empty())
                .ok_or_else(|| invalid("activationEvents", event))?;
            let known = match kind {
                "onLanguage" | "workspaceContains" => true,
                "onCommand" => c.commands.iter().any(|x| x.id == value),
                "onView" => value == "findings" || c.views.iter().any(|x| x.id == value),
                "onEvent" => EVENT_NAMES.contains(&value),
                "onSetting" => c.settings.iter().any(|x| x.key == value),
                _ => false,
            };
            if !known {
                return Err(invalid("activationEvents", event));
            }
        }
        Ok(())
    }

    /// The settings of a type kept in the settings file (not secrets), by key.
    pub fn setting(&self, key: &str) -> Option<&SettingContribution> {
        self.contributes.settings.iter().find(|s| s.key == key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    pub(crate) fn sample() -> serde_json::Value {
        json!({
            "id": "acme.lint",
            "name": "%name%",
            "version": "1.2.0",
            "license": "MIT",
            "engines": { "baku": ">=0.1.0", "api": "^1.0.0" },
            "main": "dist/main.js",
            "activationEvents": ["onCommand:run", "workspaceContains:**/sonar-project.properties"],
            "contributes": {
                "commands": [{ "id": "run", "title": "Run" }],
                "settings": [
                    { "key": "server", "type": "url", "title": "Server" },
                    { "key": "token", "type": "secret", "title": "Token" }
                ],
                "findings": [{ "id": "lint", "title": "Lint" }],
                "findingActions": [{ "id": "accept", "title": "Accept", "collections": ["lint"] }],
                "templates": [{ "id": "repository", "title": "Repository", "path": "templates/repository" }]
            },
            "permissions": {
                "processes": ["acme-lint"],
                "network": ["api.acme.dev", "setting:server"],
                "workspace": "read",
                "secrets": ["token"],
                "findings": true
            }
        })
    }

    fn parse(value: serde_json::Value) -> Result<Manifest, Error> {
        Manifest::parse(&value.to_string(), "0.1.0")
    }

    fn refused(value: serde_json::Value) -> (ErrorCode, String) {
        let error = parse(value).expect_err("refused");
        (error.code, error.subject.unwrap_or_default())
    }

    #[test]
    fn accepts_a_complete_manifest() {
        let manifest = parse(sample()).unwrap();
        assert_eq!(manifest.id, "acme.lint");
        assert_eq!(manifest.permissions.network.len(), 2);
        // Serialised for the UI in camelCase, without the empty lists.
        let json = serde_json::to_value(&manifest).unwrap();
        assert!(json["activationEvents"].is_array());
        assert!(json["contributes"].get("views").is_none());
    }

    #[test]
    fn refuses_bad_fields_with_their_subject() {
        let with = |path: &[&str], value: serde_json::Value| {
            let mut m = sample();
            let mut target = &mut m;
            for key in &path[..path.len() - 1] {
                target = target.get_mut(*key).unwrap();
            }
            target[path[path.len() - 1]] = value;
            m
        };
        assert_eq!(refused(with(&["id"], json!("Acme"))).1, "id");
        assert_eq!(refused(with(&["id"], json!("acme"))).1, "id");
        assert_eq!(refused(with(&["version"], json!("1.2"))).1, "version");
        assert_eq!(refused(with(&["main"], json!("../x.js"))).1, "main");
        assert_eq!(
            refused(with(
                &["contributes", "templates"],
                json!([{ "id": "t", "title": "T", "path": "../t" }])
            ))
            .1,
            "templates.t"
        );
        assert_eq!(
            refused(with(&["activationEvents"], json!(["onCommand:nope"]))).1,
            "activationEvents"
        );
        assert_eq!(
            refused(with(&["activationEvents"], json!(["onStartup"]))).1,
            "activationEvents"
        );
        // A misspelt permission is an error, never ignored.
        let (code, subject) = refused(with(&["permissions", "proceses"], json!(["x"])));
        assert_eq!(
            (code, subject.as_str()),
            (ErrorCode::PluginInvalid, MANIFEST_FILE)
        );
        // Findings without the permission.
        assert_eq!(
            refused(with(&["permissions", "findings"], json!(false))).1,
            "contributes.findings"
        );
        // A host taken from a setting that does not exist.
        assert_eq!(
            refused(with(&["permissions", "network"], json!(["setting:nope"]))).1,
            "permissions.network"
        );
        // Programs by name only.
        assert_eq!(
            refused(with(&["permissions", "processes"], json!(["/usr/bin/sh"]))).1,
            "permissions.processes"
        );
    }

    #[test]
    fn ai_context_providers_are_checked() {
        let mut m = sample();
        m["contributes"]["aiContext"] = json!([
            { "id": "pages", "title": "%aiContext.pages%", "icon": "file", "placeholder": "Title", "comment": true }
        ]);
        let manifest = parse(m.clone()).unwrap();
        assert_eq!(manifest.contributes.ai_context[0].id, "pages");
        assert!(manifest.contributes.ai_context[0].comment);
        let json = serde_json::to_value(&manifest).unwrap();
        assert_eq!(json["contributes"]["aiContext"][0]["comment"], true);
        m["contributes"]["aiContext"][0]["icon"] = json!("rocket");
        assert_eq!(refused(m.clone()).1, "aiContext.pages.icon");
        m["contributes"]["aiContext"] =
            json!([{ "id": "p", "title": "P" }, { "id": "p", "title": "Q" }]);
        assert_eq!(refused(m.clone()).0, ErrorCode::PluginInvalid);
        m["contributes"]["aiContext"] = json!([{ "id": "p", "title": "P", "fetch": true }]);
        assert_eq!(refused(m).0, ErrorCode::PluginInvalid);
    }

    #[test]
    fn list_settings_have_fields_without_lists() {
        let sites = |fields: serde_json::Value| {
            let mut m = sample();
            m["contributes"]["settings"] = json!([
                { "key": "sites", "type": "list", "title": "Sites", "fields": fields.clone() },
            ]);
            let url = fields.to_string().contains("baseUrl");
            m["permissions"]["network"] = json!(if url {
                vec!["setting:sites.baseUrl"]
            } else {
                vec![]
            });
            m["permissions"]["secrets"] = json!(["sites.*.token"]);
            m
        };
        let good = json!([
            { "key": "baseUrl", "type": "url", "title": "Address" },
            { "key": "token", "type": "secret", "title": "Token" },
            { "key": "local", "type": "boolean", "title": "Local", "default": false },
        ]);
        let manifest = parse(sites(good)).unwrap();
        assert_eq!(manifest.contributes.settings[0].fields.len(), 3);
        // Without fields, the list grants no host either.
        assert_eq!(refused(sites(json!([]))).0, ErrorCode::PluginInvalid);
        assert_eq!(
            refused(sites(json!([
                { "key": "baseUrl", "type": "url", "title": "A" },
                { "key": "inner", "type": "list", "title": "B" },
            ])))
            .1,
            "settings.sites.inner"
        );
        assert_eq!(
            refused(sites(
                json!([{ "key": "id", "type": "string", "title": "Id" }])
            ))
            .1,
            "settings.sites.id"
        );
        assert!(is_item_id("acme-0") && !is_item_id("Acme") && !is_item_id("a.b"));
    }

    #[test]
    fn checks_the_versions_of_baku_and_of_the_api() {
        let mut m = sample();
        m["engines"]["baku"] = json!(">=9.0.0");
        assert_eq!(refused(m).0, ErrorCode::PluginIncompatible);
        let mut m = sample();
        m["engines"]["api"] = json!("^2.0.0");
        let error = parse(m).unwrap_err();
        assert_eq!(error.code, ErrorCode::PluginIncompatible);
        assert_eq!(error.detail.as_deref(), Some("API ^2.0.0"));
    }

    #[test]
    fn a_native_side_is_a_program_of_the_folder_or_an_allowed_runtime() {
        let mut m = sample();
        m["native"] = json!({ "command": "bin/server", "args": ["--stdio"] });
        assert!(parse(m).is_ok());
        let mut m = sample();
        m["native"] = json!({ "command": "node" });
        assert_eq!(refused(m).1, "native.command");
        let mut m = sample();
        m["native"] = json!({ "command": "acme-lint" });
        assert!(parse(m).is_ok());
    }
}
