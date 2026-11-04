//! `codeql` service of the built-in CodeQL plugin (issue #52): the kit's CodeQL command lines
//! (`bestiaire_analysis::codeql`) with the plugin's settings, its cache folder and the workspace.
//! Nothing is run here: the plugin runs the returned `{ program, args }` with `processes.run`
//! (its `processes` permission, the Output panel, cancellation, kill tree), so a service never
//! starts a program the user did not approve.
//!
//! Methods:
//!
//! - `locate {}` → `{ program, prefix, path, via }`: the CLI of the `cliPath` setting (the
//!   executable, or the folder of the CodeQL bundle), else `codeql` of the `PATH`, else
//!   `gh codeql` (the GitHub CLI extension); only programs the plugin may start;
//! - `version { cli }` / `parseVersion { output }`, `resolveLanguages { cli }` /
//!   `parseLanguages { output }`;
//! - `detectLanguages {}` → `["csharp", "javascript-typescript"]` found in the workspace;
//! - `createDatabase { cli, language, buildMode, command? }` → `{ program, args, database }`:
//!   database in the plugin's cache, per workspace and language (`databases/<language>`);
//!   `buildMode`: `none` (default), `autobuild`, or `traced` (the build command is traced:
//!   `dotnet build` of the workspace's solution by default);
//! - `analyze { cli, language, suite, packs?, threads? }` → `{ program, args, output, sarif }`:
//!   SARIF in the cache (`results/<language>.sarif`, `sarif` is its path for `sarif.read`);
//! - `suites {}` → the default suites.

use std::path::{Path, PathBuf};

use bestiaire_analysis::codeql::{
    self, BuildMode, CodeqlCli, DatabaseAnalyze, DatabaseCreate, Suite,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::kit::{param, required, text, unknown};
use super::services::{PluginService, ServiceContext};
use crate::{Error, ErrorCode};

/// The CLI found, as the plugin gives it back to the other methods.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Cli {
    /// What `processes.run` starts: `codeql`, `gh`, or the path typed in `cliPath`.
    pub program: String,
    /// Arguments before the command (`["codeql"]` for `gh codeql`).
    #[serde(default)]
    pub prefix: Vec<String>,
    /// Where it is (shown in the status item and the output).
    #[serde(default)]
    pub path: String,
    /// `setting`, `path` or `gh`.
    #[serde(default)]
    pub via: String,
}

impl Cli {
    fn command(&self, args: &[String]) -> Value {
        let cli = CodeqlCli {
            program: PathBuf::from(&self.program),
            prefix: self.prefix.clone(),
        };
        json!({ "program": self.program, "args": cli.args(args) })
    }
}

fn language_of(params: &Value) -> Result<String, Error> {
    let language = codeql::pack_language(required(params, "language")?);
    match language.as_str() {
        "csharp" => Ok("csharp".into()),
        "javascript" => Ok("javascript-typescript".into()),
        other => Err(Error::new(ErrorCode::InvalidData)
            .subject("language")
            .detail(other.to_owned())),
    }
}

/// Folder name of a language in the cache (`csharp`, `javascript`).
fn folder_of(language: &str) -> String {
    codeql::pack_language(language)
}

/// Quoted for CodeQL's `--command` when it holds a space.
fn quoted(path: &str) -> String {
    if path.contains(' ') {
        format!("\"{path}\"")
    } else {
        path.to_owned()
    }
}

/// `dotnet build` of what the workspace opened (a solution or a project), a full build so that
/// CodeQL sees every compilation (`--no-incremental`, no shared compiler server).
pub fn default_build_command(workspace: Option<&str>) -> String {
    let target = workspace.filter(|w| {
        let lower = w.to_ascii_lowercase();
        [".sln", ".slnx", ".csproj", ".slnf"]
            .iter()
            .any(|ext| lower.ends_with(ext))
    });
    let mut command = "dotnet build".to_owned();
    if let Some(target) = target {
        command.push(' ');
        command.push_str(&quoted(target));
    }
    command.push_str(" --no-incremental -p:UseSharedCompilation=false");
    command
}

pub struct CodeqlService;

