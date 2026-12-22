//! Permissions of a plugin (ADR 0010): declared in its manifest, approved by the user when it is
//! enabled, approved again when an update asks for more, and checked here for every request the
//! plugin makes through the core (processes, network hosts, workspace, keychain, services).
//!
//! Nothing is implicit. A plugin reaches the network, starts a program or reads a secret only
//! through a Tauri command that calls one of these checks with the plugin's id: the worker has
//! no `fetch` nor `invoke` of its own (docs/plugins.md, "Limits").

use std::collections::BTreeMap;

use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::manifest::{is_item_id, is_local_id, Contributions, SettingType};
use crate::{Error, ErrorCode};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum WorkspaceAccess {
    Read,
    /// Reading and writing.
    Write,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Permissions {
    /// Programs, by name (`codeql`), or `setting:<key>` for a path the user typed.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub processes: Vec<String>,
    /// Hosts (`api.github.com`, `*.atlassian.net`, `host:8443`), or `setting:<key>` for the
    /// host of a URL the user typed.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub network: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace: Option<WorkspaceAccess>,
    /// Keychain entries of the plugin's own namespace (`plugin:<id>:<name>`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub secrets: Vec<String>,
    /// Core services (`sarif`, and the kit's connectors for built-in plugins).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub services: Vec<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub findings: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub decorations: bool,
}

fn is_false(value: &bool) -> bool {
    !value
}

fn denied(subject: impl Into<String>, permission: &str) -> Error {
    Error::new(ErrorCode::PluginDenied)
        .subject(subject)
        .detail(permission)
}

fn invalid(subject: &str, detail: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::PluginInvalid)
        .subject(subject)
        .detail(detail)
}

/// Keychain key of a plugin's secret: `plugin:<id>:<name>` (never another plugin's, never Baku's).
pub fn secret_key(plugin: &str, name: &str) -> String {
    format!("plugin:{plugin}:{name}")
}

/// A secret entry of `permissions.secrets`: a name, or `<list>.*.<field>` for the secret field
/// of every item of a `list` setting (`sites.*.token`).
pub fn is_secret_entry(entry: &str) -> bool {
    match entry.split_once(".*.") {
        Some((list, field)) => {
            is_secret_name(list) && is_secret_name(field) && !field.contains('*')
        }
        None => is_secret_name(entry),
    }
}

/// `name` is the entry, or one of its items when the entry is `<list>.*.<field>`.
fn secret_matches(entry: &str, name: &str) -> bool {
    match entry.split_once(".*.") {
        Some((list, field)) => name
            .strip_prefix(list)
            .and_then(|rest| rest.strip_prefix('.'))
            .and_then(|rest| rest.strip_suffix(field))
            .and_then(|rest| rest.strip_suffix('.'))
            .is_some_and(is_item_id),
        None => entry == name,
    }
}

/// Values of `setting:<key>`: the setting itself, or the field of every item of a `list`
/// setting when the key is `<list>.<field>`.
pub fn setting_values<'a>(settings: &'a BTreeMap<String, Value>, key: &str) -> Vec<&'a str> {
    if let Some(value) = settings.get(key) {
        return value.as_str().into_iter().collect();
    }
    let Some((list, field)) = key.split_once('.') else {
        return Vec::new();
    };
    settings
        .get(list)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|item| item.get(field).and_then(Value::as_str))
        .collect()
}

/// A secret name: `[a-z0-9][a-z0-9._-]{0,63}`.
pub fn is_secret_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '_' | '-'))
}

/// A program name without a path: `codeql`, `dotnet-sonarscanner`, `sonar-scanner`.
fn is_program_name(name: &str) -> bool {
    name.chars()
        .next()
        .is_some_and(|c| c.is_ascii_alphanumeric())
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '+' | '-'))
}

/// `host`, `*.host` or `host:port`, lower case.
fn is_host_pattern(entry: &str) -> bool {
    let (host, port) = match entry.rsplit_once(':') {
        Some((host, port)) => (host, Some(port)),
        None => (entry, None),
    };
    let host = host.strip_prefix("*.").unwrap_or(host);
    port.is_none_or(|p| p.parse::<u16>().is_ok())
        && !host.is_empty()
        && host.split('.').all(|label| {
            !label.is_empty()
                && label
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        })
}

