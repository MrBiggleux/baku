//! Build outputs of a workspace's .NET projects, for the assembly explorer (ADR 0015, P2-M8):
//! `<project folder>/bin/<configuration>/<framework>/<project name>.dll` (SDK-style projects)
//! or `bin/<configuration>/<project name>.dll|.exe` (.NET Framework projects), the most recent
//! one per project. No MSBuild evaluation: a project whose `AssemblyName` differs from its file
//! name is not found (the user opens its assembly by hand).

use std::path::{Path, PathBuf};
use std::time::SystemTime;

const EXTENSIONS: [&str; 2] = ["dll", "exe"];

/// The newest build output of each project (`projects`: paths relative to `root`).
pub fn project_outputs(root: &Path, projects: &[String]) -> Vec<PathBuf> {
    let mut outputs = Vec::new();
    for project in projects {
        let path = root.join(project);
        let (Some(dir), Some(stem)) = (path.parent(), path.file_stem()) else {
            continue;
        };
        let stem = stem.to_string_lossy();
        if let Some(found) = newest_output(&dir.join("bin"), &stem) {
            outputs.push(found);
        }
    }
    outputs
}

fn newest_output(bin: &Path, stem: &str) -> Option<PathBuf> {
    let mut best: Option<(SystemTime, PathBuf)> = None;
    let mut consider = |folder: &Path| {
        for extension in EXTENSIONS {
            let candidate = folder.join(format!("{stem}.{extension}"));
            let Ok(modified) = candidate.metadata().and_then(|m| m.modified()) else {
                continue;
            };
            // A framework-dependent app has both `X.dll` and an apphost `X.exe`: the `.dll`
            // (the first extension) is the assembly.
            if best.as_ref().is_none_or(|(time, _)| modified > *time) {
                best = Some((modified, candidate));
            }
            break;
        }
    };
    for configuration in subfolders(bin) {
        consider(&configuration);
        for framework in subfolders(&configuration) {
            consider(&framework);
        }
    }
    best.map(|(_, path)| path)
}

fn subfolders(dir: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
                .map(|e| e.path())
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(path: &Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"MZ").unwrap();
    }

    #[test]
    fn finds_the_newest_output_of_each_project() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        touch(&root.join("src/Shop.Api/bin/Release/net8.0/Shop.Api.dll"));
        std::thread::sleep(std::time::Duration::from_millis(20));
        let debug = root.join("src/Shop.Api/bin/Debug/net8.0/Shop.Api.dll");
        touch(&debug);
        touch(&root.join("src/Shop.Api/bin/Debug/net8.0/Shop.Api.exe"));
        let legacy = root.join("src/Legacy/bin/Debug/Legacy.exe");
        touch(&legacy);
        let projects = [
            "src/Shop.Api/Shop.Api.csproj".to_owned(),
            "src/Legacy/Legacy.csproj".to_owned(),
            "src/NeverBuilt/NeverBuilt.csproj".to_owned(),
        ];
        assert_eq!(project_outputs(root, &projects), vec![debug, legacy]);
    }
}
