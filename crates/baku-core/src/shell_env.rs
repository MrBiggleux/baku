//! Environment of the user's login shell (macOS, Linux). An app started from the Finder, the
//! Dock or a desktop menu gets the minimal environment of launchd / the session
//! (`PATH=/usr/bin:/bin:/usr/sbin:/sbin` on macOS): no Homebrew, nvm, fnm, volta,
//! `~/.dotnet/tools`… A build whose MSBuild targets run `npm`, `sass` or `node` then fails
//! where it succeeds in a terminal or in an IDE that loads the shell environment (Rider,
//! VS Code). At start-up, Baku runs the user's shell once as an interactive login shell, reads
//! its environment and adds it to its own, inherited by every process it starts (builds, tasks,
//! terminals, language servers, debuggers).
//!
//! - Skipped on Windows, when Baku was started from a shell (`SHLVL` is set: the environment is
//!   already the shell's) and when `BAKU_SHELL_ENV=0`.
//! - `PATH` is replaced by the shell's; the other variables are only added when Baku has none
//!   (its own launch environment wins).
//! - The shell gets `BAKU_RESOLVING_ENVIRONMENT=1`, so that a startup file can skip slow or
//!   interactive steps (`[[ -n $BAKU_RESOLVING_ENVIRONMENT ]] && return`).
//! - A shell that does not answer within [`TIMEOUT`] is killed with its process group, and
//!   nothing changes.

use std::ffi::{OsStr, OsString};
use std::fmt;
use std::time::Duration;

/// `0` (or `false`, `off`) disables the loading.
pub const SWITCH_VARIABLE: &str = "BAKU_SHELL_ENV";

/// Set in the shell's environment while Baku reads it.
pub const RESOLVING_VARIABLE: &str = "BAKU_RESOLVING_ENVIRONMENT";

/// Longest wait for the shell (startup files with nvm or oh-my-zsh can take a second).
pub const TIMEOUT: Duration = Duration::from_secs(5);

/// Delimit the environment in the shell's output, since startup files may print text. Two
/// different markers, the end one searched from the end: the shell exports `_`, the last
/// argument of the previous command, which is the start marker.
const START: &str = "__BAKU_SHELL_ENV_START_8d1f__";
const END: &str = "__BAKU_SHELL_ENV_END_8d1f__";

/// Variables of the shell's session, never copied.
const IGNORED: &[&str] = &[
    "_",
    "PWD",
    "OLDPWD",
    "SHLVL",
    RESOLVING_VARIABLE,
    "TERM",
    "TERM_PROGRAM",
    "TERM_PROGRAM_VERSION",
    "TERM_SESSION_ID",
    "COLORTERM",
    "PS1",
    "PS2",
    "PROMPT",
];

/// What [`load_into_process`] did, for the log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    /// Not needed or disabled; the reason.
    Skipped(&'static str),
    /// Variables set from the shell (`PATH` included when it changed).
    Applied {
        shell: String,
        names: Vec<String>,
        millis: u128,
    },
    /// The shell failed, printed nothing usable or did not answer in time.
    Failed { shell: String, reason: String },
}

impl fmt::Display for Outcome {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Skipped(reason) => write!(f, "shell environment not loaded: {reason}"),
            Self::Applied {
                shell,
                names,
                millis,
            } => write!(
                f,
                "shell environment loaded from {shell} in {millis} ms: {} variable(s) set ({})",
                names.len(),
                names.join(", ")
            ),
            Self::Failed { shell, reason } => {
                write!(f, "shell environment not loaded from {shell}: {reason}")
            }
        }
    }
}

/// Loads the login shell's environment into this process. **Call it first in `main`, before
/// any other thread exists**: it changes the process environment.
pub fn load_into_process() -> Outcome {
    imp::load_into_process()
}

/// Variables of a shell's output (`START`, `env -0`, `END`); `None` without both markers.
pub fn parse(output: &[u8]) -> Option<Vec<(OsString, OsString)>> {
    let start = find(output, START.as_bytes())? + START.len();
    let end = start + rfind(&output[start..], END.as_bytes())?;
    Some(
        output[start..end]
            .split(|b| *b == 0)
            .filter_map(|entry| {
                let equal = entry.iter().position(|b| *b == b'=')?;
                (equal > 0).then(|| {
                    (
                        bytes_to_os(&entry[..equal]),
                        bytes_to_os(&entry[equal + 1..]),
                    )
                })
            })
            .collect(),
    )
}