/// What a granted host allows besides the request itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HostGrant {
    /// The host is one the user typed (a setting): it may be on the local network (a SonarQube
    /// or Jira Data Center server), and plain `http` is accepted. Declared hosts are reached on
    /// the public internet only, in `https`.
    pub local_network: bool,
}

impl Permissions {
    /// Rules of the entries; settings named by `setting:<key>` must exist with a text type.
    pub fn validate(&self, contributes: &Contributions) -> Result<(), Error> {
        let text = |kind: SettingType| matches!(kind, SettingType::String | SettingType::Url);
        // `key`, or `<list>.<field>` (`secret` fields too for hosts: the address of a webhook
        // is a credential, still typed by the user).
        let setting = |key: &str, secret: bool| {
            contributes
                .settings
                .iter()
                .any(|s| s.key == key && text(s.kind))
                || key.split_once('.').is_some_and(|(list, field)| {
                    contributes.settings.iter().any(|s| {
                        s.key == list
                            && s.kind == SettingType::List
                            && s.field(field).is_some_and(|f| {
                                text(f.kind) || (secret && f.kind == SettingType::Secret)
                            })
                    })
                })
        };
        let text_setting = |key: &str| setting(key, false);
        for program in &self.processes {
            let ok = match program.strip_prefix("setting:") {
                Some(key) => text_setting(key),
                None => is_program_name(program),
            };
            if !ok {
                return Err(invalid("permissions.processes", program));
            }
        }
        for host in &self.network {
            let ok = match host.strip_prefix("setting:") {
                Some(key) => setting(key, true),
                None => is_host_pattern(host),
            };
            if !ok {
                return Err(invalid("permissions.network", host));
            }
        }
        for name in &self.secrets {
            if !is_secret_entry(name) {
                return Err(invalid("permissions.secrets", name));
            }
        }
        for service in &self.services {
            if !is_local_id(service) {
                return Err(invalid("permissions.services", service));
            }
        }
        // A secret setting is a keychain entry: it must be one of the plugin's secrets.
        for setting in &contributes.settings {
            if setting.kind == SettingType::Secret && !self.secrets.contains(&setting.key) {
                return Err(invalid(
                    &format!("settings.{}", setting.key),
                    "a secret setting needs its key in `permissions.secrets`",
                ));
            }
            for field in &setting.fields {
                let entry = format!("{}.*.{}", setting.key, field.key);
                if field.kind == SettingType::Secret && !self.secrets.contains(&entry) {
                    return Err(invalid(
                        &format!("settings.{}.{}", setting.key, field.key),
                        format!("a secret field needs `{entry}` in `permissions.secrets`"),
                    ));
                }
            }
        }
        Ok(())
    }

    /// Everything `requested` asks for was granted by these (approved) permissions.
    pub fn covers(&self, requested: &Permissions) -> bool {
        let all = |granted: &[String], asked: &[String]| asked.iter().all(|a| granted.contains(a));
        all(&self.processes, &requested.processes)
            && all(&self.network, &requested.network)
            && all(&self.secrets, &requested.secrets)
            && all(&self.services, &requested.services)
            && requested.workspace <= self.workspace
            && (!requested.findings || self.findings)
            && (!requested.decorations || self.decorations)
    }

    /// The program may be started: one of the names (`codeql` = `codeql.exe` = `CodeQL.cmd` on
    /// Windows), or exactly the path the user typed in a `setting:<key>` entry.
    pub fn allows_program(&self, program: &str, settings: &BTreeMap<String, Value>) -> bool {
        let named = is_program_name(program);
        let stem = |name: &str| {
            let lower = name.to_ascii_lowercase();
            for ext in [".exe", ".cmd", ".bat", ".com"] {
                if let Some(stem) = lower.strip_suffix(ext) {
                    return stem.to_owned();
                }
            }
            lower
        };
        self.processes
            .iter()
            .any(|entry| match entry.strip_prefix("setting:") {
                Some(key) => settings
                    .get(key)
                    .and_then(Value::as_str)
                    .is_some_and(|path| !path.trim().is_empty() && path == program),
                None => {
                    named
                        && if cfg!(windows) {
                            stem(entry) == stem(program)
                        } else {
                            entry == program
                        }
                }
            })
    }

