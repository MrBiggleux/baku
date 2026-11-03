//! Files of a workspace: the Files view of the explorer, one directory level at a time
//! (folders are expanded on demand, so a huge tree is never walked), `.gitignore`-aware, with
//! configurable exclusions; the text files of the editor (`read_text` / `write_text`); and the
//! file operations of the explorer (create, rename, move, copy, trash), always inside the
//! workspace root.

use std::io::Write;
use std::path::{Component, Path, PathBuf};

use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};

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
    // The user's exclusions of this root (issue #72).
    let rules = crate::exclusions::of(root);
    let excluded = |name: &str, is_dir: bool| {
        DEFAULT_EXCLUSIONS.contains(&name)
            || exclusions.iter().any(|e| e == name)
            || rules
                .as_ref()
                .is_some_and(|r| r.excludes(&format!("{prefix}{name}"), is_dir))
    };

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
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        if excluded(&name, is_dir) {
            continue;
        }
        let ignored = !visible.contains(&name);
        if ignored && !show_ignored {
            continue;
        }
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

/// Encoding of a text file, kept on save unless another one is asked for (issue #63).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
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
    write_text_as(root, relative, text, None)
}

/// [`write_text`] in the given encoding (the editor's "Save with encoding", the `charset` of
/// `.editorconfig`, issue #63); `None` keeps the one of the existing file.
pub fn write_text_as(
    root: &Path,
    relative: &str,
    text: &str,
    encoding: Option<Encoding>,
) -> Result<(), Error> {
    let path = resolve_inside(root, relative)?;
    let encoding = encoding.unwrap_or_else(|| {
        std::fs::read(&path)
            .ok()
            .and_then(|bytes| decode(&bytes).ok())
            .map_or(Encoding::Utf8, |(_, encoding)| encoding)
    });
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

// ── File operations of the explorer (issue #31): create, rename, move, copy, delete ─────────
//
// Every path is relative to the workspace root and checked by `resolve_inside` /
// `resolve_new`: nothing is ever created, moved or deleted outside the root.

/// Names Windows reserves for devices, whatever the extension (`CON`, `nul.txt`…).
const RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Checks a file or folder name valid on every system Baku runs on (Windows is the strictest):
/// not empty, no `/ \ : * ? " < > |` nor control characters, no final dot or space, not a
/// reserved device name. Same rules as `validateName` (src/lib/fileOps.ts).
pub fn check_name(name: &str) -> Result<(), Error> {
    let invalid = || Error::new(ErrorCode::InvalidName).subject(name);
    if name.is_empty() || name == "." || name == ".." || name.trim().is_empty() {
        return Err(invalid());
    }
    if name
        .chars()
        .any(|c| c.is_control() || "/\\:*?\"<>|".contains(c))
    {
        return Err(invalid());
    }
    if name.ends_with('.') || name.ends_with(' ') {
        return Err(invalid());
    }
    let stem = name.split('.').next().unwrap_or_default().trim_end();
    if RESERVED_NAMES.iter().any(|r| r.eq_ignore_ascii_case(stem)) {
        return Err(invalid());
    }
    Ok(())
}

/// Path without the `\\?\` prefix that `canonicalize` adds on Windows, which the shell (trash,
/// file manager) does not always accept. Unchanged elsewhere.
pub fn plain_path(path: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        let text = path.to_string_lossy();
        if let Some(rest) = text.strip_prefix(r"\\?\") {
            if rest.as_bytes().get(1) == Some(&b':') {
                return PathBuf::from(rest);
            }
        }
    }
    path
}

/// Existing file or folder of the workspace (`''` is the root itself), links not followed for
/// the last segment.
pub fn existing(root: &Path, relative: &str) -> Result<PathBuf, Error> {
    let path = if relative.is_empty() {
        root.canonicalize()
            .map_err(|e| Error::from(e).subject(root.display().to_string()))?
    } else {
        resolve_inside(root, relative)?
    };
    std::fs::symlink_metadata(&path).map_err(|e| Error::from(e).subject(relative))?;
    Ok(path)
}

