//! Finding the `dotnet` executable and its SDKs: `DOTNET_ROOT`, `PATH`, then the usual
//! installation folders. The SDK is never bundled (ADR 0007).

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Serialize;

/// Name of the executable on this platform.
pub const EXECUTABLE: &str = if cfg!(windows) {
    "dotnet.exe"
} else {
    "dotnet"
};

/// A `dotnet` installation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DotnetInstall {
    /// The `dotnet` executable, links resolved.
    pub executable: PathBuf,
    /// Its directory (`sdk/`, `shared/`…), the value of `DOTNET_ROOT` for the processes started.
    pub root: PathBuf,
    /// Installed SDK versions, oldest first (`dotnet --list-sdks`); empty for a runtime alone.
    pub sdks: Vec<String>,
}

impl DotnetInstall {
    /// Folder of the SDKs: its modification time changes when an SDK is installed or removed.
    pub fn sdk_dir(&self) -> PathBuf {
        self.root.join("sdk")
    }

    /// Versions of the .NET runtime (`Microsoft.NETCore.App`) installed with this `dotnet`,
    /// read from its folders (no process started).
    pub fn runtimes(&self) -> Vec<String> {
        let dir = self.root.join("shared").join("Microsoft.NETCore.App");
        let mut versions: Vec<String> = std::fs::read_dir(dir)
            .map(|entries| {
                entries
                    .filter_map(Result::ok)
                    .filter_map(|e| e.file_name().into_string().ok())
                    .filter(|v| v.chars().next().is_some_and(|c| c.is_ascii_digit()))
                    .collect()
            })
            .unwrap_or_default();
        versions.sort_by_key(|v| version_key(v));
        versions
    }

    /// A runtime can run an application built for `required` (`10.0`) with the
    /// `rollForward: Major` policy: same or newer version.
    pub fn runs(&self, required: &str) -> bool {
        let required = version_key(required);
        self.runtimes()
            .iter()
            .any(|v| version_key(v)[..2] >= required[..2])
    }
}

/// `10.0.14-preview.1` → `[10, 0, 14]`, for comparisons.
pub(crate) fn version_key(version: &str) -> [u32; 3] {
    let mut key = [0; 3];
    let numbers = version.split(['-', '+']).next().unwrap_or_default();
    for (slot, part) in key.iter_mut().zip(numbers.split('.')) {
        *slot = part.parse().unwrap_or(0);
    }
    key
}

/// Environment of every `dotnet` process Baku starts: no telemetry, no banner.
pub(crate) fn quiet(command: &mut Command) -> &mut Command {
    command
        .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
        .env("DOTNET_NOLOGO", "1")
        .env("DOTNET_SKIP_FIRST_TIME_EXPERIENCE", "1")
        .env("DOTNET_CLI_UI_LANGUAGE", "en");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: no console flashing for a background process.
        command.creation_flags(0x0800_0000);
    }
    command
}

/// Places where `dotnet` may be, in order of preference.
pub fn candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    let env = |name: &str| std::env::var_os(name).filter(|v| !v.is_empty());
    // Set by the .NET CLI for the processes it starts (Baku launched from `dotnet run`…).
    if let Some(host) = env("DOTNET_HOST_PATH") {
        out.push(PathBuf::from(host));
    }
    for name in ["DOTNET_ROOT", "DOTNET_ROOT_X64", "DOTNET_ROOT_ARM64"] {
        if let Some(root) = env(name) {
            out.push(PathBuf::from(root).join(EXECUTABLE));
        }
    }
    if let Some(path) = env("PATH") {
        out.extend(std::env::split_paths(&path).map(|dir| dir.join(EXECUTABLE)));
    }
    let home = env(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    if cfg!(windows) {
        for name in ["ProgramFiles", "ProgramW6432"] {
            if let Some(dir) = env(name) {
                out.push(PathBuf::from(dir).join("dotnet").join(EXECUTABLE));
            }
        }
        if let Some(local) = env("LOCALAPPDATA") {
            out.push(
                PathBuf::from(local)
                    .join("Microsoft")
                    .join("dotnet")
                    .join(EXECUTABLE),
            );
        }
    } else {
        for dir in [
            "/usr/local/share/dotnet",
            "/opt/homebrew/opt/dotnet/libexec",
            "/usr/local/opt/dotnet/libexec",
            "/usr/share/dotnet",
            "/usr/lib/dotnet",
            "/usr/lib64/dotnet",
            "/opt/dotnet",
            "/snap/dotnet-sdk/current",
        ] {
            out.push(Path::new(dir).join(EXECUTABLE));
        }
    }
    if let Some(home) = home {
        out.push(home.join(".dotnet").join(EXECUTABLE));
    }
    out
}

/// Versions printed by `dotnet --list-sdks` (`8.0.133 [/usr/lib/dotnet/sdk]`).
pub fn parse_sdk_list(text: &str) -> Vec<String> {
    text.lines()
        .filter_map(|line| line.split_whitespace().next())
        .filter(|v| v.chars().next().is_some_and(|c| c.is_ascii_digit()))
        .map(str::to_owned)
        .collect()
}

fn list_sdks(executable: &Path) -> Vec<String> {
    let output = quiet(Command::new(executable).arg("--list-sdks"))
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output();
    match output {
        Ok(output) if output.status.success() => {
            parse_sdk_list(&String::from_utf8_lossy(&output.stdout))
        }
        _ => Vec::new(),
    }
}

/// The first installation found with an SDK, else the first `dotnet` found (runtime only), else
/// `None`. Starts `dotnet --list-sdks` (about 50 ms): call it off the UI thread, once.
pub fn locate() -> Option<DotnetInstall> {
    let mut seen = Vec::new();
    let mut runtime_only = None;
    for candidate in candidates() {
        if !candidate.is_file() {
            continue;
        }
        // In the usual form: netcoredbg and the programs it starts are given this path.
        let executable = crate::paths::canonical(&candidate);
        if seen.contains(&executable) {
            continue;
        }
        seen.push(executable.clone());
        let root = executable.parent().map(Path::to_owned).unwrap_or_default();
        let install = DotnetInstall {
            sdks: list_sdks(&executable),
            executable,
            root,
        };
        if !install.sdks.is_empty() {
            return Some(install);
        }
        runtime_only.get_or_insert(install);
    }
    runtime_only
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_sdk_list() {
        let text = "8.0.133 [/usr/lib/dotnet/sdk]\r\n10.0.100-rc.2.25502.107 [C:\\Program Files\\dotnet\\sdk]\n\nwarning\n";
        assert_eq!(
            parse_sdk_list(text),
            vec!["8.0.133", "10.0.100-rc.2.25502.107"]
        );
    }

    #[test]
    fn lists_runtimes_from_the_folders() {
        let temp = tempfile::tempdir().unwrap();
        let shared = temp.path().join("shared").join("Microsoft.NETCore.App");
        for version in ["10.0.14", "8.0.33", "9.0.0-rc.1"] {
            std::fs::create_dir_all(shared.join(version)).unwrap();
        }
        let install = DotnetInstall {
            executable: temp.path().join(EXECUTABLE),
            root: temp.path().to_owned(),
            sdks: vec![],
        };
        assert_eq!(install.runtimes(), ["8.0.33", "9.0.0-rc.1", "10.0.14"]);
        assert!(install.runs("8.0") && install.runs("10.0"));
        assert!(!install.runs("11.0"));
    }

    #[test]
    fn candidates_end_with_the_usual_folders() {
        let all = candidates();
        assert!(all.iter().all(|p| p.ends_with(EXECUTABLE)));
        assert!(!all.is_empty());
    }
}
