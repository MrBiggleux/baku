//! Tasks of a workspace (issues #22, #23): the scripts of every `package.json` (npm, pnpm,
//! yarn), the custom tasks stored in the workspace (`.baku/tasks.json`), and the command line
//! of a .NET build. Running them is [`crate::process`]'s job.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};

use crate::files::DEFAULT_EXCLUSIONS;
use crate::process::ProcessSpec;
use crate::{Error, ErrorCode};

/// Folders never searched for `package.json` files, even when not ignored by git.
const SKIPPED: &[&str] = &["node_modules", "bin", "obj", "dist", "target"];
/// Depth of the search below the root (`src/apps/web/package.json` is 4).
const MAX_DEPTH: usize = 8;
/// Custom tasks of a workspace, relative to its root.
pub const CUSTOM_TASKS_FILE: &str = ".baku/tasks.json";

/// Package manager of a `package.json`, from its `packageManager` field or the lock file next
/// to it (or in a parent folder, for a monorepo).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PackageManager {
    Npm,
    Pnpm,
    Yarn,
}

impl PackageManager {
    /// Name of the executable (`npm`, `pnpm`, `yarn`).
    pub fn program(self) -> &'static str {
        match self {
            Self::Npm => "npm",
            Self::Pnpm => "pnpm",
            Self::Yarn => "yarn",
        }
    }
}

/// A script of a `package.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Script {
    pub name: String,
    /// The command line of the script, shown as a hint.
    pub command: String,
}

/// The scripts of one `package.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageTasks {
    /// The `package.json`, relative to the root, `/` separators.
    pub path: String,
    /// Its folder, relative to the root (`''` for the root).
    pub dir: String,
    /// `name` field of the package.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub manager: PackageManager,
    /// In file order.
    pub scripts: Vec<Script>,
}

/// Every `package.json` of the workspace with scripts, `.gitignore`d folders and
/// `node_modules` skipped; the root first, then by path.
pub fn discover_npm(root: &Path) -> Result<Vec<PackageTasks>, Error> {
    if !root.is_dir() {
        return Err(Error::new(ErrorCode::NotFound).subject(root.to_string_lossy()));
    }
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .max_depth(Some(MAX_DEPTH))
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            let is_dir = entry.file_type().is_some_and(|t| t.is_dir());
            !(is_dir
                && (DEFAULT_EXCLUSIONS.contains(&name.as_ref())
                    || SKIPPED.contains(&name.as_ref())))
        })
        .build();
    let mut found = Vec::new();
    for entry in walker.flatten() {
        if entry.file_name() != "package.json" || !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        if let Some(package) = read_package(root, entry.path()) {
            found.push(package);
        }
    }
    found.sort_by(|a, b| {
        b.dir
            .is_empty()
            .cmp(&a.dir.is_empty())
            .then_with(|| a.path.cmp(&b.path))
    });
    Ok(found)
}

/// Scripts of one `package.json`; `None` without scripts or when it cannot be read.
fn read_package(root: &Path, path: &Path) -> Option<PackageTasks> {
    let text = std::fs::read_to_string(path).ok()?;
    let json: serde_json::Value = serde_json::from_str(&text).ok()?;
    let scripts: Vec<Script> = json
        .get("scripts")?
        .as_object()?
        .iter()
        .filter_map(|(name, command)| {
            Some(Script {
                name: name.clone(),
                command: command.as_str()?.to_owned(),
            })
        })
        .collect();
    if scripts.is_empty() {
        return None;
    }
    let dir = path.parent()?;
    let relative = |p: &Path| {
        p.strip_prefix(root)
            .ok()
            .map(|r| r.to_string_lossy().replace('\\', "/"))
    };
    let declared = json
        .get("packageManager")
        .and_then(|v| v.as_str())
        .and_then(|v| match v.split('@').next()? {
            "pnpm" => Some(PackageManager::Pnpm),
            "yarn" => Some(PackageManager::Yarn),
            "npm" => Some(PackageManager::Npm),
            _ => None,
        });
    Some(PackageTasks {
        path: relative(path)?,
        dir: relative(dir)?,
        name: json.get("name").and_then(|v| v.as_str()).map(str::to_owned),
        manager: declared.unwrap_or_else(|| lock_file_manager(root, dir)),
        scripts,
    })
}

/// Manager of the nearest lock file, from `dir` up to `root`; npm without one.
fn lock_file_manager(root: &Path, dir: &Path) -> PackageManager {
    let mut current = Some(dir);
    while let Some(folder) = current {
        if folder.join("pnpm-lock.yaml").is_file() {
            return PackageManager::Pnpm;
        }
        if folder.join("yarn.lock").is_file() {
            return PackageManager::Yarn;
        }
        if folder.join("package-lock.json").is_file()
            || folder.join("npm-shrinkwrap.json").is_file()
        {
            return PackageManager::Npm;
        }
        if folder == root {
            break;
        }
        current = folder.parent().filter(|p| p.starts_with(root));
    }
    PackageManager::Npm
}

