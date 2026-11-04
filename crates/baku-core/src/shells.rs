//! Shells offered by the integrated terminal, detected per operating system.
//!
//! - Windows: cmd, Windows PowerShell, PowerShell 7 (`pwsh`, from `PATH` and Program Files), Git
//!   Bash (usual install locations and `git.exe` on the `PATH`), WSL distributions
//!   (`wsl.exe -l -q`).
//! - macOS and Linux: `$SHELL`, then bash, zsh, fish and pwsh when `/etc/shells` lists them.
//!
//! Detection itself is split into pure functions (parsing, candidate paths) tested with
//! fixtures, and a thin layer that reads the environment and the file system ([`detect`]).

use std::path::Path;

use serde::Serialize;

/// Family of a shell (icon, arguments, default rule).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ShellKind {
    Cmd,
    WindowsPowershell,
    Pwsh,
    GitBash,
    Wsl,
    Bash,
    Zsh,
    Fish,
    Sh,
    Other,
}

/// A shell the terminal can start.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shell {
    /// Stable identifier, saved in the settings (`pwsh`, `git-bash`, `wsl:Ubuntu`, `zsh`…).
    pub id: String,
    /// Name shown in the UI (a product name, not translated).
    pub name: String,
    /// Executable to start.
    pub program: String,
    pub args: Vec<String>,
    pub kind: ShellKind,
    /// Shell used when none is chosen (exactly one in a detected list).
    pub is_default: bool,
}

impl Shell {
    fn new(
        id: &str,
        name: &str,
        program: impl Into<String>,
        args: &[&str],
        kind: ShellKind,
    ) -> Self {
        Self {
            id: id.to_owned(),
            name: name.to_owned(),
            program: program.into(),
            args: args.iter().map(|a| (*a).to_owned()).collect(),
            kind,
            is_default: false,
        }
    }
}

/// Marks the default shell: the first of `preferred` found in the list, otherwise the first one.
fn mark_default(shells: &mut [Shell], preferred: &[&str]) {
    let index = preferred
        .iter()
        .find_map(|id| shells.iter().position(|s| s.id == *id))
        .unwrap_or(0);
    if let Some(shell) = shells.get_mut(index) {
        shell.is_default = true;
    }
}

/* ── Windows ─────────────────────────────────────────────────────────────── */

/// Output of `wsl.exe -l -q`: UTF-16LE (with or without BOM) by default, UTF-8 when
/// `WSL_UTF8=1`. Returns the distribution names, without NULs, BOM, blank lines nor the
/// internal Docker Desktop distributions (not interactive shells).
pub fn parse_wsl_list(bytes: &[u8]) -> Vec<String> {
    // UTF-16LE: ASCII names give a NUL every other byte.
    let utf16 = bytes.len() >= 2 && bytes.iter().skip(1).step_by(2).any(|b| *b == 0);
    let text = if utf16 {
        let units: Vec<u16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u16::from_le_bytes(*pair))
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    };
    text.lines()
        .map(|line| line.replace(['\u{feff}', '\0'], "").trim().to_owned())
        .filter(|name| !name.is_empty() && !name.starts_with("docker-desktop"))
        .collect()
}

/// What the Windows detection reads from the environment (paths without trailing `\`).
#[derive(Debug, Clone, Default)]
pub struct WindowsEnv {
    /// `%SystemRoot%` (`C:\Windows`).
    pub system_root: String,
    /// `%ProgramFiles%`, `%ProgramFiles(x86)%`, `%LOCALAPPDATA%`.
    pub program_files: Option<String>,
    pub program_files_x86: Option<String>,
    pub local_app_data: Option<String>,
    /// Directories of `%PATH%`, in order.
    pub path: Vec<String>,
}

/// Joins Windows path parts with `\`, whatever the host (the tests run everywhere).
fn win_join(base: &str, rest: &str) -> String {
    format!("{}\\{}", base.trim_end_matches(['\\', '/']), rest)
}

