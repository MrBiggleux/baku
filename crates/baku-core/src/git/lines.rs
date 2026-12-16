//! Lines of a document changed against HEAD (editor gutter): the text of the editor, saved or
//! not, compared with the file of the HEAD commit, without context lines. Each hunk keeps the
//! lines of HEAD it replaces, for the inline view and its "revert".

use std::path::Path;

use git2::{DiffOptions, Patch};
use serde::Serialize;

use super::{git_error, head_blob, with_committed_eol, with_repo, Repo};
use crate::Error;

/// Beyond this size (the document or its HEAD version), no gutter: a generated or data file.
pub const MAX_BYTES: usize = 4 * 1024 * 1024;

/// Kind of a change, as the gutter draws it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum LineChangeKind {
    Added,
    Modified,
    /// Lines of HEAD removed: drawn between `start - 1` and `start`.
    Deleted,
}

/// A hunk of the document against HEAD.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LineChange {
    pub kind: LineChangeKind,
    /// First line in the document (1-based); for a deletion, the line after the removed ones.
    pub start: usize,
    /// Lines of the document in the hunk (0 for a deletion).
    pub count: usize,
    /// Lines of HEAD that the hunk replaces (none for an addition), without line ends.
    pub old_lines: Vec<String>,
}

/// Changes of the document `path` (relative to the workspace root) whose text is `content`.
/// Empty outside a repository, for an ignored file, a binary or a too large file. A file absent
/// from HEAD (new) is one addition.
pub fn line_changes(root: &Path, path: &str, content: &str) -> Result<Vec<LineChange>, Error> {
    if content.len() > MAX_BYTES {
        return Ok(Vec::new());
    }
    Ok(with_repo(root, |repo| changes_of(repo, path, content))?.unwrap_or_default())
}

fn changes_of(repo: &Repo, path: &str, content: &str) -> Result<Vec<LineChange>, Error> {
    let r = &repo.repo;
    let repo_path = repo.repo_path(path);
    let Some(blob) = head_blob(r, &repo_path) else {
        // Not in HEAD: new, unless ignored (asked only then: it reads the index).
        if r.status_should_ignore(Path::new(&repo_path))
            .unwrap_or(false)
        {
            return Ok(Vec::new());
        }
        let lines = content.lines().count();
        return Ok(if lines == 0 {
            Vec::new()
        } else {
            vec![LineChange {
                kind: LineChangeKind::Added,
                start: 1,
                count: lines,
                old_lines: Vec::new(),
            }]
        });
    };
    if blob.is_binary() || blob.size() > MAX_BYTES {
        return Ok(Vec::new());
    }
    let content = with_committed_eol(blob.content(), content);
    let mut options = DiffOptions::new();
    options.context_lines(0).ignore_whitespace_eol(false);
    let patch = Patch::from_blob_and_buffer(
        &blob,
        Some(Path::new(&repo_path)),
        content.as_bytes(),
        Some(Path::new(&repo_path)),
        Some(&mut options),
    )
    .map_err(git_error)?;
    let mut out = Vec::new();
    for h in 0..patch.num_hunks() {
        let (hunk, lines) = patch.hunk(h).map_err(git_error)?;
        let mut old_lines = Vec::new();
        for l in 0..lines {
            let line = patch.line_in_hunk(h, l).map_err(git_error)?;
            if line.origin() == '-' {
                let text = String::from_utf8_lossy(line.content());
                old_lines.push(text.trim_end_matches(['\n', '\r']).to_owned());
            }
        }
        let (old, new) = (hunk.old_lines() as usize, hunk.new_lines() as usize);
        let kind = match (old, new) {
            (0, _) => LineChangeKind::Added,
            (_, 0) => LineChangeKind::Deleted,
            _ => LineChangeKind::Modified,
        };
        // For a deletion, libgit2 gives the line before the removed ones.
        let start = if kind == LineChangeKind::Deleted {
            hunk.new_start() as usize + 1
        } else {
            hunk.new_start() as usize
        };
        out.push(LineChange {
            kind,
            start,
            count: new,
            old_lines,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    #[test]
    fn added_modified_and_deleted_lines() {
        let (dir, _repo) = repository();
        let root = dir.path();
        assert!(line_changes(root, "src/a.txt", "one\ntwo\nthree\n")
            .unwrap()
            .is_empty());

        let modified = line_changes(root, "src/a.txt", "one\nTWO\nthree\n").unwrap();
        assert_eq!(
            modified,
            vec![LineChange {
                kind: LineChangeKind::Modified,
                start: 2,
                count: 1,
                old_lines: vec!["two".into()],
            }]
        );
        let added = line_changes(root, "src/a.txt", "zero\none\ntwo\nthree\n").unwrap();
        assert_eq!(added[0].kind, LineChangeKind::Added);
        assert_eq!((added[0].start, added[0].count), (1, 1));
        let deleted = line_changes(root, "src/a.txt", "one\nthree\n").unwrap();
        assert_eq!(
            deleted,
            vec![LineChange {
                kind: LineChangeKind::Deleted,
                start: 2,
                count: 0,
                old_lines: vec!["two".into()],
            }]
        );
        // From a sub-folder workspace, the same file.
        let sub = line_changes(&root.join("src"), "a.txt", "one\nTWO\nthree\n").unwrap();
        assert_eq!(sub.len(), 1);
    }

    #[test]
    fn crlf_checkout_of_an_lf_file() {
        let (dir, _repo) = repository();
        let root = dir.path();
        assert!(line_changes(root, "src/a.txt", "one\r\ntwo\r\nthree\r\n")
            .unwrap()
            .is_empty());
        let changes = line_changes(root, "src/a.txt", "one\r\nTWO\r\nthree\r\n").unwrap();
        assert_eq!(changes.len(), 1);
        assert_eq!((changes[0].start, changes[0].count), (2, 1));
        assert_eq!(changes[0].old_lines, vec!["two".to_owned()]);
    }

    #[test]
    fn new_and_ignored_files() {
        let (dir, _repo) = repository();
        let root = dir.path();
        let new = line_changes(root, "src/new.txt", "a\nb\n").unwrap();
        assert_eq!(
            (new[0].kind, new[0].start, new[0].count),
            (LineChangeKind::Added, 1, 2)
        );
        write(root, ".gitignore", "*.log\n");
        assert!(line_changes(root, "out.log", "x\n").unwrap().is_empty());
        let none = tempfile::tempdir().unwrap();
        assert!(line_changes(none.path(), "a.txt", "x\n")
            .unwrap()
            .is_empty());
    }
}
