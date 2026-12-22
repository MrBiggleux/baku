//! `dotnet new` for the solution editing (issue #34): the project templates installed with the
//! SDK (`dotnet new list --type project`, its table parsed), a new project created from one, and
//! `dotnet sln migrate` (`.sln` → `.slnx`, SDK 9.0.200 or newer; the workspace host does it for
//! older SDKs).

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;

use super::locate::{quiet, version_key};
use super::DotnetInstall;
use crate::{Error, ErrorCode};

/// A project template of `dotnet new`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTemplate {
    /// `Console App`.
    pub name: String,
    /// What `dotnet new` takes (`console`; the first of `webapp,razor`).
    pub short_name: String,
    /// `C#`, `F#`, `VB`, the default one first.
    pub languages: Vec<String>,
    /// `Common`, `Console`…
    pub tags: Vec<String>,
}

/// Parses the table of `dotnet new list`: column widths from the line of dashes under the
/// header, then one template per line. Anything else (title, blank lines) is skipped.
pub fn parse_template_list(text: &str) -> Vec<ProjectTemplate> {
    let lines: Vec<&str> = text.lines().collect();
    let Some(dashes) = lines.iter().position(|l| {
        let t = l.trim();
        !t.is_empty() && t.chars().all(|c| c == '-' || c == ' ') && t.contains("--")
    }) else {
        return Vec::new();
    };
    // Column ranges (in characters) of the dash groups.
    let mut columns = Vec::new();
    let mut start = None;
    for (i, c) in lines[dashes]
        .chars()
        .chain(std::iter::once(' '))
        .enumerate()
    {
        match (c, start) {
            ('-', None) => start = Some(i),
            (' ', Some(s)) => {
                columns.push(s);
                start = None;
            }
            _ => {}
        }
    }
    if columns.len() < 2 {
        return Vec::new();
    }
    let cell = |chars: &[char], index: usize| -> String {
        let from = columns[index].min(chars.len());
        let to = columns
            .get(index + 1)
            .copied()
            .unwrap_or(chars.len())
            .min(chars.len());
        chars[from..to].iter().collect::<String>().trim().to_owned()
    };
    lines[dashes + 1..]
        .iter()
        .filter(|l| !l.trim().is_empty())
        .filter_map(|line| {
            let chars: Vec<char> = line.chars().collect();
            let name = cell(&chars, 0);
            let short_name = cell(&chars, 1).split(',').next()?.trim().to_owned();
            if name.is_empty() || short_name.is_empty() {
                return None;
            }
            let mut languages: Vec<String> = Vec::new();
            if columns.len() > 2 {
                for language in cell(&chars, 2).split(',').map(str::trim) {
                    if let Some(default) =
                        language.strip_prefix('[').and_then(|l| l.strip_suffix(']'))
                    {
                        languages.insert(0, default.to_owned());
                    } else if !language.is_empty() {
                        languages.push(language.to_owned());
                    }
                }
            }
            let tags = if columns.len() > 3 {
                cell(&chars, 3)
                    .split('/')
                    .map(str::trim)
                    .filter(|t| !t.is_empty())
                    .map(str::to_owned)
                    .collect()
            } else {
                Vec::new()
            };
            Some(ProjectTemplate {
                name,
                short_name,
                languages,
                tags,
            })
        })
        .collect()
}