/// Parent directory of a Windows path (`C:\a\b` → `C:\a`).
fn win_parent(path: &str) -> Option<&str> {
    path.trim_end_matches('\\')
        .rsplit_once('\\')
        .map(|(dir, _)| dir)
}

/// First `name` found in the `PATH` directories.
fn find_in_path(env: &WindowsEnv, name: &str, exists: &dyn Fn(&str) -> bool) -> Option<String> {
    env.path
        .iter()
        .map(|dir| win_join(dir, name))
        .find(|candidate| exists(candidate))
}

/// Windows shells, from the environment, a file test and the WSL distributions. Default:
/// PowerShell 7 if installed, else Windows PowerShell.
pub fn windows_shells(
    env: &WindowsEnv,
    exists: &dyn Fn(&str) -> bool,
    wsl_distributions: &[String],
) -> Vec<Shell> {
    let mut shells = Vec::new();
    let system32 = win_join(&env.system_root, "System32");

    let cmd = win_join(&system32, "cmd.exe");
    if exists(&cmd) {
        shells.push(Shell::new(
            "cmd",
            "Command Prompt",
            cmd,
            &[],
            ShellKind::Cmd,
        ));
    }
    let powershell = win_join(&system32, "WindowsPowerShell\\v1.0\\powershell.exe");
    if exists(&powershell) {
        shells.push(Shell::new(
            "powershell",
            "Windows PowerShell",
            powershell,
            &["-NoLogo"],
            ShellKind::WindowsPowershell,
        ));
    }

    // PowerShell 7: PATH first (the user's choice), then the usual install folders.
    let pwsh = find_in_path(env, "pwsh.exe", exists).or_else(|| {
        [&env.program_files, &env.program_files_x86]
            .into_iter()
            .flatten()
            .flat_map(|dir| {
                ["PowerShell\\7\\pwsh.exe", "PowerShell\\7-preview\\pwsh.exe"]
                    .map(|rest| win_join(dir, rest))
            })
            .chain(
                env.local_app_data
                    .iter()
                    .map(|dir| win_join(dir, "Microsoft\\WindowsApps\\pwsh.exe")),
            )
            .find(|candidate| exists(candidate))
    });
    if let Some(pwsh) = pwsh {
        shells.push(Shell::new(
            "pwsh",
            "PowerShell",
            pwsh,
            &["-NoLogo"],
            ShellKind::Pwsh,
        ));
    }

    // Git Bash: `<Git>\bin\bash.exe`, never `System32\bash.exe` (the WSL launcher).
    let user_programs = env.local_app_data.as_ref().map(|d| win_join(d, "Programs"));
    let git_roots = [&env.program_files, &env.program_files_x86, &user_programs]
        .into_iter()
        .flatten()
        .map(|dir| win_join(dir, "Git"))
        // `git.exe` on the PATH is in `<Git>\cmd` (or `<Git>\bin`, `<Git>\mingw64\bin`).
        .chain(
            find_in_path(env, "git.exe", exists)
                .as_deref()
                .and_then(win_parent)
                .and_then(|dir| {
                    let root = win_parent(dir)?;
                    Some(if dir.to_ascii_lowercase().ends_with("mingw64\\bin") {
                        win_parent(root)?.to_owned()
                    } else {
                        root.to_owned()
                    })
                }),
        );
    if let Some(bash) = git_roots
        .map(|root| win_join(&root, "bin\\bash.exe"))
        .find(|candidate| exists(candidate))
    {
        shells.push(Shell::new(
            "git-bash",
            "Git Bash",
            bash,
            &["--login", "-i"],
            ShellKind::GitBash,
        ));
    }

    let wsl = win_join(&system32, "wsl.exe");
    for distribution in wsl_distributions {
        shells.push(Shell {
            id: format!("wsl:{distribution}"),
            name: format!("{distribution} (WSL)"),
            program: wsl.clone(),
            args: vec!["-d".to_owned(), distribution.clone()],
            kind: ShellKind::Wsl,
            is_default: false,
        });
    }

    mark_default(&mut shells, &["pwsh", "powershell", "cmd"]);
    shells
}

