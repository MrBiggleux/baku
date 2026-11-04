//! The EF command-line tools Baku drives (ADR 0018): the user's `dotnet-ef` (local tool manifest,
//! else global tool) for EF Core, `ef6` of the EntityFramework package for EF6 (`ef6.dll` with
//! the application's runtime on .NET 6+, `ef6.exe` on the .NET Framework, Windows only). Baku
//! never bundles them; it offers `dotnet tool install dotnet-ef` at the project's EF version.
//! Commands run with `--prefix-output` (and `--json` where available), read by `parse_prefixed`.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::process::ProcessSpec;
use crate::{Error, ErrorCode};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EfToolKind {
    /// In a `dotnet-tools.json` manifest: `dotnet dotnet-ef`.
    Local,
    /// Installed with `dotnet tool install --global`: `~/.dotnet/tools/dotnet-ef`.
    Global,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfTool {
    pub kind: EfToolKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// The manifest (local) or the executable (global), absolute.
    pub path: String,
}

/// `dotnet-ef` for a folder: the nearest tool manifest that lists it (as `dotnet` looks for it,
/// up to the file system root), else the global tool.
pub fn find_tool(dir: &Path) -> Option<EfTool> {
    let mut at = Some(dir);
    while let Some(folder) = at {
        for manifest in [
            folder.join(".config").join("dotnet-tools.json"),
            folder.join("dotnet-tools.json"),
        ] {
            if let Some(version) = std::fs::read_to_string(&manifest)
                .ok()
                .and_then(|text| manifest_version(&text))
            {
                return Some(EfTool {
                    kind: EfToolKind::Local,
                    version: Some(version),
                    path: manifest.display().to_string(),
                });
            }
        }
        at = folder.parent();
    }
    global_tool(home().as_deref())
}

/// Version of `dotnet-ef` in a tool manifest, `None` when it does not list it.
fn manifest_version(text: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(text).ok()?;
    let tools = value.get("tools")?.as_object()?;
    let (_, tool) = tools
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("dotnet-ef"))?;
    Some(tool.get("version")?.as_str()?.to_owned())
}

fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

/// The global `dotnet-ef` and its version (folder of `.store/dotnet-ef/<version>`).
fn global_tool(home: Option<&Path>) -> Option<EfTool> {
    let tools = home?.join(".dotnet").join("tools");
    let program = tools.join(if cfg!(windows) {
        "dotnet-ef.exe"
    } else {
        "dotnet-ef"
    });
    if !program.is_file() {
        return None;
    }
    let version = std::fs::read_dir(tools.join(".store").join("dotnet-ef"))
        .ok()
        .and_then(|entries| {
            entries
                .filter_map(Result::ok)
                .filter_map(|e| e.file_name().into_string().ok())
                .filter(|v| v.chars().next().is_some_and(|c| c.is_ascii_digit()))
                .max_by_key(|v| crate::dotnet::version_key(v))
        });
    Some(EfTool {
        kind: EfToolKind::Global,
        version,
        path: program.display().to_string(),
    })
}

/// An EF command (`dotnet ef …`, `ef6 …`), as the UI asks for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum EfOperation {
    MigrationsList,
    MigrationsAdd {
        name: String,
        #[serde(default)]
        output_dir: Option<String>,
    },
    /// Removes the last migration (`force`: reverts it first when applied).
    MigrationsRemove {
        #[serde(default)]
        force: bool,
    },
    MigrationsScript {
        #[serde(default)]
        from: Option<String>,
        #[serde(default)]
        to: Option<String>,
        #[serde(default)]
        idempotent: bool,
        /// Absolute path of the `.sql` file written.
        output: String,
    },
    /// `database update [migration]`; `0` reverts every migration.
    DatabaseUpdate {
        #[serde(default)]
        migration: Option<String>,
    },
    /// Provider, database and server of the context (no password: `dotnet ef dbcontext info`).
    DbContextInfo,
    /// Database first: always a named connection string (decision 20).
    DbContextScaffold {
        /// `ConnectionStrings:Shop` → `Name=ConnectionStrings:Shop`.
        connection_name: String,
        provider: String,
        #[serde(default)]
        output_dir: Option<String>,
        #[serde(default)]
        context_dir: Option<String>,
        #[serde(default)]
        context_name: Option<String>,
        #[serde(default)]
        tables: Vec<String>,
        #[serde(default)]
        schemas: Vec<String>,
        #[serde(default)]
        data_annotations: bool,
        #[serde(default)]
        no_on_configuring: bool,
        #[serde(default)]
        use_database_names: bool,
        #[serde(default)]
        force: bool,
    },
    /// `dotnet tool install dotnet-ef --version <v>` (local manifest, created if needed, or
    /// global).
    ToolInstall {
        version: String,
        #[serde(default)]
        global: bool,
    },
}

