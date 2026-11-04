//! Exclusions chosen by the user (issue #72): `.gitignore`-style patterns (`dist/`, `*.min.js`,
//! `**/generated/**`, a bare name for a file or folder anywhere), from the user's settings and
//! the workspace's `.baku/settings.json`, left out of the explorer, the search, the file index
//! ("Go to file") and the file watcher, on top of `.gitignore` and Baku's own exclusions.
//!
//! The UI gives the patterns of each root (`files_set_exclusions`); the engine keeps them here
//! so that the index and the watcher, which run on their own, read the same rules.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, OnceLock, RwLock};

use ignore::gitignore::{Gitignore, GitignoreBuilder};

/// Compiled patterns of one root.
#[derive(Clone)]
pub struct Exclusions {
    matcher: Arc<Gitignore>,
    patterns: Vec<String>,
}

impl Exclusions {
    /// Patterns relative to `root`; invalid ones are skipped (and logged).
    pub fn new(root: &Path, patterns: &[String]) -> Self {
        let mut builder = GitignoreBuilder::new(root);
        let mut kept = Vec::new();
        for pattern in patterns.iter().map(|p| p.trim()) {
            if pattern.is_empty() || pattern.starts_with('#') {
                continue;
            }
            match builder.add_line(None, pattern) {
                Ok(_) => kept.push(pattern.to_owned()),
                Err(e) => log::info!("exclusion {pattern} skipped: {e}"),
            }
        }
        let matcher = builder.build().unwrap_or_else(|_| Gitignore::empty());
        Self {
            matcher: Arc::new(matcher),
            patterns: kept,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.patterns.is_empty()
    }

    pub fn patterns(&self) -> &[String] {
        &self.patterns
    }

    /// Is `relative` (`/` separators, relative to the root) or one of its folders excluded?
    pub fn excludes(&self, relative: &str, is_dir: bool) -> bool {
        if self.patterns.is_empty() || relative.is_empty() {
            return false;
        }
        self.matcher
            .matched_path_or_any_parents(relative, is_dir)
            .is_ignore()
    }
}

fn registry() -> &'static RwLock<HashMap<String, Exclusions>> {
    static REGISTRY: OnceLock<RwLock<HashMap<String, Exclusions>>> = OnceLock::new();
    REGISTRY.get_or_init(RwLock::default)
}

fn key(root: &Path) -> String {
    root.to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_owned()
}

/// Sets the exclusions of a root; `true` when they changed.
pub fn set(root: &Path, patterns: &[String]) -> bool {
    let exclusions = Exclusions::new(root, patterns);
    let mut map = registry().write().unwrap_or_else(|e| e.into_inner());
    let key = key(root);
    if map.get(&key).map(Exclusions::patterns) == Some(exclusions.patterns()) {
        return false;
    }
    if exclusions.is_empty() {
        map.remove(&key);
    } else {
        map.insert(key, exclusions);
    }
    true
}

/// Exclusions of a root (none set: `None`).
pub fn of(root: &Path) -> Option<Exclusions> {
    registry()
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .get(&key(root))
        .cloned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_like_gitignore() {
        let root = Path::new("/w");
        let rules = Exclusions::new(
            root,
            &[
                "dist/".into(),
                "*.min.js".into(),
                "  ".into(),
                "# comment".into(),
                "docs/generated/**".into(),
                "secrets.json".into(),
            ],
        );
        assert_eq!(rules.patterns().len(), 4);
        assert!(rules.excludes("dist", true));
        assert!(rules.excludes("web/dist/main.js", false));
        assert!(!rules.excludes("dist", false));
        assert!(rules.excludes("src/app.min.js", false));
        assert!(rules.excludes("docs/generated/a/b.md", false));
        assert!(!rules.excludes("docs/guide.md", false));
        assert!(rules.excludes("config/secrets.json", false));
        assert!(!rules.excludes("src/app.js", false));
        assert!(!Exclusions::new(root, &[]).excludes("dist", true));
    }

    #[test]
    fn keeps_the_rules_of_each_root() {
        let root = Path::new("/tmp/baku-exclusions-test");
        assert!(set(root, &["out/".into()]));
        assert!(!set(root, &["out/".into()]));
        assert!(of(root).unwrap().excludes("out/a.txt", false));
        assert!(of(Path::new("/tmp/baku-exclusions-test/")).is_some());
        assert!(set(root, &[]));
        assert!(of(root).is_none());
    }
}
