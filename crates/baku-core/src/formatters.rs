//! The project's own formatters (issue #72), beside the language servers' formatting:
//!
//! - **Prettier**: the workspace's own, never downloaded. `find_prettier` looks for
//!   `node_modules/prettier` from the file's folder up to the root (a monorepo installs it at
//!   its top) and runs its `bin` with the system Node.js: `prettier --stdin-filepath <file>`,
//!   in the folder that holds that `node_modules`, so that Prettier finds the `.prettierrc`
//!   (and the other configurations) of the file and the `.prettierignore` of the project (an
//!   ignored file comes back unchanged);
//! - **`dotnet format`**: the SDK's, on one file through `--include`. It formats files on disk:
//!   the text is written to the file, `dotnet format whitespace <folder> --folder` (and
//!   `dotnet format style <project>` when asked) runs on it, the result is read and the file
//!   is put back as it was, so that formatting never saves by itself (the save path writes the
//!   result afterwards).

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;

use crate::dotnet::quiet;
use crate::{Error, ErrorCode};

/// Files whose presence means "this project is formatted with Prettier".
const PRETTIER_CONFIGS: &[&str] = &[
    ".prettierrc",
    ".prettierrc.json",
    ".prettierrc.json5",
    ".prettierrc.yaml",
    ".prettierrc.yml",
    ".prettierrc.toml",
    ".prettierrc.js",
    ".prettierrc.cjs",
    ".prettierrc.mjs",
    ".prettierrc.ts",
    "prettier.config.js",
    "prettier.config.cjs",
    "prettier.config.mjs",
    "prettier.config.ts",
];

/// What a file can be formatted with (`format_detect`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormatterInfo {
    /// The workspace has Prettier installed for this file.
    pub prettier: bool,
    /// A Prettier configuration applies to it (`.prettierrc`, `prettier` in `package.json`…).
    pub prettier_config: bool,
}

/// Folders from the file's up to `root` (both included), nearest first.
fn folders<'a>(root: &'a Path, file: &'a Path) -> impl Iterator<Item = &'a Path> {
    file.ancestors()
        .skip(1)
        .take_while(move |dir| dir.starts_with(root))
}

/// Script of the workspace's Prettier for `file` (`node_modules/prettier/bin/prettier.cjs`)
/// and the folder that holds that `node_modules`.
pub fn find_prettier(root: &Path, file: &Path) -> Option<(PathBuf, PathBuf)> {
    folders(root, file).find_map(|dir| {
        let package = dir.join("node_modules").join("prettier");
        let text = std::fs::read_to_string(package.join("package.json")).ok()?;
        let json: Value = serde_json::from_str(&text).ok()?;
        let bin = match json.get("bin")? {
            Value::String(bin) => bin.clone(),
            Value::Object(bins) => bins.get("prettier")?.as_str()?.to_owned(),
            _ => return None,
        };
        let script = package.join(bin.trim_start_matches("./"));
        script.is_file().then(|| (script, dir.to_owned()))
    })
}

/// A Prettier configuration applies to `file`: a configuration file in one of its folders up
/// to `root`, or a `prettier` key in a `package.json`.
pub fn has_prettier_config(root: &Path, file: &Path) -> bool {
    folders(root, file).any(|dir| {
        PRETTIER_CONFIGS.iter().any(|name| dir.join(name).is_file())
            || std::fs::read_to_string(dir.join("package.json"))
                .ok()
                .and_then(|text| serde_json::from_str::<Value>(&text).ok())
                .is_some_and(|json| json.get("prettier").is_some())
    })
}

pub fn detect(root: &Path, file: &Path) -> FormatterInfo {
    FormatterInfo {
        prettier: find_prettier(root, file).is_some(),
        prettier_config: has_prettier_config(root, file),
    }
}

