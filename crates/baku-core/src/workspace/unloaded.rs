//! Unloaded projects of a workspace (issue #73): "Unload project" in the explorer keeps a list in
//! `.baku/projects.json` (never in the solution, which other IDEs share), written by the UI.
//! A build of the solution leaves them out through a solution filter (`.slnf`) and the C#
//! language server opens the other projects only.

use std::path::{Path, PathBuf};

use serde::Deserialize;

use super::{normalize_path, open, SolutionNode};

/// The file, relative to the workspace root.
pub const UNLOADED_FILE: &str = ".baku/projects.json";

#[derive(Deserialize)]
struct ProjectsFile {
    #[serde(default)]
    unloaded: Vec<String>,
}

/// Unloaded projects of a workspace root, relative to it with `/` separators (none when the
/// file is missing or unreadable).
pub fn unloaded(root: &Path) -> Vec<String> {
    std::fs::read_to_string(root.join(UNLOADED_FILE))
        .ok()
        .and_then(|text| serde_json::from_str::<ProjectsFile>(&text).ok())
        .map(|file| file.unloaded.iter().map(|p| normalize_path(p)).collect())
        .unwrap_or_default()
}

/// Projects of a solution that stay loaded (paths relative to its folder, `/` separators), or
/// `None` when none is unloaded (or the file is not a solution).
pub fn loaded_projects(solution: &Path) -> Option<Vec<String>> {
    let extension = solution.extension()?.to_string_lossy().to_ascii_lowercase();
    if extension != "sln" && extension != "slnx" {
        return None;
    }
    let root = solution.parent()?;
    let unloaded = unloaded(root);
    if unloaded.is_empty() {
        return None;
    }
    let workspace = open(solution).ok()?;
    let projects = workspace
        .solution
        .projects()
        .into_iter()
        .filter_map(|node| match node {
            SolutionNode::Project { path, .. } => Some(path.clone()),
            _ => None,
        })
        .collect::<Vec<_>>();
    Some(keep_loaded(projects, &unloaded))
}

/// `projects` without the unloaded ones (paths compared without case, as Windows does).
pub fn keep_loaded(projects: Vec<String>, unloaded: &[String]) -> Vec<String> {
    projects
        .into_iter()
        .filter(|p| !unloaded.iter().any(|u| u.eq_ignore_ascii_case(p)))
        .collect()
}

/// Content of a solution filter (`.slnf`) of `solution` (absolute) with these projects
/// (relative to its folder): MSBuild and `dotnet build` build only them.
pub fn solution_filter(solution: &Path, projects: &[String]) -> String {
    let projects: Vec<String> = projects.iter().map(|p| p.replace('/', "\\")).collect();
    serde_json::json!({
        "solution": { "path": solution.to_string_lossy(), "projects": projects },
    })
    .to_string()
}

/// Writes the solution filter of a solution with unloaded projects into `dir` (Baku's cache)
/// and returns its path; `None` when every project is loaded.
pub fn write_filter(solution: &Path, dir: &Path) -> Result<Option<PathBuf>, crate::Error> {
    let Some(projects) = loaded_projects(solution) else {
        return Ok(None);
    };
    std::fs::create_dir_all(dir).map_err(crate::Error::from)?;
    let stem = solution
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "solution".into());
    // One file per solution: the hash of its path keeps two solutions of one name apart.
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in solution.to_string_lossy().bytes() {
        hash = (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
    }
    let path = dir.join(format!("{stem}-{hash:016x}.slnf"));
    std::fs::write(&path, solution_filter(solution, &projects))
        .map_err(|e| crate::Error::from(e).subject(path.display().to_string()))?;
    Ok(Some(path))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SLN: &str = r#"
Microsoft Visual Studio Solution File, Format Version 12.00
Project("{9A19103F-16F7-4668-BE54-9A1E7A4F7556}") = "Api", "src\Api\Api.csproj", "{11111111-1111-1111-1111-111111111111}"
EndProject
Project("{9A19103F-16F7-4668-BE54-9A1E7A4F7556}") = "Legacy", "src\Legacy\Legacy.csproj", "{22222222-2222-2222-2222-222222222222}"
EndProject
"#;

    #[test]
    fn leaves_the_unloaded_projects_out_of_the_build() {
        let dir = tempfile::tempdir().unwrap();
        let solution = dir.path().join("Shop.sln");
        std::fs::write(&solution, SLN).unwrap();
        // Nothing unloaded: the solution itself is built.
        assert_eq!(loaded_projects(&solution), None);
        std::fs::create_dir_all(dir.path().join(".baku")).unwrap();
        std::fs::write(
            dir.path().join(UNLOADED_FILE),
            r#"{ "version": 1, "unloaded": ["src\\legacy\\Legacy.csproj"] }"#,
        )
        .unwrap();
        assert_eq!(unloaded(dir.path()), ["src/legacy/Legacy.csproj"]);
        assert_eq!(
            loaded_projects(&solution),
            Some(vec!["src/Api/Api.csproj".to_owned()])
        );
        let cache = dir.path().join("cache");
        let filter = write_filter(&solution, &cache).unwrap().unwrap();
        let json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&filter).unwrap()).unwrap();
        assert_eq!(
            json["solution"]["projects"],
            serde_json::json!(["src\\Api\\Api.csproj"])
        );
        assert_eq!(
            json["solution"]["path"],
            solution.to_string_lossy().as_ref()
        );
        // A project file is never filtered.
        assert_eq!(
            loaded_projects(&dir.path().join("src/Api/Api.csproj")),
            None
        );
    }
}
