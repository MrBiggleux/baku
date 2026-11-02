//! Files of a workspace: the Files view of the explorer, one directory level at a time
//! (folders are expanded on demand, so a huge tree is never walked), `.gitignore`-aware, with
//! configurable exclusions; and the text files of the editor (`read_text` / `write_text`),
//! always inside the workspace root.

use std::io::Write;
use std::path::{Component, Path, PathBuf};

use ignore::WalkBuilder;
use serde::Serialize;

use crate::{Error, ErrorCode};

/// Folders hidden by default, even when not ignored by git.
pub const DEFAULT_EXCLUSIONS: &[&str] = &[".git", ".vs", ".idea"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    /// Path relative to the workspace root, `/` separators.
    pub path: String,
    pub is_dir: bool,
    /// Ignored by `.gitignore` (shown dimmed when the user asks to see ignored files).
    pub ignored: bool,
}

/// Entries of `root/relative`, folders first, then by case-insensitive name.
/// `show_ignored`: also list what `.gitignore` excludes (`bin/`, `obj/`, `node_modules/`…).
pub fn list_dir(
    root: &Path,
    relative: &str,
    exclusions: &[String],
    show_ignored: bool,
) -> Result<Vec<FileEntry>, Error> {
    let dir = if relative.is_empty() {
        root.to_owned()
    } else {
        root.join(relative)
    };
    let prefix = if relative.is_empty() {
        String::new()
    } else {
        format!("{}/", relative.trim_end_matches('/'))
    };
    let excluded =
        |name: &str| DEFAULT_EXCLUSIONS.contains(&name) || exclusions.iter().any(|e| e == name);

    // Names kept by the git rules, to flag the others as ignored.
    let visible: std::collections::HashSet<String> = WalkBuilder::new(&dir)
        .max_depth(Some(1))
        .hidden(false)
        .require_git(false)
        .build()
        .filter_map(Result::ok)
        .filter(|e| e.depth() == 1)
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();

    let mut entries = Vec::new();
    for entry in
        std::fs::read_dir(&dir).map_err(|e| Error::from(e).subject(dir.display().to_string()))?
    {
        let Ok(entry) = entry else { continue };
        let name = entry.file_name().to_string_lossy().into_owned();
        if excluded(&name) {
            continue;
        }
        let ignored = !visible.contains(&name);
        if ignored && !show_ignored {
            continue;
        }
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        entries.push(FileEntry {
            path: format!("{prefix}{name}"),
            name,
            is_dir,
            ignored,
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

/// Above this size, the editor opens a file in a degraded mode: read-only plain text, without
/// syntax highlighting (`TextFile::too_large`).
pub const LARGE_FILE_BYTES: u64 = 5 * 1024 * 1024;

/// Files larger than this are not opened at all (`ErrorCode::TooLarge`).
pub const MAX_FILE_BYTES: u64 = 256 * 1024 * 1024;

/// Encoding of a text file, kept on save.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Encoding {
    Utf8,
    /// UTF-8 with a byte order mark (common in Visual Studio projects).
    Utf8Bom,
    Utf16le,
    Utf16be,
}

/// A text file read for the editor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    /// Content, without the byte order mark; line endings unchanged.
    pub text: String,
    pub encoding: Encoding,
    /// Larger than `LARGE_FILE_BYTES`: shown read-only, without highlighting.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub too_large: bool,
}

/// Path of `relative` (`/` separators) inside `root`. Refuses absolute paths, `..` and links
/// that lead outside the root (`ErrorCode::OutsideWorkspace`). The file itself may not exist
/// yet; its directory must.
pub fn resolve_inside(root: &Path, relative: &str) -> Result<PathBuf, Error> {
    let outside = || Error::new(ErrorCode::OutsideWorkspace).subject(relative);
    let rel = Path::new(relative);
    if relative.is_empty()
        || rel
            .components()
            .any(|c| !matches!(c, Component::Normal(_) | Component::CurDir))
    {
        return Err(outside());
    }
    let root = root
        .canonicalize()
        .map_err(|e| Error::from(e).subject(root.display().to_string()))?;
    let path = root.join(rel);
    let name = path.file_name().ok_or_else(outside)?.to_owned();
    // The parent directory, links resolved, must still be inside the root.
    let parent = path
        .parent()
        .ok_or_else(outside)?
        .canonicalize()
        .map_err(|e| Error::from(e).subject(relative))?;
    if !parent.starts_with(&root) {
        return Err(outside());
    }
    let resolved = parent.join(name);
    // A link to a file outside the root.
    if let Ok(target) = resolved.canonicalize() {
        if !target.starts_with(&root) {
            return Err(outside());
        }
    }
    Ok(resolved)
}

/// Decodes the bytes of a text file: byte order marks (UTF-8, UTF-16), then UTF-8. Binary
/// content (NUL bytes without a UTF-16 mark) and invalid UTF-8 are refused (`InvalidData`).
fn decode(bytes: &[u8]) -> Result<(String, Encoding), &'static str> {
    let utf16 = |body: &[u8], le: bool| {
        let units = body.chunks_exact(2).map(|pair| {
            if le {
                u16::from_le_bytes([pair[0], pair[1]])
            } else {
                u16::from_be_bytes([pair[0], pair[1]])
            }
        });
        char::decode_utf16(units)
            .collect::<Result<String, _>>()
            .map_err(|_| "invalid UTF-16")
    };
    if let Some(body) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        let text = std::str::from_utf8(body).map_err(|_| "invalid UTF-8")?;
        return Ok((text.to_owned(), Encoding::Utf8Bom));
    }
    if let Some(body) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        return Ok((utf16(body, true)?, Encoding::Utf16le));
    }
    if let Some(body) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        return Ok((utf16(body, false)?, Encoding::Utf16be));
    }
    // Binary file: a NUL byte in the first 8 KB (what Git checks too).
    if bytes[..bytes.len().min(8192)].contains(&0) {
        return Err("binary file");
    }
    let text = std::str::from_utf8(bytes).map_err(|_| "invalid UTF-8")?;
    Ok((text.to_owned(), Encoding::Utf8))
}

