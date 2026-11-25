//! What Baku and the projects need on the machine (Settings › Prerequisites): the .NET SDKs,
//! Node.js and its package managers, Git, Docker (Aspire's containers), `dotnet-ef`, IIS Express
//! and WSL on Windows. Each tool is found on the `PATH` (and in its usual install folders) and
//! asked its version (`--version`, a few seconds at most). The installs themselves are commands
//! the UI runs in a terminal (winget, Homebrew, apt, corepack, `dotnet tool`).

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;

/// A tool and what was found of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Probe {
    /// `dotnet`, `node`, `npm`, `yarn`, `pnpm`, `git`, `docker`, `dotnet-ef`, `iis-express`, `wsl`;
    /// Rust and C/C++ (ADR 0021): `cargo`, `cmake`, `cpp` (clang, gcc or MSVC's cl),
    /// `rust-analyzer`, `clangd`.
    pub id: String,
    pub found: bool,
    /// Its version (`9.0.100`), when it gave one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// Where it is.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// Other versions (the installed .NET SDKs).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub versions: Vec<String>,
}

impl Probe {
    fn missing(id: &str) -> Self {
        Self {
            id: id.into(),
            found: false,
            version: None,
            path: None,
            versions: Vec::new(),
        }
    }
}

/// How long a tool may take to tell its version.
const VERSION_TIMEOUT: Duration = Duration::from_secs(8);

/// The first `x.y[.z]` of a text (`git version 2.47.1.windows.1` → `2.47.1`).
pub fn parse_version(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit()
            && (i == 0 || bytes[i - 1] == b'v' || !bytes[i - 1].is_ascii_alphanumeric())
        {
            let start = i;
            let mut dots = 0;
            while i < bytes.len()
                && (bytes[i].is_ascii_digit()
                    || (bytes[i] == b'.' && i + 1 < bytes.len() && bytes[i + 1].is_ascii_digit()))
            {
                if bytes[i] == b'.' {
                    dots += 1;
                    if dots == 3 {
                        break;
                    }
                }
                i += 1;
            }
            if dots >= 1 {
                return Some(text[start..i].to_owned());
            }
        }
        i += 1;
    }
    None
}

/// A program on the `PATH` (with `PATHEXT` on Windows), or in one of `extra` folders.
pub fn which(name: &str, extra: &[PathBuf]) -> Option<PathBuf> {
    let extensions: Vec<String> = if cfg!(windows) {
        std::env::var("PATHEXT")
            .unwrap_or_else(|_| ".EXE;.CMD;.BAT".into())
            .split(';')
            .filter(|e| !e.is_empty())
            .map(|e| e.to_ascii_lowercase())
            .collect()
    } else {
        vec![String::new()]
    };
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .chain(extra.iter().cloned())
        .flat_map(|dir| {
            extensions
                .iter()
                .map(move |ext| dir.join(format!("{name}{ext}")))
        })
        .find(|candidate| candidate.is_file())
}

/// Runs `program args` and returns its output (stdout, else stderr) within the timeout.
pub(crate) fn output(program: &Path, args: &[&str]) -> Option<String> {
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
        .env("DOTNET_NOLOGO", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: no console flashes for a `.cmd` (npm, yarn, pnpm).
        command.creation_flags(0x0800_0000);
    }
    let mut child = command.spawn().ok()?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() < VERSION_TIMEOUT => {
                std::thread::sleep(Duration::from_millis(20))
            }
            _ => {
                let _ = child.kill();
                return None;
            }
        }
    }
    let out = child.wait_with_output().ok()?;
    let text = String::from_utf8_lossy(if out.stdout.is_empty() {
        &out.stderr
    } else {
        &out.stdout
    })
    .into_owned();
    Some(text)
}

/// A tool found on the `PATH`, with its version.
fn probe(id: &str, name: &str, args: &[&str], extra: &[PathBuf]) -> Probe {
    match which(name, extra) {
        Some(path) => Probe {
            id: id.into(),
            found: true,
            version: output(&path, args).as_deref().and_then(parse_version),
            path: Some(path.display().to_string()),
            versions: Vec::new(),
        },
        None => Probe::missing(id),
    }
}