/// A task defined by the user, stored in the workspace (`.baku/tasks.json`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomTask {
    pub id: String,
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    /// Folder, relative to the root (`''`: the root).
    #[serde(default)]
    pub cwd: String,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    /// Output profile (`npm`, `tsc`, `dotnet-build`); absent: guessed from the command.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct TasksFile {
    version: u32,
    #[serde(default)]
    tasks: Vec<CustomTask>,
}

/// Custom tasks of a workspace; none when the file does not exist.
pub fn read_custom(root: &Path) -> Result<Vec<CustomTask>, Error> {
    let path = root.join(CUSTOM_TASKS_FILE);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(Error::from(e).subject(CUSTOM_TASKS_FILE)),
    };
    let file: TasksFile = serde_json::from_str(&text).map_err(|e| {
        Error::new(ErrorCode::InvalidData)
            .subject(CUSTOM_TASKS_FILE)
            .detail(e)
    })?;
    Ok(file.tasks)
}

/// Saves the custom tasks of a workspace (indented JSON, written atomically).
pub fn write_custom(root: &Path, tasks: &[CustomTask]) -> Result<(), Error> {
    let path = root.join(CUSTOM_TASKS_FILE);
    let dir = path.parent().unwrap_or(root);
    std::fs::create_dir_all(dir).map_err(|e| Error::from(e).subject(CUSTOM_TASKS_FILE))?;
    let file = TasksFile {
        version: 1,
        tasks: tasks.to_vec(),
    };
    let mut text = serde_json::to_string_pretty(&file)
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
    text.push('\n');
    let temp = dir.join(".tasks.json.tmp");
    std::fs::write(&temp, text).map_err(|e| Error::from(e).subject(CUSTOM_TASKS_FILE))?;
    std::fs::rename(&temp, &path).map_err(|e| Error::from(e).subject(CUSTOM_TASKS_FILE))
}

/// What a .NET build does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BuildAction {
    Build,
    Rebuild,
    Clean,
}

/// `dotnet build | build -t:Rebuild | clean` of a solution or a project. The console output is
/// read by the kit's `dotnet-build` profile: full paths (`GenerateFullPaths`), English messages
/// (`DOTNET_CLI_UI_LANGUAGE`), no terminal logger (its live view is not line-oriented).
/// `configuration`: `Debug|Any CPU`, `Release`… (the platform is passed unless `Any CPU`).
pub fn dotnet_build_spec(
    dotnet: &Path,
    action: BuildAction,
    target: &Path,
    configuration: Option<&str>,
    cwd: &Path,
) -> ProcessSpec {
    let mut args: Vec<String> = match action {
        BuildAction::Build => vec!["build".into()],
        BuildAction::Rebuild => vec!["build".into(), "-t:Rebuild".into()],
        BuildAction::Clean => vec!["clean".into()],
    };
    args.insert(1, target.to_string_lossy().into_owned());
    if let Some((name, platform)) = configuration
        .map(|c| c.split_once('|').unwrap_or((c, "")))
        .filter(|(name, _)| !name.trim().is_empty())
    {
        args.extend(["-c".into(), name.trim().into()]);
        let platform = platform.trim();
        if !platform.is_empty() && !platform.eq_ignore_ascii_case("Any CPU") {
            args.push(format!("-p:Platform={platform}"));
        }
    }
    args.extend(["-nologo".into(), "-p:GenerateFullPaths=true".into()]);
    let env = [
        ("DOTNET_CLI_UI_LANGUAGE", "en"),
        ("DOTNET_NOLOGO", "1"),
        ("DOTNET_CLI_TELEMETRY_OPTOUT", "1"),
        ("DOTNET_SKIP_FIRST_TIME_EXPERIENCE", "1"),
        ("MSBUILDTERMINALLOGGER", "off"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_owned(), v.to_owned()))
    .collect();
    ProcessSpec {
        program: dotnet.to_string_lossy().into_owned(),
        args,
        cwd: cwd.to_string_lossy().into_owned(),
        env,
        profile: Some("dotnet-build".into()),
    }
}

/// Options of a build given by the UI (issue #73).
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildOptions {
    /// Target framework of a multi-targeted project (`net8.0`): `-f` for `dotnet`,
    /// `-p:TargetFramework` for Visual Studio's MSBuild.
    #[serde(default)]
    pub framework: Option<String>,
}

impl BuildOptions {
    /// Adds the options to a build's command line (`msbuild`: Visual Studio's `MSBuild.exe`).
    pub fn apply(&self, spec: &mut ProcessSpec, msbuild: bool) {
        if let Some(framework) = self
            .framework
            .as_deref()
            .map(str::trim)
            .filter(|f| !f.is_empty())
        {
            if msbuild {
                spec.args.push(format!("-p:TargetFramework={framework}"));
            } else {
                spec.args.extend(["-f".into(), framework.into()]);
            }
        }
    }
}

