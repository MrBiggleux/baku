//! Disk cache of MSBuild evaluations: reopening a solution shows its dependencies without
//! starting the host. One JSON file per project and evaluation settings; an entry is valid
//! while the files that can change the evaluation keep their modification times:
//! - the project file;
//! - `Directory.Build.props` / `.targets`, `Directory.Packages.props` and `global.json` in the
//!   project's directory and every parent (created, changed or deleted);
//! - the imports reported by the host (`Directory.Build.props`, `obj/*.nuget.g.props`…);
//! - the SDK folder of the `dotnet` installation (an SDK installed or removed).
//!
//! A first, simple version (spec review §1.2 asks for content hashes): modification times are
//! cheap to read for hundreds of projects, and a false hit needs a file changed without its
//! time changing.

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

use super::EvaluatedProject;

/// Files looked for in every parent directory of a project.
const DIRECTORY_FILES: [&str; 4] = [
    "Directory.Build.props",
    "Directory.Build.targets",
    "Directory.Packages.props",
    "global.json",
];

/// Format of the entries; bump it when `EvaluatedProject` changes meaning.
/// 4: `projectTypeGuids` (legacy web applications among the startup projects, issue #67).
/// 5: assembly and COM references (issue #65); both 4s existed apart, hence a fresh number.
const FORMAT: u32 = 5;

/// What an evaluation depends on besides files.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EvaluationKey<'a> {
    /// Absolute path of the project file.
    pub project: &'a Path,
    pub solution: Option<&'a Path>,
    pub configuration: Option<&'a str>,
    pub target_framework: Option<&'a str>,
}

impl EvaluationKey<'_> {
    fn text(&self) -> String {
        format!(
            "{}|{}|{}|{}",
            self.project.display(),
            self.solution
                .map(|s| s.display().to_string())
                .unwrap_or_default(),
            self.configuration.unwrap_or_default(),
            self.target_framework.unwrap_or_default()
        )
    }
}

/// Modification time of a file in nanoseconds, `None` when it does not exist.
type Stamp = (String, Option<u128>);

#[derive(Serialize, Deserialize)]
struct Entry {
    format: u32,
    key: String,
    stamps: Vec<Stamp>,
    project: EvaluatedProject,
}

pub struct EvaluationCache {
    dir: PathBuf,
    /// Folder whose time changes when an SDK is installed (`<dotnet>/sdk`), if known.
    sdk_dir: Option<PathBuf>,
}

/// FNV-1a: a stable file name for a key (the standard hasher may change between Rust versions).
fn fnv1a(text: &str) -> u64 {
    text.bytes().fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    })
}

fn stamp(path: &Path) -> Stamp {
    let time = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos());
    (path.display().to_string(), time)
}

impl EvaluationCache {
    pub fn new(dir: impl Into<PathBuf>, sdk_dir: Option<PathBuf>) -> Self {
        Self {
            dir: dir.into(),
            sdk_dir,
        }
    }

    fn file(&self, key: &str) -> PathBuf {
        self.dir.join(format!("{:016x}.json", fnv1a(key)))
    }

    /// Current stamps of what the evaluation of `project` depends on.
    fn stamps(&self, project: &Path, imports: &[String]) -> Vec<Stamp> {
        let mut paths = vec![project.to_owned()];
        let mut dir = project.parent();
        while let Some(current) = dir {
            paths.extend(DIRECTORY_FILES.iter().map(|name| current.join(name)));
            dir = current.parent();
        }
        paths.extend(imports.iter().map(PathBuf::from));
        paths.extend(self.sdk_dir.clone());
        paths.sort();
        paths.dedup();
        paths.iter().map(|p| stamp(p)).collect()
    }

    /// The cached evaluation, if still valid (`path` set to the requested one, `cached` true).
    pub fn get(&self, key: &EvaluationKey, requested: &str) -> Option<EvaluatedProject> {
        let text = key.text();
        let bytes = std::fs::read(self.file(&text)).ok()?;
        let entry: Entry = serde_json::from_slice(&bytes).ok()?;
        if entry.format != FORMAT || entry.key != text {
            return None;
        }
        if entry.stamps != self.stamps(key.project, &entry.project.imports) {
            return None;
        }
        let mut project = entry.project;
        project.path = requested.to_owned();
        project.cached = true;
        Some(project)
    }