impl EfOperation {
    /// Answers in JSON with `--json` (EF Core).
    pub fn has_json(&self) -> bool {
        !matches!(
            self,
            Self::MigrationsScript { .. } | Self::DatabaseUpdate { .. } | Self::ToolInstall { .. }
        )
    }
}

/// What a command runs on.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfTarget {
    /// Workspace root (folder of the tool manifest search, of `tool install`).
    pub root: String,
    /// Project of the DbContext and its migrations (absolute project file).
    pub project: String,
    /// Startup project (absolute project file).
    pub startup_project: String,
    #[serde(default)]
    pub context: Option<String>,
    #[serde(default)]
    pub configuration: Option<String>,
    #[serde(default)]
    pub framework: Option<String>,
    /// Baku built the startup project just before: `--no-build`.
    #[serde(default)]
    pub no_build: bool,
    /// EF6: the built assembly of the project, the startup assembly and the EntityFramework
    /// package folder (tools), the .NET Framework flag.
    #[serde(default)]
    pub ef6: Option<Ef6Target>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ef6Target {
    pub assembly: String,
    pub startup_assembly: String,
    /// Version of the EntityFramework package (`6.5.1`).
    #[serde(default)]
    pub version: String,
    /// Its folder (`…/entityframework/6.5.1`), found by the engine from `version`.
    #[serde(default)]
    pub package_dir: String,
    #[serde(default)]
    pub netfx: bool,
}