/// Runs a command with `input` on stdin; its stdout, or `format-failed` with what it printed
/// (`name` as subject). Killed after `timeout`.
fn run(mut command: Command, name: &str, input: &str, timeout: Duration) -> Result<String, Error> {
    let failed = |detail: &dyn std::fmt::Display| {
        Error::new(ErrorCode::FormatFailed)
            .subject(name)
            .detail(detail)
    };
    quiet(&mut command)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|e| failed(&e))?;
    let (mut stdout, mut stderr) = (child.stdout.take(), child.stderr.take());
    let out = std::thread::spawn(move || {
        let mut text = String::new();
        stdout.as_mut().map(|s| s.read_to_string(&mut text));
        text
    });
    let err = std::thread::spawn(move || {
        let mut text = String::new();
        stderr.as_mut().map(|s| s.read_to_string(&mut text));
        text
    });
    if let Some(mut stdin) = child.stdin.take() {
        let input = input.to_owned();
        std::thread::spawn(move || {
            let _ = stdin.write_all(input.as_bytes());
        });
    }
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(Error::new(ErrorCode::Timeout).subject(name));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(20)),
            Err(e) => return Err(failed(&e)),
        }
    };
    let out = out.join().unwrap_or_default();
    let err = err.join().unwrap_or_default();
    if !status.success() {
        let message = if err.trim().is_empty() { &out } else { &err };
        let lines: Vec<&str> = message.lines().take(20).collect();
        return Err(failed(&lines.join("\n")));
    }
    Ok(out)
}

/// `text` formatted by the workspace's Prettier as the file `file` (absolute) of `root`;
/// `None` when the workspace has no Prettier for it.
pub fn prettier(
    node: &Path,
    root: &Path,
    file: &Path,
    text: &str,
    timeout: Duration,
) -> Result<Option<String>, Error> {
    let Some((script, cwd)) = find_prettier(root, file) else {
        return Ok(None);
    };
    // Prettier, its configuration and its plugins are the repository's.
    crate::trust::require(root)?;
    let mut command = Command::new(node);
    command
        .arg(script)
        .arg("--stdin-filepath")
        .arg(file)
        .current_dir(cwd);
    run(command, "Prettier", text, timeout).map(Some)
}

/// Nearest project file (`.csproj`, `.vbproj`, `.fsproj`) of `file`, up to `root`.
pub fn project_of(root: &Path, file: &Path) -> Option<PathBuf> {
    folders(root, file).find_map(|dir| {
        let mut projects: Vec<PathBuf> = std::fs::read_dir(dir)
            .ok()?
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.extension()
                    .is_some_and(|e| e == "csproj" || e == "vbproj" || e == "fsproj")
            })
            .collect();
        projects.sort();
        projects.into_iter().next()
    })
}