/// Absolute path of `relative` (`/` separators) under `root`, for the folder of a task.
pub fn task_dir(root: &Path, relative: &str) -> PathBuf {
    let relative = relative.trim_matches('/');
    match relative.is_empty() {
        true => root.to_owned(),
        false => root.join(relative),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, path: &str, text: &str) {
        let full = root.join(path);
        std::fs::create_dir_all(full.parent().unwrap()).unwrap();
        std::fs::write(full, text).unwrap();
    }

    #[test]
    fn discovers_the_scripts_of_every_package_json() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write(
            root,
            "package.json",
            r#"{ "name": "root", "scripts": { "lint": "eslint .", "build": "tsc -b" } }"#,
        );
        write(root, "pnpm-lock.yaml", "");
        write(
            root,
            "src/shop-web/package.json",
            r#"{ "name": "shop-web", "scripts": { "start": "ng serve", "test": "ng test" } }"#,
        );
        write(root, "src/shop-web/yarn.lock", "");
        write(
            root,
            "tools/package.json",
            r#"{ "packageManager": "npm@10.9.0", "scripts": { "gen": "node gen.js" } }"#,
        );
        // Skipped: node_modules, ignored folders, no scripts, invalid JSON.
        write(
            root,
            "node_modules/x/package.json",
            r#"{ "scripts": { "a": "b" } }"#,
        );
        write(root, ".gitignore", "generated/\n");
        write(
            root,
            "generated/package.json",
            r#"{ "scripts": { "a": "b" } }"#,
        );
        write(root, "docs/package.json", r#"{ "name": "docs" }"#);
        write(root, "broken/package.json", "{");

        let found = discover_npm(root).unwrap();
        let paths: Vec<&str> = found.iter().map(|p| p.path.as_str()).collect();
        assert_eq!(
            paths,
            [
                "package.json",
                "src/shop-web/package.json",
                "tools/package.json"
            ]
        );
        assert_eq!(found[0].dir, "");
        assert_eq!(found[0].manager, PackageManager::Pnpm);
        assert_eq!(found[0].scripts[0].name, "lint", "file order kept");
        assert_eq!(found[1].dir, "src/shop-web");
        assert_eq!(found[1].manager, PackageManager::Yarn);
        assert_eq!(found[1].name.as_deref(), Some("shop-web"));
        assert_eq!(found[2].manager, PackageManager::Npm);
        assert_eq!(
            serde_json::to_value(&found[1]).unwrap()["scripts"][0],
            serde_json::json!({ "name": "start", "command": "ng serve" })
        );
    }

    #[test]
    fn reads_and_writes_custom_tasks() {
        let dir = tempfile::tempdir().unwrap();
        assert!(read_custom(dir.path()).unwrap().is_empty());
        let task = CustomTask {
            id: "t1".into(),
            name: "Compose".into(),
            command: "docker".into(),
            args: vec!["compose".into(), "up".into()],
            cwd: "deploy".into(),
            env: BTreeMap::from([("COMPOSE_PROFILES".into(), "dev".into())]),
            profile: None,
        };
        write_custom(dir.path(), std::slice::from_ref(&task)).unwrap();
        assert_eq!(read_custom(dir.path()).unwrap(), vec![task]);
        let text = std::fs::read_to_string(dir.path().join(CUSTOM_TASKS_FILE)).unwrap();
        assert!(text.contains("\"version\": 1"));
        write(dir.path(), CUSTOM_TASKS_FILE, "{ nope");
        assert_eq!(
            read_custom(dir.path()).unwrap_err().code,
            ErrorCode::InvalidData
        );
    }

    #[test]
    fn builds_the_dotnet_command_line() {
        let spec = dotnet_build_spec(
            Path::new("/usr/bin/dotnet"),
            BuildAction::Rebuild,
            Path::new("/src/Shop.sln"),
            Some("Release|x64"),
            Path::new("/src"),
        );
        assert_eq!(spec.program, "/usr/bin/dotnet");
        assert_eq!(
            spec.args,
            [
                "build",
                "/src/Shop.sln",
                "-t:Rebuild",
                "-c",
                "Release",
                "-p:Platform=x64",
                "-nologo",
                "-p:GenerateFullPaths=true"
            ]
        );
        assert_eq!(spec.profile.as_deref(), Some("dotnet-build"));
        assert_eq!(spec.env["DOTNET_CLI_UI_LANGUAGE"], "en");
        let clean = dotnet_build_spec(
            Path::new("dotnet"),
            BuildAction::Clean,
            Path::new("a.csproj"),
            Some("Debug|Any CPU"),
            Path::new("/"),
        );
        assert_eq!(
            clean.args,
            [
                "clean",
                "a.csproj",
                "-c",
                "Debug",
                "-nologo",
                "-p:GenerateFullPaths=true"
            ]
        );
        // A multi-targeted startup project built for one framework (issue #73).
        let options = BuildOptions {
            framework: Some("net8.0".into()),
        };
        let mut build = clean.clone();
        options.apply(&mut build, false);
        assert_eq!(build.args[build.args.len() - 2..], ["-f", "net8.0"]);
        let mut msbuild = clean;
        options.apply(&mut msbuild, true);
        assert_eq!(msbuild.args.last().unwrap(), "-p:TargetFramework=net8.0");
        assert_eq!(task_dir(Path::new("/w"), ""), PathBuf::from("/w"));
        assert_eq!(
            task_dir(Path::new("/w"), "src/web/"),
            PathBuf::from("/w/src/web")
        );
    }
}