/// The command line of an operation. `dotnet` is the .NET executable; `tool` the `dotnet-ef`
/// found for the workspace (EF Core; `ef-tool-missing` without it, except for `tool install`).
pub fn command_spec(
    dotnet: &Path,
    tool: Option<&EfTool>,
    target: &EfTarget,
    operation: &EfOperation,
) -> Result<ProcessSpec, Error> {
    let cwd = Path::new(&target.startup_project)
        .parent()
        .map(|p| p.display().to_string())
        .unwrap_or_else(|| target.root.clone());
    let mut spec = ProcessSpec {
        program: dotnet.display().to_string(),
        cwd,
        profile: None,
        ..Default::default()
    };
    spec.env
        .insert("DOTNET_CLI_TELEMETRY_OPTOUT".into(), "1".into());
    spec.env.insert("DOTNET_NOLOGO".into(), "1".into());
    if let EfOperation::ToolInstall { version, global } = operation {
        spec.cwd = target.root.clone();
        spec.args = ["tool", "install", "dotnet-ef", "--version", version]
            .map(String::from)
            .to_vec();
        spec.args.push(
            if *global {
                "--global"
            } else {
                "--create-manifest-if-needed"
            }
            .into(),
        );
        return Ok(spec);
    }
    if let Some(ef6) = &target.ef6 {
        return ef6_spec(dotnet, spec, target, ef6, operation);
    }
    let tool = tool.ok_or_else(|| Error::new(ErrorCode::EfToolMissing).subject("dotnet-ef"))?;
    let mut args: Vec<String> = Vec::new();
    match tool.kind {
        EfToolKind::Local => args.push("dotnet-ef".into()),
        EfToolKind::Global => spec.program = tool.path.clone(),
    }
    let push =
        |args: &mut Vec<String>, items: &[&str]| args.extend(items.iter().map(|s| s.to_string()));
    match operation {
        EfOperation::MigrationsList => push(&mut args, &["migrations", "list"]),
        EfOperation::MigrationsAdd { name, output_dir } => {
            push(&mut args, &["migrations", "add", name]);
            if let Some(dir) = output_dir.as_deref().filter(|d| !d.is_empty()) {
                push(&mut args, &["--output-dir", dir]);
            }
        }
        EfOperation::MigrationsRemove { force } => {
            push(&mut args, &["migrations", "remove"]);
            if *force {
                args.push("--force".into());
            }
        }
        EfOperation::MigrationsScript {
            from,
            to,
            idempotent,
            output,
        } => {
            push(&mut args, &["migrations", "script"]);
            // `to` needs a `from`: the first migration is `0`.
            if from.is_some() || to.is_some() {
                args.push(from.clone().unwrap_or_else(|| "0".into()));
            }
            if let Some(to) = to {
                args.push(to.clone());
            }
            if *idempotent {
                args.push("--idempotent".into());
            }
            push(&mut args, &["--output", output]);
        }
        EfOperation::DatabaseUpdate { migration } => {
            push(&mut args, &["database", "update"]);
            if let Some(migration) = migration {
                args.push(migration.clone());
            }
        }
        EfOperation::DbContextInfo => push(&mut args, &["dbcontext", "info"]),
        EfOperation::DbContextScaffold {
            connection_name,
            provider,
            output_dir,
            context_dir,
            context_name,
            tables,
            schemas,
            data_annotations,
            no_on_configuring,
            use_database_names,
            force,
        } => {
            let name = connection_name.trim();
            if name.is_empty() || name.contains('=') || name.contains(';') {
                // A connection string, not a name: the secret would be on the command line.
                return Err(Error::new(ErrorCode::InvalidData)
                    .subject("connection")
                    .detail("a named connection string is expected"));
            }
            let named = format!("Name={name}");
            push(&mut args, &["dbcontext", "scaffold", &named, provider]);
            for (option, value) in [
                ("--output-dir", output_dir),
                ("--context-dir", context_dir),
                ("--context", context_name),
            ] {
                if let Some(value) = value.as_deref().filter(|v| !v.is_empty()) {
                    push(&mut args, &[option, value]);
                }
            }
            for table in tables {
                push(&mut args, &["--table", table]);
            }
            for schema in schemas {
                push(&mut args, &["--schema", schema]);
            }
            for (flag, on) in [
                ("--data-annotations", data_annotations),
                ("--no-onconfiguring", no_on_configuring),
                ("--use-database-names", use_database_names),
                ("--force", force),
            ] {
                if *on {
                    args.push(flag.into());
                }
            }
        }
        EfOperation::ToolInstall { .. } => unreachable!("handled above"),
    }
    push(
        &mut args,
        &[
            "--project",
            &target.project,
            "--startup-project",
            &target.startup_project,
        ],
    );
    // `dbcontext scaffold --context` names the new context, not an existing one.
    if !matches!(operation, EfOperation::DbContextScaffold { .. }) {
        if let Some(context) = target.context.as_deref().filter(|c| !c.is_empty()) {
            push(&mut args, &["--context", context]);
        }
    }
    if let Some(configuration) = target.configuration.as_deref().filter(|c| !c.is_empty()) {
        push(&mut args, &["--configuration", configuration]);
    }
    if let Some(framework) = target.framework.as_deref().filter(|c| !c.is_empty()) {
        push(&mut args, &["--framework", framework]);
    }
    if target.no_build {
        args.push("--no-build".into());
    }
    if operation.has_json() {
        args.push("--json".into());
    }
    push(&mut args, &["--prefix-output", "--no-color"]);
    spec.args = args;
    Ok(spec)
}