/// Folders where the tools are installed without being on the `PATH` (a GUI app on macOS
/// starts without the shell's `PATH`).
pub(crate) fn usual_folders() -> Vec<PathBuf> {
    let mut folders = Vec::new();
    let home =
        std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    if cfg!(windows) {
        for var in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(dir) = std::env::var_os(var).map(PathBuf::from) {
                folders.push(dir.join("nodejs"));
                folders.push(dir.join("Git").join("cmd"));
                folders.push(
                    dir.join("Docker")
                        .join("Docker")
                        .join("resources")
                        .join("bin"),
                );
                folders.push(dir.join("dotnet"));
                // Rust and C/C++ (ADR 0021): LLVM's and CMake's installers.
                folders.push(dir.join("LLVM").join("bin"));
                folders.push(dir.join("CMake").join("bin"));
            }
        }
        if let Some(appdata) = std::env::var_os("APPDATA").map(PathBuf::from) {
            folders.push(appdata.join("npm"));
        }
    } else {
        folders.extend(
            [
                "/opt/homebrew/bin",
                "/usr/local/bin",
                "/usr/bin",
                "/usr/share/dotnet",
                // Homebrew's LLVM (clangd) is keg-only: not linked into bin.
                "/opt/homebrew/opt/llvm/bin",
                "/usr/local/opt/llvm/bin",
            ]
            .map(PathBuf::from),
        );
    }
    if let Some(home) = home {
        folders.push(home.join(".dotnet").join("tools"));
        folders.push(home.join(".dotnet"));
        folders.push(home.join(".cargo").join("bin"));
    }
    folders
}

/// IIS Express (`iisexpress.exe`), on Windows only.
pub fn iis_express() -> Option<PathBuf> {
    if !cfg!(windows) {
        return None;
    }
    ["ProgramFiles", "ProgramFiles(x86)"]
        .iter()
        .filter_map(|var| std::env::var_os(var).map(PathBuf::from))
        .map(|dir| dir.join("IIS Express").join("iisexpress.exe"))
        .find(|p| p.is_file())
}

/// A tool found at `path` (or not), asked its version.
fn found_at(id: &str, path: Option<PathBuf>) -> Probe {
    match path {
        Some(path) => Probe {
            id: id.into(),
            found: true,
            version: output(&path, &["--version"]).and_then(|t| parse_version(&t)),
            path: Some(path.display().to_string()),
            versions: Vec::new(),
        },
        None => Probe::missing(id),
    }
}

/// A probe of one tool, given the usual folders.
type Job = Box<dyn FnOnce(&[PathBuf]) -> Probe + Send>;