/* ── macOS and Linux ─────────────────────────────────────────────────────── */

/// Paths listed by `/etc/shells` (comments and blank lines skipped).
pub fn parse_etc_shells(text: &str) -> Vec<String> {
    text.lines()
        .map(|line| line.split('#').next().unwrap_or("").trim())
        .filter(|line| line.starts_with('/'))
        .map(str::to_owned)
        .collect()
}

/// Kind, identifier and name of a Unix shell from its file name; `None` for the shells the
/// terminal does not offer on its own (`rbash`, `dash`, `tmux`…).
fn unix_kind(program: &str) -> Option<(ShellKind, &'static str, &'static str)> {
    match Path::new(program).file_name()?.to_str()? {
        "bash" => Some((ShellKind::Bash, "bash", "bash")),
        "zsh" => Some((ShellKind::Zsh, "zsh", "zsh")),
        "fish" => Some((ShellKind::Fish, "fish", "fish")),
        "pwsh" => Some((ShellKind::Pwsh, "pwsh", "PowerShell")),
        "sh" => Some((ShellKind::Sh, "sh", "sh")),
        _ => None,
    }
}

/// Unix shells: `$SHELL` first (the default, even if it is not a known one), then bash, zsh,
/// fish and pwsh from `/etc/shells`, once each; `/bin/sh` when nothing else is found.
/// `login`: start them as login shells (macOS, like Terminal.app).
pub fn unix_shells(
    env_shell: Option<&str>,
    etc_shells: &str,
    exists: &dyn Fn(&str) -> bool,
    login: bool,
) -> Vec<Shell> {
    let mut shells: Vec<Shell> = Vec::new();
    let add = |shells: &mut Vec<Shell>, program: &str, from_env: bool| {
        if !exists(program) {
            return;
        }
        let (kind, id, name) = match unix_kind(program) {
            Some(known) => known,
            // An unusual `$SHELL` (nu, xonsh…) is still the user's choice.
            None if from_env => (ShellKind::Other, "", ""),
            None => return,
        };
        // `sh` only as a last resort.
        if kind == ShellKind::Sh && !from_env {
            return;
        }
        let file = Path::new(program)
            .file_name()
            .and_then(|f| f.to_str())
            .unwrap_or(program);
        let (id, name) = if kind == ShellKind::Other {
            (file, file)
        } else {
            (id, name)
        };
        if shells.iter().any(|s| s.id == id) {
            return;
        }
        let args: &[&str] = match kind {
            ShellKind::Pwsh => &["-NoLogo"],
            ShellKind::Bash | ShellKind::Zsh | ShellKind::Fish | ShellKind::Sh if login => &["-l"],
            _ => &[],
        };
        shells.push(Shell::new(id, name, program, args, kind));
    };
    if let Some(program) = env_shell.filter(|s| s.starts_with('/')) {
        add(&mut shells, program, true);
    }
    for program in parse_etc_shells(etc_shells) {
        add(&mut shells, &program, false);
    }
    if shells.is_empty() {
        add(&mut shells, "/bin/sh", true);
    }
    // The first one is `$SHELL` when it exists.
    mark_default(&mut shells, &[]);
    shells
}

/* ── Detection ───────────────────────────────────────────────────────────── */

/// Shells installed on this machine (reads the environment and the disk; on Windows, runs
/// `wsl.exe -l -q`): call it off the UI thread.
pub fn detect() -> Vec<Shell> {
    let exists = |path: &str| Path::new(path).is_file();
    if cfg!(windows) {
        let var = |name: &str| std::env::var(name).ok().filter(|v| !v.is_empty());
        let env = WindowsEnv {
            system_root: var("SystemRoot").unwrap_or_else(|| "C:\\Windows".to_owned()),
            program_files: var("ProgramFiles"),
            program_files_x86: var("ProgramFiles(x86)"),
            local_app_data: var("LOCALAPPDATA"),
            path: std::env::var_os("PATH")
                .map(|p| {
                    std::env::split_paths(&p)
                        .map(|d| d.to_string_lossy().into_owned())
                        .collect()
                })
                .unwrap_or_default(),
        };
        let wsl = win_join(&win_join(&env.system_root, "System32"), "wsl.exe");
        let distributions = if exists(&wsl) {
            wsl_distributions(&wsl)
        } else {
            Vec::new()
        };
        windows_shells(&env, &exists, &distributions)
    } else {
        let etc = std::fs::read_to_string("/etc/shells").unwrap_or_default();
        let env_shell = std::env::var("SHELL").ok();
        unix_shells(
            env_shell.as_deref(),
            &etc,
            &exists,
            cfg!(target_os = "macos"),
        )
    }
}