/// EF6: `ef6.dll` with the startup application's deps and runtime configuration (.NET 6+), or
/// `ef6.exe` (.NET Framework, Windows only). EF6 has no `remove`, no `info`, no scaffolding and no
/// JSON output; a script is `database update --script`.
fn ef6_spec(
    dotnet: &Path,
    mut spec: ProcessSpec,
    target: &EfTarget,
    ef6: &Ef6Target,
    operation: &EfOperation,
) -> Result<ProcessSpec, Error> {
    let tools = Path::new(&ef6.package_dir).join("tools");
    let startup = Path::new(&ef6.startup_assembly);
    let mut args: Vec<String> = Vec::new();
    if ef6.netfx {
        if !cfg!(windows) {
            return Err(Error::new(ErrorCode::EfUnsupported)
                .subject(&target.project)
                .detail("netfx"));
        }
        spec.program = tools
            .join("net45")
            .join("any")
            .join("ef6.exe")
            .display()
            .to_string();
    } else {
        let stem = startup.with_extension("");
        args.extend([
            "exec".into(),
            "--depsfile".into(),
            format!("{}.deps.json", stem.display()),
            "--runtimeconfig".into(),
            format!("{}.runtimeconfig.json", stem.display()),
            tools
                .join("net6.0")
                .join("any")
                .join("ef6.dll")
                .display()
                .to_string(),
        ]);
        spec.program = dotnet.display().to_string();
    }
    let unsupported = || {
        Error::new(ErrorCode::EfUnsupported)
            .subject(&target.project)
            .detail("ef6-operation")
    };
    match operation {
        EfOperation::MigrationsList => args.extend(["migrations".into(), "list".into()]),
        EfOperation::MigrationsAdd { name, .. } => {
            args.extend(["migrations".into(), "add".into(), name.clone()])
        }
        EfOperation::DatabaseUpdate { migration } => {
            args.extend(["database".into(), "update".into()]);
            if let Some(migration) = migration {
                args.extend(["--target".into(), migration.clone()]);
            }
        }
        EfOperation::MigrationsScript { from, to, .. } => {
            args.extend(["database".into(), "update".into(), "--script".into()]);
            if let Some(from) = from {
                args.extend(["--source".into(), from.clone()]);
            }
            if let Some(to) = to {
                args.extend(["--target".into(), to.clone()]);
            }
        }
        _ => return Err(unsupported()),
    }
    let project_dir = Path::new(&target.project)
        .parent()
        .map(|p| p.display().to_string())
        .unwrap_or_default();
    args.extend([
        "--assembly".into(),
        ef6.assembly.clone(),
        "--project-dir".into(),
        project_dir,
    ]);
    let config = PathBuf::from(format!("{}.config", startup.display()));
    if config.is_file() {
        args.extend(["--config".into(), config.display().to_string()]);
    }
    args.extend(["--prefix-output".into(), "--no-color".into()]);
    spec.args = args;
    Ok(spec)
}

/// Output of a command run with `--prefix-output`: the `data:` lines (the JSON answer, or the
/// text of an EF6 list), and the messages by level. Lines without a prefix are the
/// application's own (its host's logging) and are left out.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Prefixed {
    pub data: String,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
    pub info: Vec<String>,
}

pub fn parse_prefixed(text: &str) -> Prefixed {
    let mut out = Prefixed::default();
    let mut data = Vec::new();
    for line in text.lines() {
        let line = line.trim_end_matches('\r');
        let Some((level, _)) = line.split_once(':') else {
            continue;
        };
        // The tools pad their prefix to 9 characters (`data:    `, `error:   `); the
        // application's logging writes `info: Category[id]`, which is not theirs.
        let padded = level.len() < 8
            && line.len() >= 9
            && line.is_char_boundary(9)
            && line[level.len() + 1..9].bytes().all(|b| b == b' ');
        if !padded {
            continue;
        }
        let body = &line[9..];
        match level {
            "data" => data.push(body.to_owned()),
            "error" => out.errors.push(body.trim().to_owned()),
            "warn" => out.warnings.push(body.trim().to_owned()),
            "info" => out.info.push(body.trim().to_owned()),
            _ => {}
        }
    }
    out.data = data.join("\n");
    out
}

