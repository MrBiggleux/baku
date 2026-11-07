//! Tools of the machine for Rust and C/C++ (ADR 0020, ADR 0007): `cargo`, `rust-analyzer`,
//! `clangd`, `cmake` and `ctest`, found on the `PATH` and in their usual folders (rustup's
//! `~/.cargo/bin`, LLVM's installer, Homebrew's keg-only LLVM, Visual Studio's bundled clangd).
//! Nothing is downloaded: rustup installs rust-analyzer matched to the toolchain, and the
//! machine's LLVM gives clangd (Settings › Prerequisites has the commands).

use std::path::{Path, PathBuf};

use crate::prerequisites::{output, usual_folders, which};
use crate::{Error, ErrorCode};

/// The Rust and C/C++ projects of a workspace, for the Tasks panel.
#[derive(Debug, Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeProjects {
    pub cargo: Vec<crate::cargo::CargoWorkspace>,
    /// `Cargo.toml` files were found but could not be read (no cargo on the machine).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cargo_error: Option<Error>,
    pub cmake: Vec<crate::cmake::CmakeProject>,
}

/// Cargo workspaces and CMake projects of a workspace (each search on its own).
pub fn projects(root: &Path) -> Result<NativeProjects, Error> {
    let cmake = crate::cmake::discover(root)?;
    let (cargo, cargo_error) = match crate::cargo::discover(root) {
        Ok(found) => (found, None),
        Err(error) => (Vec::new(), Some(error)),
    };
    Ok(NativeProjects {
        cargo,
        cargo_error,
        cmake,
    })
}

fn missing(id: &str) -> Error {
    Error::new(ErrorCode::NativeToolMissing).subject(id)
}

/// `cargo`, or `native-tool-missing` (subject `cargo`).
pub fn cargo() -> Result<PathBuf, Error> {
    which("cargo", &usual_folders()).ok_or_else(|| missing("cargo"))
}

/// `cmake`, or `native-tool-missing` (subject `cmake`).
pub fn cmake() -> Result<PathBuf, Error> {
    which("cmake", &usual_folders()).ok_or_else(|| missing("cmake"))
}

/// Whether a program answers `--version` (rustup's proxies exist for every component, and
/// fail when the component is not installed: `rust-analyzer` before `rustup component add`).
fn answers(program: &Path) -> bool {
    output(program, &["--version"])
        .is_some_and(|text| crate::prerequisites::parse_version(&text).is_some())
}

/// rust-analyzer: the toolchain's (`rustup which rust-analyzer`), else one on the `PATH` that
/// works; `native-tool-missing` (subject `rust-analyzer`) otherwise.
pub fn rust_analyzer() -> Result<PathBuf, Error> {
    let folders = usual_folders();
    if let Some(rustup) = which("rustup", &folders) {
        if let Some(path) = output(&rustup, &["which", "rust-analyzer"])
            .map(|text| PathBuf::from(text.trim()))
            .filter(|path| path.is_file())
        {
            return Ok(path);
        }
    }
    which("rust-analyzer", &folders)
        .filter(|path| answers(path))
        .ok_or_else(|| missing("rust-analyzer"))
}

/// clangd: on the `PATH` or LLVM's folders, `xcrun --find clangd` on macOS (Xcode's command
/// line tools), the one Visual Studio installs with its "C++ Clang tools" on Windows.
pub fn clangd() -> Result<PathBuf, Error> {
    let mut folders = usual_folders();
    if cfg!(windows) {
        folders.extend(visual_studio_llvm());
    }
    if let Some(found) = which("clangd", &folders).filter(|p| answers(p)) {
        return Ok(found);
    }
    if cfg!(target_os = "macos") {
        if let Some(path) = output(Path::new("xcrun"), &["--find", "clangd"])
            .map(|text| PathBuf::from(text.trim()))
            .filter(|path| path.is_file())
        {
            return Ok(path);
        }
    }
    Err(missing("clangd"))
}

/// `VC/Tools/Llvm/x64/bin` of the Visual Studio installations (vswhere).
fn visual_studio_llvm() -> Vec<PathBuf> {
    let Some(vswhere) = std::env::var_os("ProgramFiles(x86)").map(|dir| {
        PathBuf::from(dir)
            .join("Microsoft Visual Studio")
            .join("Installer")
            .join("vswhere.exe")
    }) else {
        return Vec::new();
    };
    output(
        &vswhere,
        &["-all", "-products", "*", "-property", "installationPath"],
    )
    .map(|text| {
        text.lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(|dir| {
                Path::new(dir)
                    .join("VC")
                    .join("Tools")
                    .join("Llvm")
                    .join("x64")
                    .join("bin")
            })
            .collect()
    })
    .unwrap_or_default()
}

/// Folders a build writes `compile_commands.json` into, below a CMake source folder.
const BUILD_DIRS: &[&str] = &[
    "build",
    "out/build",
    "cmake-build-debug",
    "cmake-build-release",
];

/// The folder of the `compile_commands.json` clangd should read for a workspace: the root's
/// own, else the most recent one of the usual build folders (one level of presets below
/// `out/build/<preset>` or `build/<preset>` too).
pub fn compile_commands_dir(root: &Path) -> Option<PathBuf> {
    if root.join("compile_commands.json").is_file() {
        return Some(root.to_owned());
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    for dir in BUILD_DIRS.iter().map(|d| root.join(d)) {
        candidates.push(dir.clone());
        if let Ok(children) = std::fs::read_dir(&dir) {
            candidates.extend(children.flatten().map(|e| e.path()).filter(|p| p.is_dir()));
        }
    }
    candidates
        .into_iter()
        .filter_map(|dir| {
            let modified = dir
                .join("compile_commands.json")
                .metadata()
                .and_then(|m| m.modified())
                .ok()?;
            Some((modified, dir))
        })
        .max_by_key(|(modified, _)| *modified)
        .map(|(_, dir)| dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_newest_compile_commands() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert!(compile_commands_dir(root).is_none());
        std::fs::create_dir_all(root.join("out/build/x64-debug")).unwrap();
        std::fs::write(root.join("out/build/x64-debug/compile_commands.json"), "[]").unwrap();
        assert_eq!(
            compile_commands_dir(root).unwrap(),
            root.join("out/build/x64-debug")
        );
        std::fs::write(root.join("compile_commands.json"), "[]").unwrap();
        assert_eq!(compile_commands_dir(root).unwrap(), root);
    }
}