/// Encodes a text in the given encoding, with its byte order mark.
fn encode(text: &str, encoding: Encoding) -> Vec<u8> {
    match encoding {
        Encoding::Utf8 => text.as_bytes().to_vec(),
        Encoding::Utf8Bom => [&[0xEF, 0xBB, 0xBF][..], text.as_bytes()].concat(),
        Encoding::Utf16le => [0xFF, 0xFE]
            .into_iter()
            .chain(text.encode_utf16().flat_map(u16::to_le_bytes))
            .collect(),
        Encoding::Utf16be => [0xFE, 0xFF]
            .into_iter()
            .chain(text.encode_utf16().flat_map(u16::to_be_bytes))
            .collect(),
    }
}

/// Reads a text file of the workspace for the editor (`relative` to `root`, `/` separators).
pub fn read_text(root: &Path, relative: &str) -> Result<TextFile, Error> {
    let path = resolve_inside(root, relative)?;
    let size = std::fs::metadata(&path)
        .map_err(|e| Error::from(e).subject(relative))?
        .len();
    if size > MAX_FILE_BYTES {
        return Err(Error::new(ErrorCode::TooLarge).subject(relative));
    }
    let bytes = std::fs::read(&path).map_err(|e| Error::from(e).subject(relative))?;
    let (text, encoding) = decode(&bytes).map_err(|why| {
        Error::new(ErrorCode::InvalidData)
            .subject(relative)
            .detail(why)
    })?;
    Ok(TextFile {
        text,
        encoding,
        too_large: size > LARGE_FILE_BYTES,
    })
}