/// A migration as `dotnet ef migrations list --json` lists it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfMigration {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub safe_name: Option<String>,
    /// `None`: the database could not be reached (or EF Core 5's list without the status).
    #[serde(default)]
    pub applied: Option<bool>,
}

/// The list of migrations: JSON of EF Core, or the ids printed by `ef6 migrations list`
/// (applied migrations only, newest first).
pub fn parse_migrations(output: &Prefixed, ef6: bool) -> Result<Vec<EfMigration>, Error> {
    if ef6 {
        let mut list: Vec<EfMigration> = output
            .data
            .lines()
            .chain(output.info.iter().map(String::as_str))
            .map(str::trim)
            .filter(|l| {
                l.len() > 15
                    && l.as_bytes()[..15].iter().all(u8::is_ascii_digit)
                    && l.as_bytes()[15] == b'_'
            })
            .map(|id| EfMigration {
                name: id[16..].to_owned(),
                id: id.to_owned(),
                safe_name: None,
                applied: Some(true),
            })
            .collect();
        list.sort_by(|a, b| a.id.cmp(&b.id));
        list.dedup_by(|a, b| a.id == b.id);
        return Ok(list);
    }
    serde_json::from_str(output.data.trim()).map_err(|e| {
        Error::new(ErrorCode::EfCommandFailed)
            .subject("migrations list")
            .detail(e)
    })
}