/// `text` formatted by `dotnet format` as the file `relative` of `root`: `whitespace` always,
/// then `style` (code style preferences of `.editorconfig`, needs the project) when asked.
pub fn dotnet_format(
    dotnet: &Path,
    root: &Path,
    relative: &str,
    text: &str,
    style: bool,
    timeout: Duration,
) -> Result<String, Error> {
    crate::trust::require(root)?;
    let path = crate::files::existing(root, relative)?;
    let original = std::fs::read(&path)?;
    let folder = path.parent().unwrap_or(root).to_owned();
    let name = path.file_name().unwrap_or_default().to_owned();
    let result: Result<String, Error> = (|| {
        crate::files::write_text_as(root, relative, text, None)?;
        let started = Instant::now();
        let mut whitespace = Command::new(dotnet);
        whitespace
            .args(["format", "whitespace"])
            .arg(&folder)
            .arg("--folder")
            .arg("--include")
            .arg(&name)
            .current_dir(&folder);
        run(whitespace, "dotnet format", "", timeout)?;
        if style {
            let project = project_of(root, &path)
                .ok_or_else(|| Error::new(ErrorCode::FormatFailed).subject("dotnet format"))?;
            let mut command = Command::new(dotnet);
            command
                .args(["format", "style"])
                .arg(&project)
                .arg("--include")
                .arg(&path)
                .current_dir(&folder);
            run(
                command,
                "dotnet format",
                "",
                timeout.saturating_sub(started.elapsed()),
            )?;
        }
        Ok(crate::files::read_text(root, relative)?.text)
    })();
    // The file as it was: the save writes the result itself.
    let restored = std::fs::write(&path, &original);
    let text = result?;
    restored?;
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_prettier_of_the_workspace_and_its_configuration() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let file = root.join("web/src/app.ts");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        assert_eq!(detect(root, &file), FormatterInfo::default());

        let package = root.join("node_modules/prettier");
        std::fs::create_dir_all(package.join("bin")).unwrap();
        std::fs::write(package.join("bin/prettier.cjs"), "").unwrap();
        std::fs::write(
            package.join("package.json"),
            r#"{ "bin": "./bin/prettier.cjs" }"#,
        )
        .unwrap();
        let (script, cwd) = find_prettier(root, &file).unwrap();
        assert_eq!(script, package.join("bin/prettier.cjs"));
        assert_eq!(cwd, root);
        assert!(!has_prettier_config(root, &file));

        std::fs::write(root.join("web/package.json"), r#"{ "prettier": {} }"#).unwrap();
        assert!(has_prettier_config(root, &file));
        std::fs::remove_file(root.join("web/package.json")).unwrap();
        std::fs::write(root.join("web/src/.prettierrc"), "{}").unwrap();
        assert!(detect(root, &file).prettier_config);
        // Never above the root.
        assert!(find_prettier(&root.join("web"), &file).is_none());
    }

    #[test]
    fn finds_the_project_of_a_file() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        std::fs::create_dir_all(root.join("src/Api/Models")).unwrap();
        std::fs::write(root.join("src/Api/Api.csproj"), "<Project />").unwrap();
        assert_eq!(
            project_of(root, &root.join("src/Api/Models/User.cs")),
            Some(root.join("src/Api/Api.csproj"))
        );
        assert_eq!(project_of(root, &root.join("Other.cs")), None);
    }

    /// The workspace's Prettier for real: `BAKU_PRETTIER_MODULES=<a node_modules with
    /// prettier> cargo test -p baku-core -- --ignored formats_with_prettier` (Unix).
    #[cfg(unix)]
    #[test]
    #[ignore = "needs a node_modules with Prettier (BAKU_PRETTIER_MODULES) and Node.js"]
    fn formats_with_prettier() {
        let modules = std::env::var("BAKU_PRETTIER_MODULES").expect("BAKU_PRETTIER_MODULES");
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        std::os::unix::fs::symlink(modules, root.join("node_modules")).unwrap();
        std::fs::create_dir(root.join("src")).unwrap();
        std::fs::write(root.join("src/.prettierrc"), r#"{ "singleQuote": true }"#).unwrap();
        let node = crate::node::locate("14").unwrap().executable;
        let file = root.join("src/a.ts");
        let timeout = Duration::from_secs(60);
        let out = prettier(&node, root, &file, "const a = \"x\"", timeout).unwrap();
        assert_eq!(out.as_deref(), Some("const a = 'x';\n"));
        // A syntax error is reported; an ignored file comes back unchanged.
        let error = prettier(&node, root, &file, "const a = (", timeout).unwrap_err();
        assert_eq!(error.code, ErrorCode::FormatFailed);
        std::fs::write(root.join(".prettierignore"), "src/a.ts\n").unwrap();
        let out = prettier(&node, root, &file, "const a = \"x\"", timeout).unwrap();
        assert_eq!(out.as_deref(), Some("const a = \"x\""));
    }

    /// `dotnet format` for real (an installed .NET SDK):
    /// `cargo test -p baku-core -- --ignored formats_with_dotnet_format`.
    #[test]
    #[ignore = "needs the .NET SDK"]
    fn formats_with_dotnet_format() {
        let dotnet = crate::dotnet::locate().expect("dotnet").executable;
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        std::fs::write(
            root.join(".editorconfig"),
            "root = true\n[*.cs]\nindent_style = space\nindent_size = 4\n",
        )
        .unwrap();
        std::fs::write(root.join("B.cs"), "// on disk\n").unwrap();
        let text = "namespace A\n{\nclass B\n{\n        void C()   {  }\n}\n}\n";
        let out =
            dotnet_format(&dotnet, root, "B.cs", text, false, Duration::from_secs(120)).unwrap();
        assert!(out.contains("    class B\n"), "{out}");
        assert!(out.contains("        void C() { }"), "{out}");
        // The file on disk is untouched.
        assert_eq!(
            std::fs::read_to_string(root.join("B.cs")).unwrap(),
            "// on disk\n"
        );
    }
}