/// Writes a text file of the workspace, atomically: a temporary file in the same directory,
/// then renamed over the target, so that a crash never leaves a half-written file. The
/// encoding and byte order mark of the existing file are kept (UTF-8 for a new file), as
/// are its permissions.
pub fn write_text(root: &Path, relative: &str, text: &str) -> Result<(), Error> {
    let path = resolve_inside(root, relative)?;
    let encoding = std::fs::read(&path)
        .ok()
        .and_then(|bytes| decode(&bytes).ok())
        .map_or(Encoding::Utf8, |(_, encoding)| encoding);
    let permissions = std::fs::metadata(&path).ok().map(|m| m.permissions());

    let dir = path
        .parent()
        .ok_or_else(|| Error::new(ErrorCode::Io).subject(relative))?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let temp = dir.join(format!(".{name}.{}.baku-tmp", std::process::id()));
    let result = (|| {
        let mut file = std::fs::File::create(&temp)?;
        file.write_all(&encode(text, encoding))?;
        file.sync_all()?;
        drop(file);
        if let Some(permissions) = permissions {
            std::fs::set_permissions(&temp, permissions)?;
        }
        std::fs::rename(&temp, &path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result.map_err(|e| Error::from(e).subject(relative))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_one_level_with_git_rules_and_exclusions() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join(".gitignore"), "bin/\n*.log\n").unwrap();
        for folder in ["src", "bin", ".git", "node_modules"] {
            std::fs::create_dir(root.join(folder)).unwrap();
        }
        std::fs::write(root.join("src/Program.cs"), "").unwrap();
        std::fs::write(root.join("b.txt"), "").unwrap();
        std::fs::write(root.join("A.md"), "").unwrap();
        std::fs::write(root.join("trace.log"), "").unwrap();

        let names =
            |entries: Vec<FileEntry>| entries.into_iter().map(|e| e.name).collect::<Vec<_>>();
        let exclusions = vec!["node_modules".to_owned()];
        assert_eq!(
            names(list_dir(root, "", &exclusions, false).unwrap()),
            ["src", ".gitignore", "A.md", "b.txt"]
        );
        let all = list_dir(root, "", &exclusions, true).unwrap();
        assert!(all.iter().any(|e| e.name == "bin" && e.ignored && e.is_dir));
        assert!(all.iter().any(|e| e.name == "trace.log" && e.ignored));

        let src = list_dir(root, "src", &[], false).unwrap();
        assert_eq!(src[0].path, "src/Program.cs");
    }

    #[test]
    fn reads_utf8_with_and_without_bom_and_keeps_it_on_save() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("plain.cs"), "class A {}\r\n").unwrap();
        std::fs::write(root.join("bom.cs"), b"\xEF\xBB\xBFclass B {}").unwrap();

        let plain = read_text(root, "plain.cs").unwrap();
        assert_eq!(plain.text, "class A {}\r\n");
        assert_eq!(plain.encoding, Encoding::Utf8);
        assert!(!plain.too_large);
        let bom = read_text(root, "bom.cs").unwrap();
        assert_eq!(bom.text, "class B {}");
        assert_eq!(bom.encoding, Encoding::Utf8Bom);

        write_text(root, "bom.cs", "class C {}").unwrap();
        assert_eq!(
            std::fs::read(root.join("bom.cs")).unwrap(),
            b"\xEF\xBB\xBFclass C {}"
        );
        // New file: plain UTF-8, no temporary file left behind.
        write_text(root, "new.txt", "é").unwrap();
        assert_eq!(std::fs::read(root.join("new.txt")).unwrap(), "é".as_bytes());
        let names: Vec<_> = std::fs::read_dir(root)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        assert!(names.iter().all(|n| !n.ends_with(".baku-tmp")), "{names:?}");
    }

    #[test]
    fn reads_and_writes_utf16() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("a.txt"), encode("Résumé", Encoding::Utf16le)).unwrap();
        let file = read_text(root, "a.txt").unwrap();
        assert_eq!(
            (file.text.as_str(), file.encoding),
            ("Résumé", Encoding::Utf16le)
        );
        write_text(root, "a.txt", "Ok").unwrap();
        assert_eq!(
            std::fs::read(root.join("a.txt")).unwrap(),
            [0xFF, 0xFE, b'O', 0, b'k', 0]
        );
    }

    #[test]
    fn refuses_binary_and_invalid_content() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("a.dll"), [0x4D, 0x5A, 0, 0, 3]).unwrap();
        std::fs::write(root.join("b.txt"), [0xC3, 0x28]).unwrap();
        assert_eq!(
            read_text(root, "a.dll").unwrap_err().code,
            ErrorCode::InvalidData
        );
        assert_eq!(
            read_text(root, "b.txt").unwrap_err().code,
            ErrorCode::InvalidData
        );
        assert_eq!(
            read_text(root, "missing.txt").unwrap_err().code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn flags_large_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let line = "x".repeat(1023) + "\n";
        let text = line.repeat((LARGE_FILE_BYTES / 1024) as usize + 1);
        std::fs::write(root.join("big.log"), &text).unwrap();
        let file = read_text(root, "big.log").unwrap();
        assert!(file.too_large);
        assert_eq!(file.text.len(), text.len());
        let json = serde_json::to_value(&file).unwrap();
        assert_eq!(json["tooLarge"], true);
        assert_eq!(json["encoding"], "utf8");
    }

    #[test]
    fn stays_inside_the_root() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        std::fs::create_dir_all(root.join("src")).unwrap();
        let secret = dir.path().join("secret.txt");
        std::fs::write(&secret, "no").unwrap();
        std::fs::write(root.join("src/a.cs"), "ok").unwrap();

        assert_eq!(read_text(&root, "src/a.cs").unwrap().text, "ok");
        assert_eq!(read_text(&root, "./src/a.cs").unwrap().text, "ok");
        let absolute = secret.to_str().unwrap();
        for path in ["../secret.txt", "src/../../secret.txt", "", absolute] {
            assert_eq!(
                read_text(&root, path).unwrap_err().code,
                ErrorCode::OutsideWorkspace,
                "{path}"
            );
        }
        assert_eq!(
            write_text(&root, absolute, "x").unwrap_err().code,
            ErrorCode::OutsideWorkspace
        );
        assert_eq!(std::fs::read_to_string(&secret).unwrap(), "no");

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.path(), root.join("up")).unwrap();
            std::os::unix::fs::symlink(&secret, root.join("link.txt")).unwrap();
            for path in ["up/secret.txt", "link.txt"] {
                assert_eq!(
                    read_text(&root, path).unwrap_err().code,
                    ErrorCode::OutsideWorkspace,
                    "{path}"
                );
            }
        }
    }
}
