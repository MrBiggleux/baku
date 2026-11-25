//! Git repository of a workspace, read from its files (no Git command): current branch (an
//! issue key in it is the Jira issue being worked on) and remotes (the GitHub repository of the
//! panel). History, branches and the rest are Gitsune's (ADR 0005).

use std::path::{Path, PathBuf};

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Remote {
    pub name: String,
    pub url: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    /// Checked-out branch; `None` when detached or not a repository.
    pub branch: Option<String>,
    pub remotes: Vec<Remote>,
    /// Workspace root relative to the repository root (`/` separators, `''`: the same folder):
    /// review comments are relative to the repository.
    pub prefix: String,
}

/// Folder that holds the `.git` of `start` or of one of its parents, and its Git directory
/// (`.git` itself, or the one a `gitdir:` file points to: worktrees, submodules).
fn find_git_dir(start: &Path) -> Option<(PathBuf, PathBuf)> {
    for dir in start.ancestors() {
        let dot_git = dir.join(".git");
        if dot_git.is_dir() {
            return Some((dir.to_path_buf(), dot_git));
        }
        if let Ok(text) = std::fs::read_to_string(&dot_git) {
            let target = text.trim().strip_prefix("gitdir:")?.trim();
            let path = dir.join(target);
            return Some((dir.to_path_buf(), path));
        }
    }
    None
}

/// Remotes of a Git configuration file (`[remote "origin"]` then `url = …`).
fn remotes(config: &str) -> Vec<Remote> {
    let mut out: Vec<Remote> = Vec::new();
    let mut current: Option<String> = None;
    for line in config.lines().map(str::trim) {
        if line.starts_with('[') {
            current = line
                .strip_prefix("[remote \"")
                .and_then(|rest| rest.strip_suffix("\"]"))
                .map(str::to_owned);
            continue;
        }
        let (Some(name), Some((key, value))) = (&current, line.split_once('=')) else {
            continue;
        };
        if key.trim() == "url" && !out.iter().any(|r| r.name == *name) {
            out.push(Remote {
                name: name.clone(),
                url: without_credentials(value.trim()),
            });
        }
    }
    // `origin` first: the repository of the panel.
    out.sort_by_key(|r| r.name != "origin");
    out
}

/// `https://user:token@host/…` → `https://host/…`: a token kept in a remote URL never reaches
/// the UI or the plugins (security audit 2026-11-07); `git@host:…` (SSH) is left as it is.
fn without_credentials(url: &str) -> String {
    let Some((scheme, rest)) = url.split_once("://") else {
        return url.to_owned();
    };
    let authority_end = rest.find('/').unwrap_or(rest.len());
    match rest[..authority_end].rsplit_once('@') {
        Some((_, host)) => format!("{scheme}://{host}{}", &rest[authority_end..]),
        None => url.to_owned(),
    }
}

/// Branch, remotes and place of a workspace in its repository; empty outside a repository.
pub fn read(root: &Path) -> RepoInfo {
    let Some((top, git_dir)) = find_git_dir(root) else {
        return RepoInfo::default();
    };
    let head = std::fs::read_to_string(git_dir.join("HEAD")).unwrap_or_default();
    let branch = head
        .trim()
        .strip_prefix("ref: refs/heads/")
        .map(str::to_owned);
    // A worktree keeps its configuration in the common directory.
    let common = std::fs::read_to_string(git_dir.join("commondir"))
        .map(|c| git_dir.join(c.trim()))
        .unwrap_or_else(|_| git_dir.clone());
    let config = std::fs::read_to_string(common.join("config")).unwrap_or_default();
    let prefix = root
        .strip_prefix(&top)
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default();
    RepoInfo {
        branch,
        remotes: remotes(&config),
        prefix,
    }
}

/// Branch and remotes of the repository of a workspace (folder of what was opened).
#[tauri::command]
pub async fn git_repo_info(root: String) -> Result<RepoInfo, baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || read(Path::new(&root)))
        .await
        .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remote_urls_lose_their_credentials() {
        assert_eq!(
            without_credentials("https://bot:ghp_x@github.com/o/r.git"),
            "https://github.com/o/r.git"
        );
        assert_eq!(
            without_credentials("git@github.com:o/r.git"),
            "git@github.com:o/r.git"
        );
        assert_eq!(
            without_credentials("https://github.com/o/r"),
            "https://github.com/o/r"
        );
    }

    #[test]
    fn reads_branch_remotes_and_prefix() {
        let dir = tempfile::tempdir().unwrap();
        let git = dir.path().join(".git");
        std::fs::create_dir_all(&git).unwrap();
        std::fs::write(
            git.join("HEAD"),
            "ref: refs/heads/feature/SHOP-142-paging\n",
        )
        .unwrap();
        std::fs::write(
            git.join("config"),
            "[core]\n\tbare = false\n[remote \"upstream\"]\n\turl = git@github.com:contoso/shop.git\n\
             [remote \"origin\"]\n\turl = https://github.com/me/shop.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n",
        )
        .unwrap();
        let api = dir.path().join("src/Api");
        std::fs::create_dir_all(&api).unwrap();
        let info = read(&api);
        assert_eq!(info.branch.as_deref(), Some("feature/SHOP-142-paging"));
        assert_eq!(info.remotes[0].url, "https://github.com/me/shop.git");
        assert_eq!(info.remotes[1].name, "upstream");
        assert_eq!(info.prefix, "src/Api");
        assert_eq!(read(dir.path()).prefix, "");
    }

    #[test]
    fn worktree_and_detached_head() {
        let dir = tempfile::tempdir().unwrap();
        let main = dir.path().join("main/.git");
        let wt = main.join("worktrees/wt");
        std::fs::create_dir_all(&wt).unwrap();
        std::fs::write(
            main.join("config"),
            "[remote \"origin\"]\nurl = https://x/y.git\n",
        )
        .unwrap();
        std::fs::write(
            wt.join("HEAD"),
            "0123456789abcdef0123456789abcdef01234567\n",
        )
        .unwrap();
        std::fs::write(wt.join("commondir"), "../..\n").unwrap();
        let checkout = dir.path().join("wt");
        std::fs::create_dir_all(&checkout).unwrap();
        std::fs::write(checkout.join(".git"), format!("gitdir: {}\n", wt.display())).unwrap();
        let info = read(&checkout);
        assert_eq!(info.branch, None);
        assert_eq!(
            info.remotes,
            [Remote {
                name: "origin".into(),
                url: "https://x/y.git".into()
            }]
        );
        let outside = tempfile::tempdir().unwrap();
        assert_eq!(read(outside.path()), RepoInfo::default());
    }
}