impl CodeqlService {
    fn locate(&self, context: &ServiceContext) -> Result<Value, Error> {
        let plugin = context.plugin;
        let allowed = |program: &str| plugin.permissions.allows_program(program, &plugin.settings);
        let setting = context.setting("cliPath");
        if let Some(typed) = setting.filter(|s| !Path::new(s).exists()) {
            return Err(Error::new(ErrorCode::NotFound)
                .subject("cliPath")
                .detail(typed.to_owned()));
        }
        let path = std::env::var_os("PATH");
        for candidate in codeql::candidates(setting.map(Path::new), path.as_deref()) {
            let found = candidate.program.display().to_string();
            let (program, via) = if candidate.is_gh() {
                ("gh".to_owned(), "gh")
            } else if setting.is_some_and(|s| Path::new(s) == candidate.program) {
                (setting.unwrap_or_default().to_owned(), "setting")
            } else if setting.is_some()
                && candidate
                    .program
                    .starts_with(Path::new(setting.unwrap_or_default()))
            {
                // A folder in `cliPath`: the plugin may only start the exact path typed.
                return Err(Error::new(ErrorCode::InvalidData)
                    .subject("cliPath")
                    .detail(format!("give the executable itself: {found}")));
            } else {
                ("codeql".to_owned(), "path")
            };
            if allowed(&program) {
                return Ok(json!(Cli {
                    program,
                    prefix: candidate.prefix.clone(),
                    path: found,
                    via: via.into(),
                }));
            }
        }
        Err(Error::new(ErrorCode::NotFound).subject("codeql"))
    }

    fn detect(&self, context: &ServiceContext) -> Result<Value, Error> {
        context.plugin.permissions.check_workspace(false)?;
        let root = context.root()?;
        let found = super::workspace_contains(
            root,
            &[
                "*.csproj".into(),
                "*.cs".into(),
                "package.json".into(),
                "*.ts".into(),
                "*.js".into(),
            ],
        );
        let mut languages = Vec::new();
        if found
            .iter()
            .any(|p| p.ends_with(".cs") || p.ends_with(".csproj"))
        {
            languages.push("csharp");
        }
        if found
            .iter()
            .any(|p| p == "package.json" || p.ends_with(".ts") || p.ends_with(".js"))
        {
            languages.push("javascript-typescript");
        }
        Ok(json!(languages))
    }

    fn create(&self, context: &ServiceContext, params: &Value) -> Result<Value, Error> {
        let cli: Cli = param(params, "cli")?;
        let language = language_of(params)?;
        let root = context.root()?;
        let database = context
            .cache()?
            .join("databases")
            .join(folder_of(&language));
        let mut create = DatabaseCreate::new(&database, &language)
            .source_root(root)
            .overwrite(true);
        create = match text(params, "buildMode").unwrap_or("none") {
            "traced" | "manual" if language == "csharp" => {
                let command = text(params, "command")
                    .map(str::to_owned)
                    .unwrap_or_else(|| default_build_command(context.workspace));
                create.build_mode(BuildMode::Manual).command(command)
            }
            "autobuild" => create.build_mode(BuildMode::Autobuild),
            _ => create.build_mode(BuildMode::None),
        };
        if let Some(threads) = params.get("threads").and_then(Value::as_i64) {
            create = create.threads(threads as i32);
        }
        let mut command = cli.command(&create.args());
        command["database"] = json!(database.display().to_string());
        command["language"] = json!(language);
        Ok(command)
    }

    fn analyze(&self, context: &ServiceContext, params: &Value) -> Result<Value, Error> {
        let cli: Cli = param(params, "cli")?;
        let language = language_of(params)?;
        let cache = context.cache()?;
        let folder = folder_of(&language);
        let database = cache.join("databases").join(&folder);
        if !database.is_dir() {
            return Err(Error::new(ErrorCode::NotFound).subject(format!("databases/{folder}")));
        }
        let sarif = format!("results/{folder}.sarif");
        let output = cache.join("results").join(format!("{folder}.sarif"));
        if let Some(dir) = output.parent() {
            std::fs::create_dir_all(dir).map_err(|e| Error::from(e).subject("results"))?;
        }
        let suite: Suite = match text(params, "suite") {
            Some(name) => serde_json::from_value(json!(name)).map_err(|_| {
                Error::new(ErrorCode::InvalidData)
                    .subject("suite")
                    .detail(name.to_owned())
            })?,
            None => Suite::default(),
        };
        let mut analyze = DatabaseAnalyze::new(&database, &output)
            .query(codeql::suite_reference(&language, suite))
            .sarif_category(format!("/language:{folder}"));
        let packs: Vec<String> = params
            .get("packs")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .flat_map(|p| p.split([',', '\n']))
            .map(str::trim)
            .filter(|p| !p.is_empty())
            .map(str::to_owned)
            .collect();
        // Packs of the registry are downloaded by CodeQL itself (the user's CLI and licence).
        let download = packs
            .iter()
            .any(|p| !p.ends_with(".ql") && !p.ends_with(".qls"));
        for pack in packs {
            analyze = analyze.query(pack);
        }
        analyze = analyze.download(download);
        let threads = params.get("threads").and_then(Value::as_i64).unwrap_or(0);
        analyze = analyze.threads(threads as i32);
        let mut command = cli.command(&analyze.args());
        command["output"] = json!(output.display().to_string());
        command["sarif"] = json!(sarif);
        command["language"] = json!(language);
        Ok(command)
    }
}