/// Distributions listed by `wsl.exe -l -q` (none when WSL is absent or has none).
fn wsl_distributions(wsl: &str) -> Vec<String> {
    let mut command = std::process::Command::new(wsl);
    command.args(["-l", "-q"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: no console flashing on screen.
        command.creation_flags(0x0800_0000);
    }
    match command.output() {
        Ok(output) if output.status.success() => parse_wsl_list(&output.stdout),
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utf16le(text: &str, bom: bool) -> Vec<u8> {
        let mut bytes = if bom { vec![0xff, 0xfe] } else { Vec::new() };
        for unit in text.encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        bytes
    }

    #[test]
    fn parses_wsl_output_in_utf16_and_utf8() {
        let fixture = utf16le("Ubuntu-24.04\r\ndocker-desktop\r\nDebian\r\n\r\n\0", true);
        assert_eq!(parse_wsl_list(&fixture), ["Ubuntu-24.04", "Debian"]);
        let no_bom = utf16le("Ubuntu\r\n", false);
        assert_eq!(parse_wsl_list(&no_bom), ["Ubuntu"]);
        // WSL_UTF8=1.
        assert_eq!(
            parse_wsl_list(b"Alpine\nkali-linux\n"),
            ["Alpine", "kali-linux"]
        );
        assert!(parse_wsl_list(b"").is_empty());
    }

    #[test]
    fn parses_etc_shells() {
        let fixture = "# /etc/shells: valid login shells\n/bin/sh\n\n/usr/bin/zsh # zsh\n/bin/bash\nnot-a-path\n";
        assert_eq!(
            parse_etc_shells(fixture),
            ["/bin/sh", "/usr/bin/zsh", "/bin/bash"]
        );
    }

    const ETC: &str = "# /etc/shells\n/bin/sh\n/bin/bash\n/usr/bin/bash\n/bin/rbash\n/usr/bin/dash\n/usr/bin/tmux\n/usr/bin/zsh\n/usr/bin/fish\n/opt/microsoft/powershell/7/pwsh\n";

    #[test]
    fn unix_shells_start_with_dollar_shell_and_skip_duplicates() {
        let shells = unix_shells(Some("/usr/bin/zsh"), ETC, &|_| true, false);
        let ids: Vec<_> = shells.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["zsh", "bash", "fish", "pwsh"]);
        assert!(shells[0].is_default);
        assert_eq!(shells.iter().filter(|s| s.is_default).count(), 1);
        assert_eq!(shells[1].program, "/bin/bash");
        assert_eq!(shells[3].args, ["-NoLogo"]);
        assert_eq!(shells[3].kind, ShellKind::Pwsh);
    }

    #[test]
    fn unix_shells_only_existing_ones_with_login_on_macos() {
        let exists = |p: &str| p == "/bin/bash" || p == "/usr/bin/fish";
        let shells = unix_shells(Some("/bin/zsh"), ETC, &exists, true);
        let ids: Vec<_> = shells.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["bash", "fish"]);
        assert!(shells[0].is_default);
        assert_eq!(shells[0].args, ["-l"]);
    }

    #[test]
    fn unix_shells_keep_an_unusual_dollar_shell_and_fall_back_to_sh() {
        let shells = unix_shells(Some("/usr/local/bin/nu"), "", &|_| true, false);
        assert_eq!(shells[0].id, "nu");
        assert_eq!(shells[0].kind, ShellKind::Other);
        let shells = unix_shells(None, "", &|p| p == "/bin/sh", false);
        assert_eq!(shells.len(), 1);
        assert_eq!(shells[0].kind, ShellKind::Sh);
        assert!(shells[0].is_default);
    }

    fn windows_env() -> WindowsEnv {
        WindowsEnv {
            system_root: "C:\\Windows".into(),
            program_files: Some("C:\\Program Files".into()),
            program_files_x86: Some("C:\\Program Files (x86)".into()),
            local_app_data: Some("C:\\Users\\ada\\AppData\\Local".into()),
            path: vec![
                "C:\\Windows\\System32".into(),
                "D:\\Tools\\Git\\cmd".into(),
                "C:\\Users\\ada\\.dotnet\\tools".into(),
            ],
        }
    }

    #[test]
    fn windows_shells_with_pwsh_git_bash_and_wsl() {
        let present = [
            "C:\\Windows\\System32\\cmd.exe",
            "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
            "C:\\Program Files\\PowerShell\\7\\pwsh.exe",
            "D:\\Tools\\Git\\cmd\\git.exe",
            "D:\\Tools\\Git\\bin\\bash.exe",
            // The WSL launcher must never be taken for Git Bash.
            "C:\\Windows\\System32\\bash.exe",
        ];
        let exists = |p: &str| present.contains(&p);
        let shells = windows_shells(&windows_env(), &exists, &["Ubuntu".to_owned()]);
        let ids: Vec<_> = shells.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["cmd", "powershell", "pwsh", "git-bash", "wsl:Ubuntu"]);
        let default: Vec<_> = shells.iter().filter(|s| s.is_default).collect();
        assert_eq!(default.len(), 1);
        assert_eq!(default[0].id, "pwsh");
        assert_eq!(
            shells[2].program,
            "C:\\Program Files\\PowerShell\\7\\pwsh.exe"
        );
        assert_eq!(shells[3].program, "D:\\Tools\\Git\\bin\\bash.exe");
        assert_eq!(shells[4].program, "C:\\Windows\\System32\\wsl.exe");
        assert_eq!(shells[4].args, ["-d", "Ubuntu"]);
        assert_eq!(shells[4].name, "Ubuntu (WSL)");
    }

    #[test]
    fn windows_default_is_windows_powershell_without_pwsh() {
        let present = [
            "C:\\Windows\\System32\\cmd.exe",
            "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
            "C:\\Program Files\\Git\\bin\\bash.exe",
        ];
        let exists = |p: &str| present.contains(&p);
        let shells = windows_shells(&windows_env(), &exists, &[]);
        let ids: Vec<_> = shells.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["cmd", "powershell", "git-bash"]);
        assert!(shells[1].is_default);
    }

    #[test]
    fn pwsh_from_the_path_wins_over_program_files() {
        let present = [
            "C:\\Users\\ada\\.dotnet\\tools\\pwsh.exe",
            "C:\\Program Files\\PowerShell\\7\\pwsh.exe",
        ];
        let exists = |p: &str| present.contains(&p);
        let shells = windows_shells(&windows_env(), &exists, &[]);
        assert_eq!(
            shells[0].program,
            "C:\\Users\\ada\\.dotnet\\tools\\pwsh.exe"
        );
        assert!(shells[0].is_default);
    }

    #[test]
    fn detects_at_least_one_shell_here() {
        let shells = detect();
        assert!(!shells.is_empty());
        assert_eq!(shells.iter().filter(|s| s.is_default).count(), 1);
    }

    #[test]
    fn serialises_in_camel_and_kebab_case() {
        let shell = Shell::new(
            "powershell",
            "Windows PowerShell",
            "p",
            &[],
            ShellKind::WindowsPowershell,
        );
        let json = serde_json::to_value(&shell).unwrap();
        assert_eq!(json["kind"], "windows-powershell");
        assert_eq!(json["isDefault"], false);
    }
}