/// Variables to set: `PATH` when different, the others when `current` has none.
pub fn changes(
    captured: Vec<(OsString, OsString)>,
    current: impl Fn(&OsStr) -> Option<OsString>,
) -> Vec<(OsString, OsString)> {
    captured
        .into_iter()
        .filter(|(name, value)| {
            if IGNORED
                .iter()
                .any(|ignored| OsStr::new(ignored) == name.as_os_str())
            {
                return false;
            }
            let existing = current(name);
            if name.as_os_str() == "PATH" {
                !value.is_empty() && existing.as_deref() != Some(value.as_os_str())
            } else {
                existing.is_none()
            }
        })
        .collect()
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn rfind(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).rposition(|w| w == needle)
}

#[cfg(unix)]
fn bytes_to_os(bytes: &[u8]) -> OsString {
    <OsStr as std::os::unix::ffi::OsStrExt>::from_bytes(bytes).to_owned()
}

#[cfg(not(unix))]
fn bytes_to_os(bytes: &[u8]) -> OsString {
    String::from_utf8_lossy(bytes).into_owned().into()
}

fn disabled(value: Option<OsString>) -> bool {
    value.is_some_and(|v| {
        let v = v.to_string_lossy().trim().to_ascii_lowercase();
        matches!(v.as_str(), "0" | "false" | "off" | "no")
    })
}

#[cfg(windows)]
mod imp {
    use super::Outcome;

    pub fn load_into_process() -> Outcome {
        Outcome::Skipped("not needed on Windows")
    }
}

#[cfg(unix)]
pub use imp::capture;

#[cfg(unix)]
mod imp {
    use std::ffi::OsString;
    use std::io::Read;
    use std::os::unix::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    use super::{
        changes, disabled, parse, Outcome, END, RESOLVING_VARIABLE, START, SWITCH_VARIABLE,
    };

    pub fn load_into_process() -> Outcome {
        if disabled(std::env::var_os(SWITCH_VARIABLE)) {
            return Outcome::Skipped("disabled by BAKU_SHELL_ENV");
        }
        if std::env::var_os("SHLVL").is_some() {
            return Outcome::Skipped("started from a shell");
        }
        let Some(shell) = user_shell() else {
            return Outcome::Skipped("no shell (SHELL is not set)");
        };
        let started = Instant::now();
        let shown = shell.display().to_string();
        match capture(&shell, super::TIMEOUT) {
            Ok(captured) => {
                let set = changes(captured, |name| std::env::var_os(name));
                for (name, value) in &set {
                    // Sound: called first in `main`, while this is the only thread (the reader
                    // thread of `capture` has ended: the output was read to its end).
                    std::env::set_var(name, value);
                }
                Outcome::Applied {
                    shell: shown,
                    names: set
                        .iter()
                        .map(|(name, _)| name.to_string_lossy().into_owned())
                        .collect(),
                    millis: started.elapsed().as_millis(),
                }
            }
            Err(reason) => Outcome::Failed {
                shell: shown,
                reason,
            },
        }
    }

    /// `SHELL`, else the platform's default shell.
    fn user_shell() -> Option<PathBuf> {
        std::env::var_os("SHELL")
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .or_else(|| cfg!(target_os = "macos").then(|| PathBuf::from("/bin/zsh")))
    }