/// Path of a file or folder to create inside `root`: it must not exist yet (`AlreadyExists`),
/// its missing parent folders are allowed (created by the caller), the deepest existing one
/// must be inside the root, and every new segment must be a valid name.
pub fn resolve_new(root: &Path, relative: &str) -> Result<PathBuf, Error> {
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
    if std::fs::symlink_metadata(&path).is_ok() {
        return Err(Error::new(ErrorCode::AlreadyExists).subject(relative));
    }
    // The deepest folder that exists, links resolved, must be inside the root.
    let mut base = path.parent().ok_or_else(outside)?;
    let mut missing = vec![path.file_name().ok_or_else(outside)?];
    while std::fs::symlink_metadata(base).is_err() {
        missing.push(base.file_name().ok_or_else(outside)?);
        base = base.parent().ok_or_else(outside)?;
    }
    let base = base
        .canonicalize()
        .map_err(|e| Error::from(e).subject(relative))?;
    if !base.starts_with(&root) || !base.is_dir() {
        return Err(outside());
    }
    let mut resolved = base;
    for name in missing.into_iter().rev() {
        check_name(&name.to_string_lossy())?;
        resolved.push(name);
    }
    Ok(resolved)
}

/// Relative path (`/` separators) of a resolved path inside the canonical root.
fn relative_of(root: &Path, path: &Path) -> String {
    let root = root.canonicalize().unwrap_or_else(|_| root.to_owned());
    path.strip_prefix(&root)
        .unwrap_or(path)
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

/// Creates a file with its content (a template of the "New file" dialog), and its missing
/// parent folders (an Angular component goes in its own folder). Never replaces a file.
pub fn create_file(root: &Path, relative: &str, text: &str) -> Result<(), Error> {
    create_file_bytes(root, relative, text.as_bytes())
}

/// Creates a file with binary content (an image pasted in a Markdown document, issue #74), and
/// its missing parent folders. Never replaces a file.
pub fn create_file_bytes(root: &Path, relative: &str, bytes: &[u8]) -> Result<(), Error> {
    let path = resolve_new(root, relative)?;
    let io = |e: std::io::Error| Error::from(e).subject(relative);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(io)?;
    }
    let mut file = std::fs::File::create_new(&path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            Error::new(ErrorCode::AlreadyExists).subject(relative)
        } else {
            io(e)
        }
    })?;
    file.write_all(bytes).map_err(io)
}

/// Creates a folder (and its missing parents).
pub fn create_dir(root: &Path, relative: &str) -> Result<(), Error> {
    let path = resolve_new(root, relative)?;
    std::fs::create_dir_all(&path).map_err(|e| Error::from(e).subject(relative))
}

/// Renames or moves a file or folder to the exact path `to` (inline rename of the explorer).
/// Refuses an existing target, except a change of case of the same entry (`order.cs` →
/// `Order.cs`, on a case-insensitive disk too), and a folder moved into itself.
pub fn rename(root: &Path, from: &str, to: &str) -> Result<(), Error> {
    let source = existing(root, from)?;
    if from == to {
        return Ok(());
    }
    let same_entry = from.to_lowercase() == to.to_lowercase();
    let target = if same_entry {
        let name = Path::new(to)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        check_name(&name)?;
        let target = resolve_inside(root, to)?;
        // A case-sensitive disk may hold both names: then the target is another entry.
        let taken = target
            .parent()
            .and_then(|dir| std::fs::read_dir(dir).ok())
            .is_some_and(|mut entries| {
                entries.any(|e| e.is_ok_and(|e| e.file_name().to_string_lossy() == name))
            });
        if taken {
            return Err(Error::new(ErrorCode::AlreadyExists).subject(to));
        }
        target
    } else {
        resolve_new(root, to)?
    };
    if target.starts_with(&source) && !same_entry {
        return Err(Error::new(ErrorCode::IntoItself).subject(from));
    }
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| Error::from(e).subject(to))?;
    }
    std::fs::rename(&source, &target).map_err(|e| Error::from(e).subject(from))
}

/// Free name in `dir` for `name`: itself, else `Order (2).cs`, `Order (3).cs`… (the number goes
/// before the extension of a file; a folder keeps its dots). An existing ` (n)` is replaced.
pub fn free_name(dir: &Path, name: &str, is_dir: bool) -> String {
    if std::fs::symlink_metadata(dir.join(name)).is_err() {
        return name.to_owned();
    }
    let (stem, extension) = match name.rfind('.') {
        Some(i) if i > 0 && !is_dir => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    // `Order (2)` → `Order`.
    let stem = match stem.strip_suffix(')').and_then(|s| s.rsplit_once(" (")) {
        Some((base, n)) if !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()) => base,
        _ => stem,
    };
    (2..)
        .map(|n| format!("{stem} ({n}){extension}"))
        .find(|candidate| std::fs::symlink_metadata(dir.join(candidate)).is_err())
        .unwrap_or_else(|| name.to_owned())
}