    /// Records an evaluation (best effort: a cache that cannot be written is only slower).
    pub fn put(&self, key: &EvaluationKey, project: &EvaluatedProject) {
        // A failed evaluation (restore not run yet, SDK missing…) is not kept: it reports no
        // imports, so nothing would invalidate it once the cause is fixed.
        if project.error.is_some() {
            return;
        }
        let text = key.text();
        let entry = Entry {
            format: FORMAT,
            stamps: self.stamps(key.project, &project.imports),
            key: text.clone(),
            project: EvaluatedProject {
                cached: false,
                ..project.clone()
            },
        };
        let Ok(bytes) = serde_json::to_vec(&entry) else {
            return;
        };
        if std::fs::create_dir_all(&self.dir).is_err() {
            return;
        }
        // Written aside then renamed: a reader never sees half an entry.
        let file = self.file(&text);
        let temporary = file.with_extension(format!("{}.tmp", std::process::id()));
        if std::fs::write(&temporary, bytes).is_ok() && std::fs::rename(&temporary, &file).is_err()
        {
            let _ = std::fs::remove_file(&temporary);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime};

    fn touch(path: &Path, content: &str) {
        std::fs::write(path, content).unwrap();
        // Coarse file systems: make sure the time differs from the previous write.
        let later = SystemTime::now() + Duration::from_secs(5);
        std::fs::File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(later)
            .unwrap();
    }

    #[test]
    fn hits_until_the_project_or_a_directory_file_changes() {
        let work = tempfile::tempdir().unwrap();
        let cache = EvaluationCache::new(work.path().join("cache"), None);
        let dir = work.path().join("repo/src/App");
        std::fs::create_dir_all(&dir).unwrap();
        let project = dir.join("App.csproj");
        std::fs::write(&project, "<Project />").unwrap();
        let key = EvaluationKey {
            project: &project,
            solution: None,
            configuration: Some("Debug"),
            target_framework: None,
        };
        let evaluated = EvaluatedProject {
            path: "src/App/App.csproj".into(),
            target_frameworks: vec!["net9.0".into()],
            ..Default::default()
        };
        assert!(cache.get(&key, "x").is_none());
        cache.put(&key, &evaluated);
        let hit = cache.get(&key, "other/App.csproj").unwrap();
        assert!(hit.cached);
        assert_eq!(hit.path, "other/App.csproj");
        assert_eq!(hit.target_frameworks, vec!["net9.0"]);

        // Another configuration is another entry.
        let release = EvaluationKey {
            configuration: Some("Release"),
            ..key.clone()
        };
        assert!(cache.get(&release, "x").is_none());

        // A Directory.Build.props created in a parent invalidates it.
        touch(
            &work.path().join("repo/Directory.Build.props"),
            "<Project />",
        );
        assert!(cache.get(&key, "x").is_none());
        cache.put(&key, &evaluated);
        assert!(cache.get(&key, "x").is_some());
        touch(&project, "<Project Sdk=\"Microsoft.NET.Sdk\" />");
        assert!(cache.get(&key, "x").is_none());
    }

    #[test]
    fn never_keeps_a_failed_evaluation() {
        let work = tempfile::tempdir().unwrap();
        let cache = EvaluationCache::new(work.path().join("cache"), None);
        let project = work.path().join("App.csproj");
        std::fs::write(&project, "<Project />").unwrap();
        let key = EvaluationKey {
            project: &project,
            solution: None,
            configuration: None,
            target_framework: None,
        };
        let failed = EvaluatedProject {
            path: "App.csproj".into(),
            error: Some("project.assets.json not found".into()),
            ..Default::default()
        };
        cache.put(&key, &failed);
        assert!(cache.get(&key, "App.csproj").is_none());
    }

    #[test]
    fn watches_the_reported_imports() {
        let work = tempfile::tempdir().unwrap();
        let cache = EvaluationCache::new(work.path().join("cache"), None);
        let project = work.path().join("App.csproj");
        let shared = work.path().join("shared.props");
        std::fs::write(&project, "<Project />").unwrap();
        std::fs::write(&shared, "<Project />").unwrap();
        let key = EvaluationKey {
            project: &project,
            solution: None,
            configuration: None,
            target_framework: None,
        };
        let evaluated = EvaluatedProject {
            imports: vec![shared.display().to_string()],
            ..Default::default()
        };
        cache.put(&key, &evaluated);
        assert!(cache.get(&key, "App.csproj").is_some());
        touch(&shared, "<Project><PropertyGroup /></Project>");
        assert!(cache.get(&key, "App.csproj").is_none());
    }
}
