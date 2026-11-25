//! Paths handed to other programs. `std::fs::canonicalize` writes a Windows path in its
//! extended form (`\\?\C:\Program Files\dotnet\dotnet.exe`), which only the Unicode Win32 calls
//! accept: a program that builds a command line from it or opens files with the ANSI calls
//! fails, or stops without a word (netcoredbg loading the CoreCLR of the program it debugs).
//! Paths that leave Baku are written in the usual form.

use std::path::{Path, PathBuf};

/// A path without the `\\?\` prefix of a canonical Windows path (`\\?\UNC\…` kept: removing it
/// changes the meaning), as the `dunce` crate does.
pub fn simplified(path: PathBuf) -> PathBuf {
    let text = path.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC") => PathBuf::from(rest),
        _ => path,
    }
}

/// `canonicalize` (links and `..` resolved) in the usual form; the path itself when it fails.
pub fn canonical(path: &Path) -> PathBuf {
    simplified(std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_the_extended_prefix_only() {
        assert_eq!(
            simplified(PathBuf::from(r"\\?\C:\Program Files\dotnet\dotnet.exe")),
            PathBuf::from(r"C:\Program Files\dotnet\dotnet.exe")
        );
        assert_eq!(
            simplified(PathBuf::from(r"\\?\UNC\server\share")),
            PathBuf::from(r"\\?\UNC\server\share")
        );
        assert_eq!(
            simplified(PathBuf::from("/usr/lib/dotnet/dotnet")),
            PathBuf::from("/usr/lib/dotnet/dotnet")
        );
    }
}