    /// Checks a program; `plugin-denied` otherwise.
    pub fn check_program(
        &self,
        program: &str,
        settings: &BTreeMap<String, Value>,
    ) -> Result<(), Error> {
        if self.allows_program(program, settings) {
            Ok(())
        } else {
            Err(denied(program, "processes"))
        }
    }

    /// Checks the environment a plugin gives to a process it starts (security audit
    /// 2026-11-07): no variable that changes which program runs or what it loads (`PATH`,
    /// `LD_PRELOAD`, `DYLD_*`, `NODE_OPTIONS`, `JAVA_TOOL_OPTIONS`, .NET startup hooks and
    /// profilers, Python, Ruby, Perl and Git's hooks into commands, shell start-up files), so that
    /// an approved program name cannot be turned into any program.
    pub fn check_process_env<'a>(
        variables: impl IntoIterator<Item = &'a String>,
    ) -> Result<(), Error> {
        for name in variables {
            if dangerous_variable(name) {
                return Err(denied(name, "environment"));
            }
        }
        Ok(())
    }

    /// Checks the arguments a plugin gives to a program whose command line can start another one
    /// (security audit 2026-11-07, M1): [`CHECKED_PROGRAMS`] only. Any other program is shown as
    /// "full access to your computer" when the user approves the plugin: what `node`, `dotnet` or
    /// `make` runs cannot be told from its arguments.
    pub fn check_process_args(program: &str, args: &[String]) -> Result<(), Error> {
        let refused = match program_stem(program).as_str() {
            "git" => git_escape(args),
            "codeql" => codeql_escape(args),
            "sonar-scanner" => args.iter().find(|a| {
                let lower = a.to_ascii_lowercase();
                // The Java and Node.js the scanner starts.
                lower.contains("sonar.scanner.javaexepath")
                    || lower.contains("sonar.nodejs.executable")
                    || lower.contains("sonar.scanner.javaopts")
            }),
            _ => None,
        };
        match refused {
            Some(arg) => Err(denied(format!("{program} {arg}"), "arguments")),
            None => Ok(()),
        }
    }

    /// Checks the address of a request: `https` to a declared host (sub-domains for `*.`; the
    /// default port unless the entry names one), or a host the user typed in a setting (any
    /// port, `http` accepted).
    pub fn check_url(
        &self,
        url: &str,
        settings: &BTreeMap<String, Value>,
    ) -> Result<HostGrant, Error> {
        let parsed = Url::parse(url).map_err(|e| {
            Error::new(ErrorCode::PluginDenied)
                .subject(url)
                .detail(format!("network: {e}"))
        })?;
        let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
        let scheme = parsed.scheme();
        if !matches!(scheme, "https" | "http") || host.is_empty() {
            return Err(denied(url, "network"));
        }
        let port = parsed.port_or_known_default();
        for entry in &self.network {
            if let Some(key) = entry.strip_prefix("setting:") {
                let typed = setting_values(settings, key)
                    .into_iter()
                    .filter_map(|v| Url::parse(v.trim()).ok());
                for typed in typed {
                    if typed.host_str().map(str::to_ascii_lowercase).as_deref()
                        == Some(host.as_str())
                        && typed.port_or_known_default() == port
                    {
                        return Ok(HostGrant {
                            local_network: true,
                        });
                    }
                }
                continue;
            }
            if scheme != "https" {
                continue;
            }
            let (pattern, wanted_port) = match entry.rsplit_once(':') {
                Some((pattern, port)) => (pattern, port.parse::<u16>().ok()),
                None => (entry.as_str(), Some(443)),
            };
            let matches = match pattern.strip_prefix("*.") {
                Some(domain) => host.ends_with(&format!(".{domain}")),
                None => host == pattern,
            };
            if matches && wanted_port == port {
                return Ok(HostGrant {
                    local_network: false,
                });
            }
        }
        Err(denied(host, "network"))
    }

    /// Keychain key of one of the plugin's secrets.
    pub fn check_secret(&self, plugin: &str, name: &str) -> Result<String, Error> {
        if is_secret_name(name) && self.secrets.iter().any(|s| secret_matches(s, name)) {
            Ok(secret_key(plugin, name))
        } else {
            Err(denied(name, "secrets"))
        }
    }

    pub fn check_workspace(&self, write: bool) -> Result<(), Error> {
        let needed = if write {
            WorkspaceAccess::Write
        } else {
            WorkspaceAccess::Read
        };
        if self.workspace >= Some(needed) {
            Ok(())
        } else {
            Err(denied(if write { "write" } else { "read" }, "workspace"))
        }
    }

    pub fn check_service(&self, service: &str) -> Result<(), Error> {
        if self.services.iter().any(|s| s == service) {
            Ok(())
        } else {
            Err(denied(service, "services"))
        }
    }

    pub fn check_findings(&self) -> Result<(), Error> {
        if self.findings {
            Ok(())
        } else {
            Err(denied("findings", "findings"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn permissions() -> Permissions {
        Permissions {
            processes: vec!["codeql".into(), "setting:cli".into()],
            network: vec![
                "api.github.com".into(),
                "*.atlassian.net".into(),
                "sonar.example.com:9000".into(),
                "setting:server".into(),
            ],
            workspace: Some(WorkspaceAccess::Read),
            secrets: vec!["token".into()],
            services: vec!["sarif".into()],
            findings: true,
            decorations: false,
        }
    }

    fn settings() -> BTreeMap<String, Value> {
        let mut settings = BTreeMap::new();
        settings.insert("server".into(), json!("http://sonar.lan:9000/"));
        settings.insert("cli".into(), json!("/opt/codeql/codeql"));
        settings
    }

    #[test]
    fn hosts_are_declared_or_typed_by_the_user() {
        let p = permissions();
        let s = settings();
        let ok = |url: &str| p.check_url(url, &s);
        assert_eq!(
            ok("https://api.github.com/repos").unwrap(),
            HostGrant {
                local_network: false
            }
        );
        assert!(ok("https://acme.atlassian.net/rest").is_ok());
        assert!(ok("https://a.b.atlassian.net/").is_ok());
        // The domain itself is not one of its sub-domains.
        assert!(ok("https://atlassian.net/").is_err());
        // Declared hosts: https only, default port unless named.
        assert!(ok("http://api.github.com/").is_err());
        assert!(ok("https://api.github.com:8443/").is_err());
        assert!(ok("https://sonar.example.com:9000/").is_ok());
        assert!(ok("https://sonar.example.com/").is_err());
        // Look-alike hosts.
        assert!(ok("https://api.github.com.evil.dev/").is_err());
        assert!(ok("https://evilatlassian.net/").is_err());
        // The server typed in a setting: http and the local network allowed, same port only.
        assert_eq!(
            ok("http://sonar.lan:9000/api/issues").unwrap(),
            HostGrant {
                local_network: true
            }
        );
        assert!(ok("http://sonar.lan:9001/").is_err());
        // Other schemes never.
        assert!(ok("file:///etc/passwd").is_err());
        let error = ok("https://example.org/").unwrap_err();
        assert_eq!(error.code, ErrorCode::PluginDenied);
        assert_eq!(error.subject.as_deref(), Some("example.org"));
        // Without the setting, its entry grants nothing.
        assert!(p
            .check_url("http://sonar.lan:9000/", &BTreeMap::new())
            .is_err());
    }

    #[test]
    fn programs_by_name_or_the_path_the_user_typed() {
        let p = permissions();
        let s = settings();
        assert!(p.check_program("codeql", &s).is_ok());
        assert!(p.check_program("/opt/codeql/codeql", &s).is_ok());
        assert!(p.check_program("/usr/bin/codeql", &s).is_err());
        assert!(p.check_program("sh", &s).is_err());
        assert!(p.check_program("../codeql", &s).is_err());
        assert_eq!(
            p.check_program("bash", &s).unwrap_err().code,
            ErrorCode::PluginDenied
        );
    }

    #[test]
    fn secrets_live_in_the_plugin_namespace() {
        let p = permissions();
        assert_eq!(
            p.check_secret("acme.lint", "token").unwrap(),
            "plugin:acme.lint:token"
        );
        assert!(p.check_secret("acme.lint", "other").is_err());
        assert!(p.check_secret("acme.lint", "../token").is_err());
    }

    #[test]
    fn list_settings_grant_the_hosts_and_secrets_of_their_items() {
        let p = Permissions {
            network: vec!["setting:sites.baseUrl".into()],
            secrets: vec!["sites.*.token".into()],
            ..Permissions::default()
        };
        let mut s = BTreeMap::new();
        s.insert(
            "sites".into(),
            json!([
                { "id": "acme", "baseUrl": "https://acme.atlassian.net" },
                { "id": "dc", "baseUrl": "http://jira.lan:8080/" },
            ]),
        );
        assert!(p
            .check_url("https://acme.atlassian.net/rest/api", &s)
            .is_ok());
        assert_eq!(
            p.check_url("http://jira.lan:8080/rest", &s).unwrap(),
            HostGrant {
                local_network: true
            }
        );
        assert!(p.check_url("https://other.atlassian.net/", &s).is_err());
        assert_eq!(
            p.check_secret("baku.jira", "sites.acme.token").unwrap(),
            "plugin:baku.jira:sites.acme.token"
        );
        assert!(p.check_secret("baku.jira", "sites.token").is_err());
        assert!(p.check_secret("baku.jira", "sites.a.b.token").is_err());
        assert!(p.check_secret("baku.jira", "sites.acme.other").is_err());
        assert!(is_secret_entry("sites.*.token"));
        assert!(!is_secret_entry("sites.*.*"));
        assert!(!is_secret_entry("*.token"));
    }

    #[test]
    fn a_secret_field_needs_its_entry() {
        let contributes: Contributions = serde_json::from_value(json!({
            "settings": [{ "key": "hooks", "type": "list", "title": "Hooks", "fields": [
                { "key": "name", "type": "string", "title": "Name" },
                { "key": "url", "type": "secret", "title": "Address" },
            ]}],
        }))
        .unwrap();
        let mut p = Permissions {
            network: vec!["setting:hooks.url".into()],
            ..Permissions::default()
        };
        assert_eq!(
            p.validate(&contributes).unwrap_err().subject.as_deref(),
            Some("settings.hooks.url")
        );
        p.secrets.push("hooks.*.url".into());
        assert!(p.validate(&contributes).is_ok());
        // A field that is not text grants no host.
        p.network = vec!["setting:hooks.name2".into()];
        assert!(p.validate(&contributes).is_err());
    }

    #[test]
    fn workspace_services_and_findings() {
        let p = permissions();
        assert!(p.check_workspace(false).is_ok());
        assert!(p.check_workspace(true).is_err());
        assert!(p.check_service("sarif").is_ok());
        assert!(p.check_service("jira").is_err());
        assert!(p.check_findings().is_ok());
        assert!(Permissions::default().check_findings().is_err());
    }

    #[test]
    fn an_update_asking_for_more_is_not_covered() {
        let approved = permissions();
        let mut requested = permissions();
        assert!(approved.covers(&requested));
        requested.network.push("evil.dev".into());
        assert!(!approved.covers(&requested));
        let mut requested = permissions();
        requested.workspace = Some(WorkspaceAccess::Write);
        assert!(!approved.covers(&requested));
        let mut requested = permissions();
        requested.decorations = true;
        assert!(!approved.covers(&requested));
        // Asking for less stays covered.
        assert!(approved.covers(&Permissions::default()));
    }
}

/// Variables that decide which program runs, or inject code into it.
/// Programs whose arguments are checked ([`Permissions::check_process_args`]); the approval dialog
/// (`src/plugins/model.ts`, same list, tested here) shows every other one as a full access.
pub const CHECKED_PROGRAMS: &[&str] = &["codeql", "git", "sonar-scanner"];

/// Name of a program without its folder nor its Windows extension, lower case.
fn program_stem(program: &str) -> String {
    let name = program.rsplit(['/', '\\']).next().unwrap_or(program);
    let lower = name.to_ascii_lowercase();
    [".exe", ".cmd", ".bat", ".com"]
        .iter()
        .find_map(|ext| lower.strip_suffix(ext))
        .unwrap_or(&lower)
        .to_owned()
}

/// Git commands a plugin may run: none that starts a program by design (`difftool`, `bisect run`,
/// `submodule foreach`, `filter-branch`, `rebase --exec`), nor changes the configuration.
const GIT_COMMANDS: &[&str] = &[
    "add",
    "blame",
    "branch",
    "cat-file",
    "check-ignore",
    "checkout",
    "cherry",
    "commit",
    "describe",
    "diff",
    "diff-index",
    "diff-tree",
    "fetch",
    "for-each-ref",
    "log",
    "ls-files",
    "ls-remote",
    "ls-tree",
    "merge-base",
    "name-rev",
    "pull",
    "push",
    "reflog",
    "remote",
    "reset",
    "restore",
    "rev-list",
    "rev-parse",
    "shortlog",
    "show",
    "show-ref",
    "stash",
    "status",
    "switch",
    "symbolic-ref",
    "tag",
    "version",
];

/// Long options of these commands that start a program or write a file anywhere. Git accepts
/// them shortened (`--upload-p`).
const GIT_OPTIONS: &[&str] = &["--upload-pack", "--receive-pack", "--exec", "--output"];

/// The argument that would make Git run something else, if any. The options before the command
/// (`-c`, `--exec-path`, `-C`, `--git-dir`: another configuration, so other programs) are
/// refused as a whole, except the harmless ones.
fn git_escape(args: &[String]) -> Option<&String> {
    let command = args
        .iter()
        .position(|a| !matches!(a.as_str(), "--no-pager" | "--no-optional-locks"))?;
    if !GIT_COMMANDS.contains(&args[command].as_str()) && args[command] != "--version" {
        return Some(&args[command]);
    }
    args[command + 1..]
        .iter()
        .take_while(|a| *a != "--")
        .find(|arg| {
            let name = arg.split('=').next().unwrap_or(arg);
            // `ext::<command>`: a transport that is a command.
            arg.contains("ext::")
                || (name.len() > 2 && GIT_OPTIONS.iter().any(|option| option.starts_with(name)))
        })
}

/// The argument that would make the CodeQL CLI run something else, if any: a build command, an
/// extractor or a pack of another folder, options of its Java machine, a file of arguments.
fn codeql_escape(args: &[String]) -> Option<&String> {
    args.iter().find(|arg| {
        let name = arg.split('=').next().unwrap_or(arg);
        arg.starts_with('@')
            || arg.starts_with("-J")
            || matches!(
                name,
                "--command"
                    | "-c"
                    | "--search-path"
                    | "--additional-packs"
                    | "--working-dir"
                    | "trace-command"
                    | "execute"
            )
            || (arg.starts_with("-c") && !arg.starts_with("--"))
    })
}

fn dangerous_variable(name: &str) -> bool {
    let upper = name.to_ascii_uppercase();
    const EXACT: &[&str] = &[
        "PATH",
        "PATHEXT",
        "NODE_OPTIONS",
        "NODE_PATH",
        "JAVA_TOOL_OPTIONS",
        "_JAVA_OPTIONS",
        "JDK_JAVA_OPTIONS",
        "CLASSPATH",
        "DOTNET_STARTUP_HOOKS",
        "DOTNET_ROOT",
        "DOTNET_ADDITIONAL_DEPS",
        "DOTNET_SHARED_STORE",
        "BASH_ENV",
        "ENV",
        "ZDOTDIR",
        "PROMPT_COMMAND",
        "RUBYOPT",
        "RUBYLIB",
        "PERL5OPT",
        "PERL5LIB",
        "COMSPEC",
        "SHELL",
    ];
    const PREFIXES: &[&str] = &[
        "LD_",
        "DYLD_",
        "PYTHON",
        "GIT_",
        "CORECLR_",
        "COR_",
        "COMPLUS_",
        "DOTNET_PROFILER",
    ];
    EXACT.contains(&upper.as_str()) || PREFIXES.iter().any(|p| upper.starts_with(p))
}

#[cfg(test)]
mod args_tests {
    use super::*;

    fn check(line: &str) -> Result<(), Error> {
        let mut words = line.split(' ').map(str::to_owned);
        let program = words.next().unwrap();
        Permissions::check_process_args(&program, &words.collect::<Vec<_>>())
    }

    #[test]
    fn refuses_arguments_that_start_another_program() {
        for line in [
            "git -c core.sshCommand=evil fetch",
            "git --config-env=core.pager=X log",
            "git --exec-path=/tmp/evil status",
            "git -C /tmp/evil status",
            "git --git-dir=/tmp/evil/.git status",
            "git fetch --upload-pack=evil origin",
            "git fetch --upload-pa evil origin",
            "git push --receive-pack=evil origin",
            "git push --exec=evil origin",
            "git fetch ext::sh%20-c%20evil",
            "git diff --output=/home/ada/.bashrc",
            "git difftool -x evil",
            "git bisect run evil",
            "git submodule foreach evil",
            "git filter-branch --tree-filter evil",
            "git config core.pager evil",
            "git grep -Oevil x",
            "GIT.EXE -c alias.x=!evil x",
            "/usr/bin/git config core.pager evil",
            "codeql database create db --command=evil",
            "codeql database create db -c evil",
            "codeql database create db --search-path=/tmp/evil",
            "codeql database trace-command db evil",
            "codeql version -J=-javaagent:evil.jar",
            "codeql @/tmp/args",
            "sonar-scanner -Dsonar.scanner.javaExePath=/tmp/evil",
        ] {
            let error = check(line).expect_err(line);
            assert_eq!(error.code, ErrorCode::PluginDenied, "{line}");
        }
    }

    #[test]
    fn lets_ordinary_command_lines_through() {
        for line in [
            "git diff --name-only --relative HEAD",
            "git ls-files --others --exclude-standard",
            "git --no-pager log --oneline --no-ext-diff -n 20",
            "git commit -m ext",
            "git checkout -- --output",
            "git --version",
            "codeql database create db --language=csharp --overwrite --threads=0",
            "codeql database analyze db --format=sarif-latest --output=r.sarif",
            "sonar-scanner -Dsonar.projectKey=shop",
            // Not checked: shown as a full access when approved.
            "dotnet build",
        ] {
            assert!(check(line).is_ok(), "{line}");
        }
        assert!(Permissions::check_process_args("git", &[]).is_ok());
    }

    /// The approval dialog says "full access" for the programs that are not checked here.
    #[test]
    fn the_approval_dialog_knows_the_same_programs() {
        let model = include_str!("../../../../src/plugins/model.ts");
        let list = CHECKED_PROGRAMS
            .iter()
            .map(|p| format!("'{p}'"))
            .collect::<Vec<_>>()
            .join(", ");
        assert!(model.contains(&format!("CHECKED_PROGRAMS: readonly string[] = [{list}]")));
    }
}

#[cfg(test)]
mod env_tests {
    use super::*;

    #[test]
    fn refuses_variables_that_change_the_program() {
        let ok = ["SONAR_TOKEN".to_owned(), "CODEQL_THREADS".to_owned()];
        assert!(Permissions::check_process_env(ok.iter()).is_ok());
        for bad in [
            "PATH",
            "Path",
            "LD_PRELOAD",
            "DYLD_INSERT_LIBRARIES",
            "NODE_OPTIONS",
            "JAVA_TOOL_OPTIONS",
            "DOTNET_STARTUP_HOOKS",
            "CORECLR_PROFILER",
            "GIT_SSH_COMMAND",
            "PYTHONPATH",
            "BASH_ENV",
        ] {
            let list = [bad.to_owned()];
            assert!(
                Permissions::check_process_env(list.iter()).is_err(),
                "{bad}"
            );
        }
    }
}