/// `dotnet ef dbcontext info --json`: what `database update` names before running (never the
/// connection string, so never the password).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfContextInfo {
    #[serde(default, rename = "type")]
    pub context_type: Option<String>,
    #[serde(default)]
    pub provider_name: Option<String>,
    #[serde(default)]
    pub database_name: Option<String>,
    #[serde(default)]
    pub data_source: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target() -> EfTarget {
        EfTarget {
            root: "/w".into(),
            project: "/w/Data/Data.csproj".into(),
            startup_project: "/w/Api/Api.csproj".into(),
            context: Some("ShopContext".into()),
            configuration: Some("Debug".into()),
            no_build: true,
            ..Default::default()
        }
    }

    fn local() -> EfTool {
        EfTool {
            kind: EfToolKind::Local,
            version: Some("8.0.11".into()),
            path: "/w/.config/dotnet-tools.json".into(),
        }
    }

    #[test]
    fn builds_dotnet_ef_command_lines() {
        let spec = command_spec(
            Path::new("dotnet"),
            Some(&local()),
            &target(),
            &EfOperation::MigrationsList,
        )
        .unwrap();
        assert_eq!(spec.program, "dotnet");
        assert_eq!(spec.cwd, "/w/Api");
        assert_eq!(
            spec.args.join(" "),
            "dotnet-ef migrations list --project /w/Data/Data.csproj --startup-project /w/Api/Api.csproj --context ShopContext --configuration Debug --no-build --json --prefix-output --no-color"
        );
        let global = EfTool {
            kind: EfToolKind::Global,
            version: None,
            path: "/home/u/.dotnet/tools/dotnet-ef".into(),
        };
        let update = EfOperation::DatabaseUpdate {
            migration: Some("Initial".into()),
        };
        let spec = command_spec(Path::new("dotnet"), Some(&global), &target(), &update).unwrap();
        assert_eq!(spec.program, "/home/u/.dotnet/tools/dotnet-ef");
        assert!(spec
            .args
            .starts_with(&["database".into(), "update".into(), "Initial".into()]));
        assert!(!spec.args.contains(&"--json".into()));
        let script = EfOperation::MigrationsScript {
            from: None,
            to: Some("AddOrders".into()),
            idempotent: true,
            output: "/w/out.sql".into(),
        };
        let spec = command_spec(Path::new("dotnet"), Some(&local()), &target(), &script).unwrap();
        assert!(spec.args.join(" ").starts_with(
            "dotnet-ef migrations script 0 AddOrders --idempotent --output /w/out.sql"
        ));
        let missing = command_spec(
            Path::new("dotnet"),
            None,
            &target(),
            &EfOperation::MigrationsList,
        )
        .unwrap_err();
        assert_eq!(missing.code, ErrorCode::EfToolMissing);
    }

    #[test]
    fn scaffolds_with_a_named_connection_string_only() {
        let scaffold = |name: &str| EfOperation::DbContextScaffold {
            connection_name: name.into(),
            provider: "Microsoft.EntityFrameworkCore.SqlServer".into(),
            output_dir: Some("Models".into()),
            context_dir: None,
            context_name: Some("ShopDb".into()),
            tables: vec!["dbo.Orders".into(), "Customers".into()],
            schemas: vec!["sales".into()],
            data_annotations: true,
            no_on_configuring: false,
            use_database_names: false,
            force: false,
        };
        let spec = command_spec(
            Path::new("dotnet"),
            Some(&local()),
            &target(),
            &scaffold("ConnectionStrings:Shop"),
        )
        .unwrap();
        let line = spec.args.join(" ");
        assert!(line.starts_with(
            "dotnet-ef dbcontext scaffold Name=ConnectionStrings:Shop Microsoft.EntityFrameworkCore.SqlServer --output-dir Models --context ShopDb --table dbo.Orders --table Customers --schema sales --data-annotations --project"
        ), "{line}");
        // The existing context is not passed: `--context` names the new one.
        assert_eq!(spec.args.iter().filter(|a| *a == "--context").count(), 1);
        let refused = command_spec(
            Path::new("dotnet"),
            Some(&local()),
            &target(),
            &scaffold("Server=.;Password=x"),
        )
        .unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidData);
    }

    #[test]
    fn installs_the_tool_at_a_version() {
        let install = EfOperation::ToolInstall {
            version: "8.0.11".into(),
            global: false,
        };
        let spec = command_spec(Path::new("dotnet"), None, &target(), &install).unwrap();
        assert_eq!(spec.cwd, "/w");
        assert_eq!(
            spec.args.join(" "),
            "tool install dotnet-ef --version 8.0.11 --create-manifest-if-needed"
        );
    }

    #[test]
    fn builds_ef6_command_lines() {
        let mut t = target();
        t.ef6 = Some(Ef6Target {
            assembly: "/w/Data/bin/Debug/net8.0/Data.dll".into(),
            startup_assembly: "/w/Api/bin/Debug/net8.0/Api.dll".into(),
            version: "6.5.1".into(),
            package_dir: "/n/entityframework/6.5.1".into(),
            netfx: false,
        });
        let spec =
            command_spec(Path::new("dotnet"), None, &t, &EfOperation::MigrationsList).unwrap();
        let line = spec.args.join(" ");
        // Joined by the system: `\` under Windows.
        let ef6 = Path::new("/n/entityframework/6.5.1")
            .join("tools")
            .join("net6.0")
            .join("any")
            .join("ef6.dll");
        assert!(line.starts_with(&format!("exec --depsfile /w/Api/bin/Debug/net8.0/Api.deps.json --runtimeconfig /w/Api/bin/Debug/net8.0/Api.runtimeconfig.json {} migrations list --assembly /w/Data/bin/Debug/net8.0/Data.dll --project-dir /w/Data", ef6.display())), "{line}");
        let remove = command_spec(
            Path::new("dotnet"),
            None,
            &t,
            &EfOperation::MigrationsRemove { force: false },
        )
        .unwrap_err();
        assert_eq!(remove.code, ErrorCode::EfUnsupported);
        if !cfg!(windows) {
            t.ef6.as_mut().unwrap().netfx = true;
            let netfx = command_spec(Path::new("dotnet"), None, &t, &EfOperation::MigrationsList)
                .unwrap_err();
            assert_eq!(netfx.detail.as_deref(), Some("netfx"));
        }
    }

    /// Output of `dotnet ef migrations list --json --prefix-output` (EF Core 8.0.11, with the
    /// application's own logging in between).
    const LIST: &str = "warn:    The Entity Framework tools version '8.0.11' is older than that of the runtime '8.0.32'.\nwarn: Microsoft.EntityFrameworkCore.Model.Validation[30000]\n      The entity type 'Address' is configured to use schema 'sales'.\ninfo: Microsoft.EntityFrameworkCore.Database.Command[20101]\ndata:    [\ndata:      {\ndata:        \"id\": \"20261103195810_Initial\",\ndata:        \"name\": \"Initial\",\ndata:        \"safeName\": \"Initial\",\ndata:        \"applied\": true\ndata:      }\ndata:    ]\ninfo:    Done.\n";

    #[test]
    fn reads_prefixed_output() {
        let out = parse_prefixed(LIST);
        assert_eq!(out.warnings.len(), 1);
        assert!(out.warnings[0].starts_with("The Entity Framework tools version"));
        assert_eq!(out.info, ["Done."]);
        let list = parse_migrations(&out, false).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, "20261103195810_Initial");
        assert_eq!(list[0].applied, Some(true));
        let error =
            parse_prefixed("error:   Unable to create a 'DbContext' of type 'ShopContext'.\n");
        assert_eq!(
            error.errors,
            ["Unable to create a 'DbContext' of type 'ShopContext'."]
        );
        let info = parse_prefixed("data:    {\ndata:      \"type\": \"Spike.ShopContext\",\ndata:      \"providerName\": \"Microsoft.EntityFrameworkCore.Sqlite\",\ndata:      \"databaseName\": \"main\",\ndata:      \"dataSource\": \"shop.db\",\ndata:      \"options\": \"None\"\ndata:    }\n");
        let info: EfContextInfo = serde_json::from_str(&info.data).unwrap();
        assert_eq!(info.data_source.as_deref(), Some("shop.db"));
        assert_eq!(info.database_name.as_deref(), Some("main"));
    }

    #[test]
    fn reads_the_ef6_list() {
        let out =
            parse_prefixed("data:    201601011200000_Initial\ndata:    201602011200000_AddPosts\n");
        let list = parse_migrations(&out, true).unwrap();
        assert_eq!(
            list.iter().map(|m| m.name.as_str()).collect::<Vec<_>>(),
            ["Initial", "AddPosts"]
        );
    }

    #[test]
    fn finds_the_local_tool_of_a_manifest() {
        let dir = tempfile::tempdir().unwrap();
        let config = dir.path().join(".config");
        std::fs::create_dir_all(&config).unwrap();
        std::fs::write(
            config.join("dotnet-tools.json"),
            r#"{ "version": 1, "isRoot": true, "tools": { "dotnet-ef": { "version": "10.0.14", "commands": ["dotnet-ef"] } } }"#,
        )
        .unwrap();
        let nested = dir.path().join("src").join("Data");
        std::fs::create_dir_all(&nested).unwrap();
        let tool = find_tool(&nested).unwrap();
        assert_eq!(tool.kind, EfToolKind::Local);
        assert_eq!(tool.version.as_deref(), Some("10.0.14"));
        assert_eq!(
            manifest_version(r#"{"tools":{"csharpier":{"version":"1"}}}"#),
            None
        );
    }

    #[test]
    fn finds_the_global_tool_and_its_version() {
        let dir = tempfile::tempdir().unwrap();
        let tools = dir.path().join(".dotnet").join("tools");
        std::fs::create_dir_all(tools.join(".store").join("dotnet-ef").join("9.0.1")).unwrap();
        std::fs::create_dir_all(tools.join(".store").join("dotnet-ef").join("10.0.14")).unwrap();
        std::fs::write(
            tools.join(if cfg!(windows) {
                "dotnet-ef.exe"
            } else {
                "dotnet-ef"
            }),
            "",
        )
        .unwrap();
        let tool = global_tool(Some(dir.path())).unwrap();
        assert_eq!(tool.kind, EfToolKind::Global);
        assert_eq!(tool.version.as_deref(), Some("10.0.14"));
        assert!(global_tool(Some(&dir.path().join("none"))).is_none());
    }
}
