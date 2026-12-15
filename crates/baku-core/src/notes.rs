//! Notes (a scratchpad, as Notepad++'s "new 1"): untitled texts kept by Baku itself, one file
//! per note in the application data (`<app data>/notes/<id>.txt`), written as they are typed
//! and never in a workspace until the user saves one elsewhere ("Save as"). What the UI knows
//! of a note besides its text (its number, its language) is kept by the UI; the engine only
//! lists, reads, writes and deletes the texts.

use std::io::Read;
use std::path::PathBuf;
use std::time::UNIX_EPOCH;

use serde::Serialize;

use crate::files;
use crate::{Error, ErrorCode};

/// Characters of the preview of a note (its first non-empty line).
const PREVIEW_CHARS: usize = 80;
/// Bytes read for the preview.
const PREVIEW_BYTES: usize = 4096;
/// Longest id.
const MAX_ID: usize = 64;

/// A note on the disk, as the notes list shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteFile {
    pub id: String,
    /// Size of the text, in bytes.
    pub size: u64,
    /// Last write, in milliseconds since the Unix epoch.
    pub modified_ms: u64,
    /// First non-empty line, trimmed and shortened.
    pub preview: String,
}

/// The notes of a folder.
#[derive(Debug, Clone)]
pub struct Notes {
    dir: PathBuf,
}

/// An id is a file name Baku chose (`n-lx3k2a-1`): letters, digits, `-` and `_` only, so that a
/// note never names a path.
fn check_id(id: &str) -> Result<(), Error> {
    let valid = !id.is_empty()
        && id.len() <= MAX_ID
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if valid {
        Ok(())
    } else {
        Err(Error::new(ErrorCode::InvalidName).subject(id))
    }
}

fn file_name(id: &str) -> String {
    format!("{id}.txt")
}

/// The first line of a text that says something (a letter or a digit: not the `{` of a JSON
/// object), else the first non-empty one, trimmed and shortened (`…`).
pub fn preview(text: &str) -> String {
    let mut lines = text.lines().map(str::trim).filter(|l| !l.is_empty());
    let first = lines.clone().next().unwrap_or("");
    let line = lines
        .find(|l| l.chars().any(char::is_alphanumeric))
        .unwrap_or(first);
    let mut out: String = line.chars().take(PREVIEW_CHARS).collect();
    if line.chars().count() > PREVIEW_CHARS {
        out.push('…');
    }
    out
}

impl Notes {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    fn ensure_dir(&self) -> Result<(), Error> {
        std::fs::create_dir_all(&self.dir).map_err(Error::from)
    }

    /// Every note, the most recently written first.
    pub fn list(&self) -> Result<Vec<NoteFile>, Error> {
        let entries = match std::fs::read_dir(&self.dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(e.into()),
        };
        let mut notes = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            let Some(id) = path
                .file_name()
                .and_then(|n| n.to_str())
                .and_then(|n| n.strip_suffix(".txt"))
            else {
                continue;
            };
            if check_id(id).is_err() {
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            if !meta.is_file() {
                continue;
            }
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_millis() as u64);
            let mut head = Vec::with_capacity(PREVIEW_BYTES);
            if let Ok(file) = std::fs::File::open(&path) {
                let _ = file.take(PREVIEW_BYTES as u64).read_to_end(&mut head);
            }
            let text = String::from_utf8_lossy(&head);
            notes.push(NoteFile {
                id: id.to_string(),
                size: meta.len(),
                modified_ms,
                preview: preview(text.trim_start_matches('\u{feff}')),
            });
        }
        notes.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms).then(a.id.cmp(&b.id)));
        Ok(notes)
    }

    /// The text of a note; an unknown note reads as empty (a note is written only once typed in).
    pub fn read(&self, id: &str) -> Result<String, Error> {
        check_id(id)?;
        if !self.dir.join(file_name(id)).is_file() {
            return Ok(String::new());
        }
        Ok(files::read_text(&self.dir, &file_name(id))?.text)
    }

    /// Writes the text of a note (atomically, in UTF-8).
    pub fn write(&self, id: &str, text: &str) -> Result<(), Error> {
        check_id(id)?;
        self.ensure_dir()?;
        files::write_text_as(&self.dir, &file_name(id), text, Some(files::Encoding::Utf8))
    }

    /// Deletes a note (an unknown note is already gone).
    pub fn remove(&self, id: &str) -> Result<(), Error> {
        check_id(id)?;
        match std::fs::remove_file(self.dir.join(file_name(id))) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(Error::from(e).subject(id)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_reads_lists_and_removes() {
        let dir = tempfile::tempdir().unwrap();
        let notes = Notes::new(dir.path().join("notes"));
        assert!(notes.list().unwrap().is_empty());
        assert_eq!(notes.read("n-1").unwrap(), "");

        notes.write("n-1", "\n  {\"a\": 1}\nrest").unwrap();
        notes.write("n-2", "été").unwrap();
        assert_eq!(notes.read("n-1").unwrap(), "\n  {\"a\": 1}\nrest");
        assert_eq!(notes.read("n-2").unwrap(), "été");

        let listed = notes.list().unwrap();
        assert_eq!(listed.len(), 2);
        let first = listed.iter().find(|n| n.id == "n-1").unwrap();
        assert_eq!(first.preview, "{\"a\": 1}");
        assert_eq!(first.size, 16);

        notes.remove("n-1").unwrap();
        notes.remove("n-1").unwrap();
        assert_eq!(notes.list().unwrap().len(), 1);
    }

    #[test]
    fn ignores_other_files_and_refuses_paths() {
        let dir = tempfile::tempdir().unwrap();
        let notes = Notes::new(dir.path());
        std::fs::write(dir.path().join("readme.md"), "x").unwrap();
        std::fs::write(dir.path().join("bad name.txt"), "x").unwrap();
        assert!(notes.list().unwrap().is_empty());
        for id in ["", "../x", "a/b", "a\\b", "a.b", &"x".repeat(65)] {
            let error = notes.write(id, "x").unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidName, "{id}");
        }
    }

    #[test]
    fn previews_the_first_line() {
        assert_eq!(preview(""), "");
        assert_eq!(preview("\n\n   \n  hello  \nworld"), "hello");
        assert_eq!(preview("{\n  \"orderId\": 1042\n}"), "\"orderId\": 1042");
        assert_eq!(preview("[\n]"), "[");
        let long = "a".repeat(100);
        assert_eq!(preview(&long).chars().count(), PREVIEW_CHARS + 1);
    }
}