impl PluginService for CodeqlService {
    fn name(&self) -> &'static str {
        "codeql"
    }

    fn public(&self) -> bool {
        false
    }

    fn call(&self, context: &ServiceContext, method: &str, params: Value) -> Result<Value, Error> {
        match method {
            "locate" => self.locate(context),
            "version" => Ok(param::<Cli>(&params, "cli")?.command(&codeql::version_args())),
            "parseVersion" => Ok(json!(codeql::parse_version(
                text(&params, "output").unwrap_or_default()
            )?)),
            "resolveLanguages" => {
                Ok(param::<Cli>(&params, "cli")?.command(&codeql::resolve_languages_args()))
            }
            "parseLanguages" => Ok(json!(codeql::parse_languages(
                text(&params, "output").unwrap_or_default()
            ))),
            "detectLanguages" => self.detect(context),
            "createDatabase" => self.create(context, &params),
            "analyze" => self.analyze(context, &params),
            "suites" => Ok(json!(Suite::ALL.map(Suite::as_str))),
            _ => Err(unknown("codeql", method)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plugins::permissions::{Permissions, WorkspaceAccess};
    use crate::plugins::registry::PluginSource;
    use crate::plugins::services::tests::plugin;

    fn codeql_plugin(settings: &[(&str, &str)]) -> crate::plugins::ActivePlugin {
        let mut p = plugin(
            PluginSource::Builtin,
            Permissions {
                processes: vec!["codeql".into(), "gh".into(), "setting:cliPath".into()],
                workspace: Some(WorkspaceAccess::Read),
                services: vec!["codeql".into()],
                ..Permissions::default()
            },
        );
        for (k, v) in settings {
            p.settings.insert((*k).into(), json!(v));
        }
        p
    }

    fn cli() -> Value {
        json!({ "program": "gh", "prefix": ["codeql"], "path": "/usr/bin/gh", "via": "gh" })
    }

    #[test]
    fn database_and_analysis_command_lines_in_the_cache() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("shop");
        let cache = temp.path().join("cache");
        std::fs::create_dir_all(&root).unwrap();
        let p = codeql_plugin(&[]);
        let mut context = ServiceContext::new(&p, Some(&root), Some(cache.clone()));
        context.workspace = Some("/work/My Shop/Shop.sln");
        let service = CodeqlService;

        let none = service
            .call(
                &context,
                "createDatabase",
                json!({ "cli": cli(), "language": "C#" }),
            )
            .unwrap();
        assert_eq!(none["program"], "gh");
        let args: Vec<String> = serde_json::from_value(none["args"].clone()).unwrap();
        assert_eq!(&args[..3], ["codeql", "database", "create"]);
        assert_eq!(
            args[3],
            cache.join("databases").join("csharp").display().to_string()
        );
        assert!(args.contains(&"--language=csharp".to_owned()));
        assert!(args.contains(&"--build-mode=none".to_owned()));
        assert!(args.contains(&format!("--source-root={}", root.display())));
        assert!(args.contains(&"--overwrite".to_owned()));

        let traced = service
            .call(
                &context,
                "createDatabase",
                json!({ "cli": cli(), "language": "csharp", "buildMode": "traced" }),
            )
            .unwrap();
        let args: Vec<String> = serde_json::from_value(traced["args"].clone()).unwrap();
        assert!(args.contains(&"--build-mode=manual".to_owned()));
        assert!(args.contains(
            &"--command=dotnet build \"/work/My Shop/Shop.sln\" --no-incremental -p:UseSharedCompilation=false"
                .to_owned()
        ));

        // No database yet: analysing it is refused.
        let missing = service
            .call(
                &context,
                "analyze",
                json!({ "cli": cli(), "language": "ts" }),
            )
            .unwrap_err();
        assert_eq!(missing.code, ErrorCode::NotFound);
        std::fs::create_dir_all(cache.join("databases/javascript")).unwrap();
        let analyze = service
            .call(
                &context,
                "analyze",
                json!({
                    "cli": cli(),
                    "language": "javascript-typescript",
                    "suite": "security-extended",
                    "packs": ["acme/js-queries, ./queries/custom.ql"]
                }),
            )
            .unwrap();
        assert_eq!(analyze["sarif"], "results/javascript.sarif");
        let args: Vec<String> = serde_json::from_value(analyze["args"].clone()).unwrap();
        assert!(args.contains(
            &"codeql/javascript-queries:codeql-suites/javascript-security-extended.qls".to_owned()
        ));
        assert!(args.contains(&"acme/js-queries".to_owned()));
        assert!(args.contains(&"./queries/custom.ql".to_owned()));
        assert!(args.contains(&"--format=sarif-latest".to_owned()));
        assert!(args.contains(&"--download".to_owned()));
        assert!(args.contains(&"--threads=0".to_owned()));
        assert!(args.contains(&"--sarif-category=/language:javascript".to_owned()));

        let bad = service
            .call(
                &context,
                "analyze",
                json!({ "cli": cli(), "language": "cobol" }),
            )
            .unwrap_err();
        assert_eq!(bad.subject.as_deref(), Some("language"));
    }

    #[test]
    fn finds_the_cli_of_the_setting_and_parses_its_output() {
        let temp = tempfile::tempdir().unwrap();
        let exe = temp.path().join(if cfg!(windows) {
            "codeql.exe"
        } else {
            "codeql"
        });
        std::fs::write(&exe, "").unwrap();
        let typed = exe.display().to_string();
        let p = codeql_plugin(&[("cliPath", &typed)]);
        let context = ServiceContext::new(&p, None, None);
        let found = CodeqlService.call(&context, "locate", json!({})).unwrap();
        assert_eq!(found["via"], "setting");
        assert_eq!(found["program"], typed);
        // A folder: the exact executable is asked for (the permission names the typed path).
        let folder = temp.path().display().to_string();
        let p = codeql_plugin(&[("cliPath", &folder)]);
        let context = ServiceContext::new(&p, None, None);
        let refused = CodeqlService
            .call(&context, "locate", json!({}))
            .unwrap_err();
        assert_eq!(refused.subject.as_deref(), Some("cliPath"));

        let version = CodeqlService
            .call(
                &context,
                "parseVersion",
                json!({ "output": "{\"version\":\"2.19.3\",\"features\":{}}" }),
            )
            .unwrap();
        assert_eq!(version["text"], "2.19.3");
        let languages = CodeqlService
            .call(
                &context,
                "parseLanguages",
                json!({ "output": "{\"csharp\":[\"/x\"],\"javascript\":[\"/y\"]}" }),
            )
            .unwrap();
        assert_eq!(languages, json!(["csharp", "javascript"]));
        let command = CodeqlService
            .call(&context, "version", json!({ "cli": cli() }))
            .unwrap();
        assert_eq!(
            command["args"],
            json!(["codeql", "version", "--format=json"])
        );
    }

    #[test]
    fn detects_the_languages_of_the_workspace() {
        let temp = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(temp.path().join("src/Api")).unwrap();
        std::fs::write(temp.path().join("src/Api/Api.csproj"), "").unwrap();
        let p = codeql_plugin(&[]);
        let context = ServiceContext::new(&p, Some(temp.path()), None);
        assert_eq!(
            CodeqlService
                .call(&context, "detectLanguages", json!({}))
                .unwrap(),
            json!(["csharp"])
        );
        std::fs::write(temp.path().join("package.json"), "{}").unwrap();
        assert_eq!(
            CodeqlService
                .call(&context, "detectLanguages", json!({}))
                .unwrap(),
            json!(["csharp", "javascript-typescript"])
        );
    }
}