/// Every tool of the list, probed in parallel.
pub fn check() -> Vec<Probe> {
    let extra = usual_folders();
    let jobs: Vec<Job> = vec![
        Box::new(|extra| {
            let mut found = probe("dotnet", "dotnet", &["--version"], extra);
            if let Some(path) = found.path.clone() {
                found.versions = output(Path::new(&path), &["--list-sdks"])
                    .map(|text| crate::dotnet::parse_sdk_list(&text))
                    .unwrap_or_default();
            }
            found
        }),
        Box::new(|extra| probe("node", "node", &["--version"], extra)),
        Box::new(|extra| probe("npm", "npm", &["--version"], extra)),
        Box::new(|extra| probe("yarn", "yarn", &["--version"], extra)),
        Box::new(|extra| probe("pnpm", "pnpm", &["--version"], extra)),
        Box::new(|extra| probe("git", "git", &["--version"], extra)),
        Box::new(|extra| probe("docker", "docker", &["--version"], extra)),
        Box::new(|extra| probe("dotnet-ef", "dotnet-ef", &["--version"], extra)),
        // T4 text templates: dotnet-t4's `t4` (its version is in its help).
        Box::new(|extra| probe("dotnet-t4", "t4", &["--help"], extra)),
        Box::new(|_| match iis_express() {
            Some(path) => Probe {
                id: "iis-express".into(),
                found: true,
                version: None,
                path: Some(path.display().to_string()),
                versions: Vec::new(),
            },
            None => Probe::missing("iis-express"),
        }),
        Box::new(|extra| {
            let mut extra = extra.to_vec();
            if let Some(home) = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
            {
                extra.push(PathBuf::from(home).join(".cargo").join("bin"));
            }
            probe("cargo", "cargo", &["--version"], &extra)
        }),
        Box::new(|extra| probe("cmake", "cmake", &["--version"], extra)),
        Box::new(|extra| {
            let found = probe("cpp", "clang++", &["--version"], extra);
            if found.found {
                return found;
            }
            let found = probe("cpp", "g++", &["--version"], extra);
            if found.found || !cfg!(windows) {
                return found;
            }
            // MSVC: `cl` is on the PATH of a Developer prompt only; vswhere finds Build Tools.
            let vswhere = std::env::var_os("ProgramFiles(x86)").map(|dir| {
                PathBuf::from(dir)
                    .join("Microsoft Visual Studio")
                    .join("Installer")
                    .join("vswhere.exe")
            });
            match vswhere.filter(|p| p.is_file()).and_then(|p| {
                output(
                    &p,
                    &[
                        "-latest",
                        "-products",
                        "*",
                        "-requires",
                        "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
                        "-property",
                        "installationVersion",
                    ],
                )
            }) {
                Some(version) if !version.trim().is_empty() => Probe {
                    id: "cpp".into(),
                    found: true,
                    version: parse_version(&version),
                    path: Some("MSVC (Visual Studio Build Tools)".into()),
                    versions: Vec::new(),
                },
                _ => found,
            }
        }),
        // Language servers of Rust and C/C++ (ADR 0021), found as Baku starts them.
        Box::new(|_| found_at("rust-analyzer", crate::native::rust_analyzer().ok())),
        Box::new(|_| found_at("clangd", crate::native::clangd().ok())),
        Box::new(|extra| {
            if cfg!(windows) {
                probe("wsl", "wsl", &["--version"], extra)
            } else {
                Probe::missing("wsl")
            }
        }),
    ];
    std::thread::scope(|scope| {
        let handles: Vec<_> = jobs
            .into_iter()
            .map(|job| {
                let extra = &extra;
                scope.spawn(move || job(extra))
            })
            .collect();
        handles.into_iter().filter_map(|h| h.join().ok()).collect()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_versions() {
        assert_eq!(parse_version("v22.11.0\n").as_deref(), Some("22.11.0"));
        assert_eq!(
            parse_version("git version 2.47.1.windows.1").as_deref(),
            Some("2.47.1")
        );
        assert_eq!(
            parse_version("Docker version 27.3.1, build ce12230").as_deref(),
            Some("27.3.1")
        );
        assert_eq!(
            parse_version("Entity Framework Core .NET Command-line Tools\n9.0.10").as_deref(),
            Some("9.0.10")
        );
        assert_eq!(parse_version("10.9.2").as_deref(), Some("10.9.2"));
        assert_eq!(parse_version("no version"), None);
    }

    #[test]
    fn finds_a_program_in_extra_folders() {
        let dir = tempfile::tempdir().unwrap();
        let name = if cfg!(windows) {
            "baku-probe.exe"
        } else {
            "baku-probe"
        };
        std::fs::write(dir.path().join(name), "").unwrap();
        assert!(which("baku-probe", &[dir.path().to_path_buf()]).is_some());
        assert!(which("baku-missing-tool", &[dir.path().to_path_buf()]).is_none());
    }

    #[test]
    fn checks_every_tool() {
        let probes = check();
        let ids: Vec<&str> = probes.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(
            ids,
            [
                "dotnet",
                "node",
                "npm",
                "yarn",
                "pnpm",
                "git",
                "docker",
                "dotnet-ef",
                "dotnet-t4",
                "iis-express",
                "cargo",
                "cmake",
                "cpp",
                "rust-analyzer",
                "clangd",
                "wsl"
            ]
        );
    }
}