/// Copies a file, or a folder with its content (links are copied as links on Unix, skipped
/// when they point to a folder elsewhere).
fn copy_entry(source: &Path, target: &Path) -> std::io::Result<()> {
    let meta = std::fs::symlink_metadata(source)?;
    if meta.file_type().is_symlink() {
        #[cfg(unix)]
        return std::os::unix::fs::symlink(std::fs::read_link(source)?, target);
        #[cfg(not(unix))]
        {
            if source.is_dir() {
                return Ok(());
            }
            return std::fs::copy(source, target).map(|_| ());
        }
    }
    if meta.is_dir() {
        std::fs::create_dir(target)?;
        for entry in std::fs::read_dir(source)? {
            let entry = entry?;
            copy_entry(&entry.path(), &target.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        std::fs::copy(source, target).map(|_| ())
    }
}

/// Moves or copies files and folders into the folder `dir` (`''`: the root), as a paste or a
/// drop in the explorer. Name conflicts get a free name (`Order (2).cs`); moving an entry to
/// the folder it is already in changes nothing. Returns the new relative paths, in order.
pub fn transfer(
    root: &Path,
    sources: &[String],
    dir: &str,
    copy: bool,
) -> Result<Vec<String>, Error> {
    let target_dir = existing(root, dir)?;
    if !target_dir.is_dir() {
        return Err(Error::new(ErrorCode::NotFound).subject(dir));
    }
    let mut out = Vec::with_capacity(sources.len());
    for relative in sources {
        let source = existing(root, relative)?;
        let is_dir = source.is_dir();
        if is_dir && target_dir.starts_with(&source) {
            return Err(Error::new(ErrorCode::IntoItself).subject(relative.as_str()));
        }
        if !copy && source.parent() == Some(target_dir.as_path()) {
            out.push(relative.clone());
            continue;
        }
        let name = source
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let target = target_dir.join(free_name(&target_dir, &name, is_dir));
        let result = if copy {
            copy_entry(&source, &target)
        } else {
            std::fs::rename(&source, &target)
        };
        result.map_err(|e| Error::from(e).subject(relative.as_str()))?;
        out.push(relative_of(root, &target));
    }
    Ok(out)
}

/// Moves files and folders to the system trash (Recycle Bin, macOS Trash, freedesktop trash).
/// `TrashFailed` when the system has no trash for them: the UI then offers a permanent delete.
pub fn trash(root: &Path, paths: &[String]) -> Result<(), Error> {
    let resolved = paths
        .iter()
        .map(|p| existing(root, p).and_then(not_root(p)).map(plain_path))
        .collect::<Result<Vec<_>, _>>()?;
    trash::delete_all(&resolved).map_err(|e| {
        Error::new(ErrorCode::TrashFailed)
            .subject(paths.join(", "))
            .detail(e)
    })
}

/// Deletes files and folders permanently (only after the user said so, when the trash failed).
pub fn delete(root: &Path, paths: &[String]) -> Result<(), Error> {
    for relative in paths {
        let path = existing(root, relative).and_then(not_root(relative))?;
        let meta =
            std::fs::symlink_metadata(&path).map_err(|e| Error::from(e).subject(relative))?;
        let result = if meta.is_dir() {
            std::fs::remove_dir_all(&path)
        } else {
            std::fs::remove_file(&path)
        };
        result.map_err(|e| Error::from(e).subject(relative.as_str()))?;
    }
    Ok(())
}

/// Refuses the root of the workspace itself (`''`), which is never deleted from the explorer.
fn not_root(relative: &str) -> impl Fn(PathBuf) -> Result<PathBuf, Error> + '_ {
    move |path| {
        if relative.is_empty() {
            Err(Error::new(ErrorCode::OutsideWorkspace).subject(relative))
        } else {
            Ok(path)
        }
    }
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
    fn writes_in_the_encoding_asked_for() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("a.cs"), "class A {}").unwrap();
        write_text_as(root, "a.cs", "class A {}", Some(Encoding::Utf8Bom)).unwrap();
        assert_eq!(
            std::fs::read(root.join("a.cs")).unwrap(),
            b"\xEF\xBB\xBFclass A {}"
        );
        assert_eq!(read_text(root, "a.cs").unwrap().encoding, Encoding::Utf8Bom);
        // Back to plain UTF-8; then kept by a save without an encoding.
        write_text_as(root, "a.cs", "é", Some(Encoding::Utf8)).unwrap();
        write_text(root, "a.cs", "è").unwrap();
        assert_eq!(std::fs::read(root.join("a.cs")).unwrap(), "è".as_bytes());
        assert_eq!(
            serde_json::from_str::<Encoding>("\"utf16be\"").unwrap(),
            Encoding::Utf16be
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

    #[test]
    fn checks_names_for_every_system() {
        for ok in [
            "Order.cs",
            ".gitignore",
            "app.component.ts",
            "Orders (2)",
            "é ü",
        ] {
            assert!(check_name(ok).is_ok(), "{ok}");
        }
        for bad in [
            "", " ", ".", "..", "a/b", "a\\b", "a:b", "a*", "a?", "a\"b", "<a>", "a|b", "a.", "a ",
            "CON", "nul.txt", "Com1.cs", "a\tb",
        ] {
            assert_eq!(
                check_name(bad).unwrap_err().code,
                ErrorCode::InvalidName,
                "{bad:?}"
            );
        }
    }

    #[test]
    fn creates_files_and_folders_inside_the_root_only() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        std::fs::create_dir_all(root.join("src")).unwrap();

        create_file(&root, "src/Order.cs", "class Order {}").unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("src/Order.cs")).unwrap(),
            "class Order {}"
        );
        // Missing parents are created (an Angular component in its own folder).
        create_file(&root, "src/app/order-list/order-list.component.ts", "").unwrap();
        assert!(root.join("src/app/order-list").is_dir());
        create_dir(&root, "src/Orders/Queries").unwrap();
        assert!(root.join("src/Orders/Queries").is_dir());

        assert_eq!(
            create_file(&root, "src/Order.cs", "x").unwrap_err().code,
            ErrorCode::AlreadyExists
        );
        assert_eq!(
            create_dir(&root, "src").unwrap_err().code,
            ErrorCode::AlreadyExists
        );
        assert_eq!(
            create_file(&root, "src/a:b.cs", "").unwrap_err().code,
            ErrorCode::InvalidName
        );
        for path in ["../out.cs", "src/../../out.cs", ""] {
            assert_eq!(
                create_file(&root, path, "").unwrap_err().code,
                ErrorCode::OutsideWorkspace,
                "{path}"
            );
        }
        assert!(!dir.path().join("out.cs").exists());

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.path(), root.join("up")).unwrap();
            assert_eq!(
                create_file(&root, "up/evil.cs", "").unwrap_err().code,
                ErrorCode::OutsideWorkspace
            );
            assert_eq!(
                create_dir(&root, "up/new/deeper").unwrap_err().code,
                ErrorCode::OutsideWorkspace
            );
            assert!(!dir.path().join("evil.cs").exists());
            assert!(!dir.path().join("new").exists());
        }
    }

    #[test]
    fn renames_and_moves_without_replacing() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("src/Orders")).unwrap();
        std::fs::write(root.join("src/Order.cs"), "a").unwrap();
        std::fs::write(root.join("src/Product.cs"), "b").unwrap();

        rename(root, "src/Order.cs", "src/Orders/PurchaseOrder.cs").unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("src/Orders/PurchaseOrder.cs")).unwrap(),
            "a"
        );
        assert_eq!(
            rename(root, "src/Product.cs", "src/Orders/PurchaseOrder.cs")
                .unwrap_err()
                .code,
            ErrorCode::AlreadyExists
        );
        // A change of case only.
        rename(root, "src/Product.cs", "src/product.cs").unwrap();
        assert!(std::fs::read_dir(root.join("src"))
            .unwrap()
            .any(|e| e.unwrap().file_name() == "product.cs"));
        assert_eq!(
            rename(root, "src/Orders", "src/Orders/Inner")
                .unwrap_err()
                .code,
            ErrorCode::IntoItself
        );
        assert_eq!(
            rename(root, "src/product.cs", "src/bad?.cs")
                .unwrap_err()
                .code,
            ErrorCode::InvalidName
        );
        assert_eq!(
            rename(root, "missing.cs", "other.cs").unwrap_err().code,
            ErrorCode::NotFound
        );
        assert_eq!(
            rename(root, "src/product.cs", "../product.cs")
                .unwrap_err()
                .code,
            ErrorCode::OutsideWorkspace
        );
    }

    #[test]
    fn finds_free_names() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("Order.cs"), "").unwrap();
        std::fs::write(root.join("Order (2).cs"), "").unwrap();
        std::fs::write(root.join(".gitignore"), "").unwrap();
        std::fs::create_dir(root.join("v1.2")).unwrap();
        assert_eq!(free_name(root, "New.cs", false), "New.cs");
        assert_eq!(free_name(root, "Order.cs", false), "Order (3).cs");
        assert_eq!(free_name(root, "Order (2).cs", false), "Order (3).cs");
        assert_eq!(free_name(root, ".gitignore", false), ".gitignore (2)");
        assert_eq!(free_name(root, "v1.2", true), "v1.2 (2)");
    }

    #[test]
    fn pastes_and_drops_with_free_names() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("src/Orders/Queries")).unwrap();
        std::fs::create_dir_all(root.join("tests")).unwrap();
        std::fs::write(root.join("src/Order.cs"), "order").unwrap();
        std::fs::write(root.join("src/Orders/Queries/Get.cs"), "get").unwrap();

        // Copy in the same folder: a free name.
        let copied = transfer(root, &["src/Order.cs".to_owned()], "src", true).unwrap();
        assert_eq!(copied, ["src/Order (2).cs"]);
        assert_eq!(
            std::fs::read_to_string(root.join("src/Order (2).cs")).unwrap(),
            "order"
        );
        // A folder with its content.
        let copied = transfer(root, &["src/Orders".to_owned()], "tests", true).unwrap();
        assert_eq!(copied, ["tests/Orders"]);
        assert_eq!(
            std::fs::read_to_string(root.join("tests/Orders/Queries/Get.cs")).unwrap(),
            "get"
        );
        // Move to the root, then a move in place changes nothing.
        let moved = transfer(root, &["src/Order (2).cs".to_owned()], "", false).unwrap();
        assert_eq!(moved, ["Order (2).cs"]);
        assert!(!root.join("src/Order (2).cs").exists());
        let same = transfer(root, &["Order (2).cs".to_owned()], "", false).unwrap();
        assert_eq!(same, ["Order (2).cs"]);
        // A move onto an existing name keeps both.
        let moved = transfer(root, &["tests/Orders".to_owned()], "src", false).unwrap();
        assert_eq!(moved, ["src/Orders (2)"]);
        assert_eq!(
            transfer(
                root,
                &["src/Orders".to_owned()],
                "src/Orders/Queries",
                false
            )
            .unwrap_err()
            .code,
            ErrorCode::IntoItself
        );
        assert_eq!(
            transfer(root, &["../x".to_owned()], "src", true)
                .unwrap_err()
                .code,
            ErrorCode::OutsideWorkspace
        );
    }

    #[test]
    fn deletes_inside_the_root_only() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        std::fs::create_dir_all(root.join("src/Orders")).unwrap();
        std::fs::write(root.join("src/Orders/Order.cs"), "").unwrap();
        std::fs::write(root.join("a.txt"), "").unwrap();
        let outside = dir.path().join("keep.txt");
        std::fs::write(&outside, "").unwrap();

        delete(&root, &["src/Orders".to_owned(), "a.txt".to_owned()]).unwrap();
        assert!(!root.join("src/Orders").exists());
        assert!(!root.join("a.txt").exists());
        assert!(root.join("src").is_dir());
        for path in ["", "../keep.txt"] {
            assert_eq!(
                delete(&root, &[path.to_owned()]).unwrap_err().code,
                ErrorCode::OutsideWorkspace,
                "{path}"
            );
            // Refused before anything reaches the system trash.
            assert_eq!(
                trash(&root, &[path.to_owned()]).unwrap_err().code,
                ErrorCode::OutsideWorkspace,
                "{path}"
            );
        }
        assert!(outside.exists());
        assert!(root.exists());
    }
}
