//! Blame of a document (current line annotation, blame view): the commit of each line of the
//! editor's text, the lines not committed yet having none.
//!
//! From Gitsune 38b947e (`crates/gitsune-core/src/blame.rs`: `blame`, `MAX_BYTES`, `MAX_LINES`);
//! differences: English, Baku's errors, the text of the editor (saved or not) instead of the
//! working tree file, no revision (always HEAD and the text), the lines' text not returned (the
//! editor has it), commits summarised for the annotation (author, time, summary).

use std::collections::HashSet;
use std::path::Path;

use git2::{BlameOptions, Oid};
use serde::Serialize;

use super::{git_error, head_blob, with_committed_eol, with_repo, Repo};
use crate::Error;

/// Beyond, no blame (a generated or data file): too long to compute and to show.
pub const MAX_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_LINES: usize = 100_000;

/// Lines that come from the same commit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameHunk {
    /// `None`: lines not committed yet.
    pub commit: Option<String>,
    /// First line (1-based) in the text.
    pub start: usize,
    pub lines: usize,
    /// Path and first line in that commit (the file may have been renamed since).
    pub orig_path: String,
    pub orig_start: usize,
}

/// A commit of the blame.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameCommit {
    pub id: String,
    pub author: String,
    pub email: String,
    /// Author time, in seconds since the Unix epoch.
    pub time: i64,
    /// First line of the message.
    pub summary: String,
}

/// Blame of a document.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileBlame {
    pub hunks: Vec<BlameHunk>,
    /// Commits of the hunks, once each.
    pub commits: Vec<BlameCommit>,
    /// Not computed: binary, too large, outside a repository or ignored.
    pub unavailable: bool,
}

/// Blame of the document `path` (relative to the workspace root) whose text is `content`.
pub fn blame(root: &Path, path: &str, content: &str) -> Result<FileBlame, Error> {
    let unavailable = FileBlame {
        unavailable: true,
        ..FileBlame::default()
    };
    if content.len() > MAX_BYTES || content.as_bytes().iter().take(8000).any(|b| *b == 0) {
        return Ok(unavailable);
    }
    let line_count = content.lines().count();
    if line_count > MAX_LINES {
        return Ok(unavailable);
    }
    Ok(with_repo(root, |repo| blame_of(repo, path, content, line_count))?.unwrap_or(unavailable))
}

fn blame_of(repo: &Repo, path: &str, content: &str, line_count: usize) -> Result<FileBlame, Error> {
    let r = &repo.repo;
    let repo_path = repo.repo_path(path);
    let mut out = FileBlame::default();
    let mut options = BlameOptions::new();
    // A file never committed (new, or a repository without commits): everything is to come,
    // unless it is ignored (asked only then: it reads the index).
    let file_blame = match r.blame_file(Path::new(&repo_path), Some(&mut options)) {
        Ok(blame) => blame,
        Err(_)
            if r.status_should_ignore(Path::new(&repo_path))
                .unwrap_or(false) =>
        {
            out.unavailable = true;
            return Ok(out);
        }
        Err(_) => {
            if line_count > 0 {
                out.hunks.push(BlameHunk {
                    commit: None,
                    start: 1,
                    lines: line_count,
                    orig_path: repo_path,
                    orig_start: 1,
                });
            }
            return Ok(out);
        }
    };
    // The editor's text: the lines changed since HEAD have no commit yet. Its line endings are
    // the repository's first (a CRLF checkout of an LF file is not a change of every line).
    let content = match head_blob(r, &repo_path) {
        Some(blob) => with_committed_eol(blob.content(), content),
        None => content.into(),
    };
    let file_blame = file_blame
        .blame_buffer(content.as_bytes())
        .map_err(git_error)?;
    let mut seen: HashSet<Oid> = HashSet::new();
    for hunk in file_blame.iter() {
        let id = hunk.final_commit_id();
        let commit = (!id.is_zero()).then_some(id);
        if let Some(id) = commit {
            if seen.insert(id) {
                if let Ok(c) = r.find_commit(id) {
                    let author = c.author();
                    out.commits.push(BlameCommit {
                        id: id.to_string(),
                        author: String::from_utf8_lossy(author.name_bytes()).into_owned(),
                        email: String::from_utf8_lossy(author.email_bytes()).into_owned(),
                        time: author.when().seconds(),
                        summary: c
                            .summary_bytes()
                            .map(|s| String::from_utf8_lossy(s).into_owned())
                            .unwrap_or_default(),
                    });
                }
            }
        }
        out.hunks.push(BlameHunk {
            commit: commit.map(|c| c.to_string()),
            start: hunk.final_start_line(),
            lines: hunk.lines_in_hunk(),
            orig_path: hunk
                .path()
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|| repo_path.clone()),
            orig_start: hunk.orig_start_line(),
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    #[test]
    fn committed_and_new_lines() {
        let (dir, _repo) = repository();
        let root = dir.path();
        let found = blame(root, "src/a.txt", "one\nTWO\nthree\n").unwrap();
        assert!(!found.unavailable);
        assert_eq!(found.commits.len(), 1);
        assert_eq!(found.commits[0].author, "Ada");
        assert_eq!(found.commits[0].summary, "Initial commit");
        assert_eq!(found.commits[0].time, 1_700_000_000);
        let line = |n: usize| {
            found
                .hunks
                .iter()
                .find(|h| h.start <= n && n < h.start + h.lines)
                .map(|h| h.commit.is_some())
        };
        assert_eq!(line(1), Some(true));
        assert_eq!(line(2), Some(false));
        assert_eq!(line(3), Some(true));

        let new = blame(root, "src/new.txt", "a\nb\n").unwrap();
        assert_eq!(new.hunks.len(), 1);
        assert_eq!((new.hunks[0].commit.clone(), new.hunks[0].lines), (None, 2));
    }

    #[test]
    fn line_endings_of_the_checkout() {
        let (dir, repo) = repository();
        let root = dir.path();
        write(root, "src/a.txt", "one\nTWO\nthree\nfour\n");
        commit_all(&repo, "Second");
        // A CRLF checkout of the LF file: the same lines, from their two commits.
        let found = blame(root, "src/a.txt", "one\r\nTWO\r\nthree\r\nfour\r\n").unwrap();
        assert!(found.hunks.iter().all(|h| h.commit.is_some()));
        assert_eq!(found.commits.len(), 2);
        let changed = blame(root, "src/a.txt", "one\r\nTWO\r\n3\r\nfour\r\n").unwrap();
        let line3 = changed
            .hunks
            .iter()
            .find(|h| h.start <= 3 && 3 < h.start + h.lines);
        assert_eq!(line3.map(|h| h.commit.is_none()), Some(true));
    }

    #[test]
    fn unavailable_cases() {
        let (dir, _repo) = repository();
        assert!(blame(dir.path(), "src/a.txt", "a\0b").unwrap().unavailable);
        let none = tempfile::tempdir().unwrap();
        assert!(blame(none.path(), "a.txt", "x\n").unwrap().unavailable);
    }
}