/// Runs `dotnet <args>` in `cwd`; its output, or `dotnet-command-failed` with what it printed.
fn run(dotnet: &DotnetInstall, cwd: &Path, args: &[&str]) -> Result<String, Error> {
    crate::trust::require(cwd)?;
    let output = quiet(&mut Command::new(&dotnet.executable))
        .args(args)
        .current_dir(cwd)
        .env("DOTNET_ROOT", &dotnet.root)
        .output()
        .map_err(|e| {
            Error::new(ErrorCode::DotnetSdkMissing)
                .subject(dotnet.executable.display().to_string())
                .detail(e)
        })?;
    let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    if output.status.success() {
        return Ok(stdout);
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    let detail = format!("{}\n{}", stdout.trim(), stderr.trim());
    Err(Error::new(ErrorCode::DotnetCommandFailed)
        .subject(format!(
            "dotnet {}",
            args.first().copied().unwrap_or_default()
        ))
        .detail(detail.trim()))
}

/// Project templates installed (`dotnet new list --type project`), by name.
pub fn list_templates(dotnet: &DotnetInstall, cwd: &Path) -> Result<Vec<ProjectTemplate>, Error> {
    let text = run(dotnet, cwd, &["new", "list", "--type", "project"])?;
    let mut templates = parse_template_list(&text);
    templates.sort_by_key(|t| t.name.to_lowercase());
    Ok(templates)
}

/// `dotnet new <template> -n <name> -o <directory> [--language <language>]` in `cwd`; returns the
/// project file created (`<directory>/<name>.*proj`).
pub fn new_project(
    dotnet: &DotnetInstall,
    cwd: &Path,
    template: &str,
    name: &str,
    directory: &Path,
    language: Option<&str>,
) -> Result<PathBuf, Error> {
    let output = directory.to_string_lossy().into_owned();
    let mut args = vec!["new", template, "-n", name, "-o", output.as_str()];
    if let Some(language) = language.filter(|l| !l.is_empty()) {
        args.extend(["--language", language]);
    }
    run(dotnet, cwd, &args)?;
    let folder = cwd.join(directory);
    let found = std::fs::read_dir(&folder)
        .map_err(Error::from)?
        .filter_map(Result::ok)
        .map(|e| e.path())
        .find(|p| {
            p.file_stem().is_some_and(|s| s == name)
                && p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.ends_with("proj"))
        });
    found.ok_or_else(|| {
        Error::new(ErrorCode::NotFound)
            .subject(folder.join(format!("{name}.csproj")).display().to_string())
    })
}

/// `dotnet sln migrate` exists from SDK 9.0.200 on.
pub fn cli_migrates(sdk_version: &str) -> bool {
    version_key(sdk_version) >= [9, 0, 200]
}

/// `dotnet sln <solution> migrate` in `cwd`: writes the `.slnx` next to the `.sln`.
pub fn migrate_with_cli(dotnet: &DotnetInstall, cwd: &Path, solution: &Path) -> Result<(), Error> {
    let path = solution.to_string_lossy().into_owned();
    run(dotnet, cwd, &["sln", path.as_str(), "migrate"]).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIST: &str = "These templates matched your input: --type='project'

Template Name                                 Short Name         Language    Tags                      
--------------------------------------------  -----------------  ----------  --------------------------
ASP.NET Core Web App (Razor Pages)            webapp,razor       [C#]        Web/MVC/Razor Pages       
Class Library                                 classlib           [C#],F#,VB  Common/Library            
xUnit Test Project                            xunit              [C#],F#,VB  Test/xUnit
";

    #[test]
    fn parses_the_table_of_dotnet_new_list() {
        let templates = parse_template_list(LIST);
        assert_eq!(templates.len(), 3);
        assert_eq!(
            templates[0],
            ProjectTemplate {
                name: "ASP.NET Core Web App (Razor Pages)".into(),
                short_name: "webapp".into(),
                languages: vec!["C#".into()],
                tags: vec!["Web".into(), "MVC".into(), "Razor Pages".into()],
            }
        );
        assert_eq!(templates[1].languages, ["C#", "F#", "VB"]);
        // The last line is shorter than the columns.
        assert_eq!(templates[2].short_name, "xunit");
        assert_eq!(templates[2].tags, ["Test", "xUnit"]);
        assert!(parse_template_list("No templates found.").is_empty());
    }

    #[test]
    fn knows_which_sdks_migrate_solutions() {
        assert!(!cli_migrates("8.0.133"));
        assert!(!cli_migrates("9.0.101"));
        assert!(cli_migrates("9.0.200"));
        assert!(cli_migrates("10.0.100-rc.2"));
    }
}