    /// Environment of `shell` started as an interactive login shell (`-i -l -c`, understood by
    /// zsh, bash, fish, ksh, dash), within `timeout`.
    pub fn capture(shell: &Path, timeout: Duration) -> Result<Vec<(OsString, OsString)>, String> {
        let script = format!("printf '%s' {START}; /usr/bin/env -0; printf '%s' {END}");
        let mut command = Command::new(shell);
        command
            .args(["-i", "-l", "-c", &script])
            .env(RESOLVING_VARIABLE, "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            // Its own group: a timeout kills what the startup files started too.
            .process_group(0);
        let mut child = command.spawn().map_err(|e| e.to_string())?;
        let mut stdout = child.stdout.take().ok_or("no output")?;
        let (sender, receiver) = mpsc::channel();
        let reader = std::thread::spawn(move || {
            let mut output = Vec::new();
            let read = stdout.read_to_end(&mut output).map(|_| output);
            let _ = sender.send(read);
        });
        match receiver.recv_timeout(timeout) {
            Ok(read) => {
                let _ = reader.join();
                let _ = child.wait();
                let output = read.map_err(|e| e.to_string())?;
                parse(&output).ok_or_else(|| "no environment in the shell's output".to_owned())
            }
            Err(_) => {
                // SAFETY: a plain signal to the group this child leads.
                unsafe { libc::killpg(child.id() as libc::pid_t, libc::SIGKILL) };
                let _ = child.kill();
                let _ = child.wait();
                Err(format!("no answer within {} s", timeout.as_secs()))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn os(s: &str) -> OsString {
        s.into()
    }

    #[test]
    fn parses_between_the_markers_only() {
        let output = format!(
            "Welcome!\n{START}PATH=/opt/homebrew/bin:/usr/bin\0EMPTY=\0EQ=a=b\0=bad\0{END}bye"
        );
        assert_eq!(
            parse(output.as_bytes()).unwrap(),
            vec![
                (os("PATH"), os("/opt/homebrew/bin:/usr/bin")),
                (os("EMPTY"), os("")),
                (os("EQ"), os("a=b")),
            ]
        );
        assert_eq!(parse(b"no markers"), None);
        assert_eq!(parse(format!("{START}A=1").as_bytes()), None);
        // `_` holds a marker (the last argument of the previous command).
        let output = format!("{START}_={END}\0B=2\0{END}");
        assert_eq!(
            parse(output.as_bytes()).unwrap(),
            vec![(os("_"), os(END)), (os("B"), os("2"))]
        );
    }

    #[test]
    fn replaces_path_and_only_adds_the_others() {
        let captured = vec![
            (os("PATH"), os("/opt/homebrew/bin:/usr/bin:/bin")),
            (os("HOME"), os("/elsewhere")),
            (os("NVM_DIR"), os("/Users/me/.nvm")),
            (os("SHLVL"), os("1")),
            (os("PWD"), os("/Users/me")),
        ];
        let current = |name: &OsStr| match name.to_str() {
            Some("PATH") => Some(os("/usr/bin:/bin")),
            Some("HOME") => Some(os("/Users/me")),
            _ => None,
        };
        assert_eq!(
            changes(captured, current),
            vec![
                (os("PATH"), os("/opt/homebrew/bin:/usr/bin:/bin")),
                (os("NVM_DIR"), os("/Users/me/.nvm")),
            ]
        );
    }

    #[test]
    fn keeps_an_identical_or_empty_path() {
        let current = |_: &OsStr| Some(os("/usr/bin"));
        assert!(changes(vec![(os("PATH"), os("/usr/bin"))], current).is_empty());
        assert!(changes(vec![(os("PATH"), os(""))], current).is_empty());
    }

    #[test]
    fn reads_the_switch() {
        assert!(disabled(Some(os("0"))));
        assert!(disabled(Some(os(" Off "))));
        assert!(!disabled(Some(os("1"))));
        assert!(!disabled(None));
    }

    #[cfg(unix)]
    #[test]
    fn captures_the_environment_of_a_shell() {
        let captured = capture(std::path::Path::new("/bin/sh"), TIMEOUT).unwrap();
        let names: Vec<_> = captured.iter().map(|(n, _)| n.as_os_str()).collect();
        assert!(names.contains(&OsStr::new("PATH")), "{names:?}");
        assert!(names.contains(&OsStr::new(RESOLVING_VARIABLE)));
    }

    #[cfg(unix)]
    #[test]
    fn gives_up_on_a_shell_that_does_not_answer() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let shell = dir.path().join("slow-shell");
        std::fs::write(&shell, "#!/bin/sh\nsleep 30\n").unwrap();
        std::fs::set_permissions(&shell, std::fs::Permissions::from_mode(0o755)).unwrap();
        let started = std::time::Instant::now();
        let error = capture(&shell, Duration::from_millis(300)).unwrap_err();
        assert!(error.contains("no answer"), "{error}");
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
