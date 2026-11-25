//! .NET processes the profiler sees but cannot follow (ADR 0012, decision 5), each with why:
//! the diagnostics host lists the processes that publish a diagnostics port (the user's own
//! .NET Core 3+ processes, in the same `TMPDIR`); the other .NET processes of the machine are
//! listed here, so that the picker says why a process is missing rather than leaving it out.
//!
//! - a .NET Framework process has no EventPipe (ETW would be needed, out of scope);
//! - another user's process does not open its port to Baku;
//! - `DOTNET_EnableDiagnostics=0` (or `COMPlus_…`) closes it;
//! - in another mount namespace (a container, a sandbox), its socket is not in Baku's `/tmp`;
//! - with another `TMPDIR`, its socket is in another folder;
//! - otherwise the port was not found (a process starting, a .NET Core older than 3.0…).
//!
//! The environment and the namespace are read on Linux (`/proc`, the user's own processes);
//! elsewhere only the first two reasons are told apart.

use std::collections::{HashMap, HashSet};

use serde::Serialize;

use crate::dap::processes::{self, ProcessKind};
use crate::Error;

/// Why a .NET process cannot be profiled.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Reason {
    Netfx,
    OtherUser,
    DiagnosticsDisabled,
    Container,
    OtherTmpdir,
    Unreachable,
}

/// A .NET process the profiler cannot follow.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnsupportedProcess {
    pub pid: u32,
    pub name: String,
    pub command_line: String,
    pub reason: Reason,
    /// The process's `TMPDIR` (`other-tmpdir`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

/// What is known of a process to tell why it publishes no diagnostics port.
#[derive(Debug, Default)]
pub struct Facts<'a> {
    pub netfx: bool,
    pub mine: bool,
    /// Its environment, when readable (Linux, the user's own processes).
    pub env: Option<&'a HashMap<String, String>>,
    /// In Baku's mount namespace, when known.
    pub same_namespace: Option<bool>,
}

/// Folder of the diagnostics sockets for an environment: `TMPDIR`, else `/tmp`.
fn socket_folder(tmpdir: Option<&str>) -> String {
    let folder = tmpdir.filter(|t| !t.is_empty()).unwrap_or("/tmp");
    let trimmed = folder.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".into()
    } else {
        trimmed.into()
    }
}

/// Why a process publishes no port Baku can reach (`our_tmpdir`: Baku's own `TMPDIR`).
pub fn reason_of(facts: &Facts<'_>, our_tmpdir: Option<&str>) -> (Reason, Option<String>) {
    if facts.netfx {
        return (Reason::Netfx, None);
    }
    if !facts.mine {
        return (Reason::OtherUser, None);
    }
    if let Some(env) = facts.env {
        let disabled = |name: &str| env.get(name).is_some_and(|v| v.trim() == "0");
        if disabled("DOTNET_EnableDiagnostics")
            || disabled("COMPlus_EnableDiagnostics")
            || disabled("DOTNET_EnableDiagnostics_IPC")
        {
            return (Reason::DiagnosticsDisabled, None);
        }
    }
    if facts.same_namespace == Some(false) {
        return (Reason::Container, None);
    }
    if let Some(env) = facts.env {
        let theirs = socket_folder(env.get("TMPDIR").map(String::as_str));
        if theirs != socket_folder(our_tmpdir) {
            return (Reason::OtherTmpdir, Some(theirs));
        }
    }
    (Reason::Unreachable, None)
}

/// The .NET processes of the machine that are not in `supported` (the diagnostics host's
/// list) nor in `hidden` (Baku's diagnostics host, which never lists itself), with why.
pub fn unsupported(
    supported: &HashSet<u32>,
    hidden: &HashSet<u32>,
) -> Result<Vec<UnsupportedProcess>, Error> {
    let our_tmpdir = std::env::var("TMPDIR").ok();
    let mut found = Vec::new();
    for process in processes::list()? {
        if supported.contains(&process.pid) || hidden.contains(&process.pid) {
            continue;
        }
        let netfx = match process.kind {
            ProcessKind::Netfx => true,
            ProcessKind::Dotnet if is_coreclr(process.pid, &process.name) => false,
            _ => continue,
        };
        let env = if process.mine {
            environment(process.pid)
        } else {
            None
        };
        let facts = Facts {
            netfx,
            mine: process.mine,
            env: env.as_ref(),
            same_namespace: same_namespace(process.pid),
        };
        let (reason, detail) = reason_of(&facts, our_tmpdir.as_deref());
        found.push(UnsupportedProcess {
            pid: process.pid,
            name: process.name,
            command_line: process.command_line,
            reason,
            detail,
        });
    }
    Ok(found)
}

/// A process running the CoreCLR: its modules on Linux and Windows (a `.dll` argument alone is
/// not enough: `rundll32`…), its name elsewhere.
fn is_coreclr(pid: u32, name: &str) -> bool {
    if cfg!(target_os = "linux") {
        return match std::fs::read_to_string(format!("/proc/{pid}/maps")) {
            Ok(maps) => maps.contains("libcoreclr.so"),
            // Another user's process: its name says it.
            Err(_) => name == "dotnet",
        };
    }
    if cfg!(windows) {
        return processes::runtime_of(pid) == Some(processes::Runtime::CoreClr);
    }
    name == "dotnet"
}

/// The environment of a process (Linux, `/proc/<pid>/environ`).
fn environment(pid: u32) -> Option<HashMap<String, String>> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    let bytes = std::fs::read(format!("/proc/{pid}/environ")).ok()?;
    Some(parse_environ(&bytes))
}

/// `NAME=value` entries separated by NUL.
pub fn parse_environ(bytes: &[u8]) -> HashMap<String, String> {
    bytes
        .split(|b| *b == 0)
        .filter_map(|entry| {
            let entry = String::from_utf8_lossy(entry);
            let (name, value) = entry.split_once('=')?;
            Some((name.to_owned(), value.to_owned()))
        })
        .collect()
}

/// In Baku's mount namespace (Linux): a container or a sandbox has its own `/tmp`.
fn same_namespace(pid: u32) -> Option<bool> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    let theirs = std::fs::read_link(format!("/proc/{pid}/ns/mnt")).ok()?;
    let ours = std::fs::read_link("/proc/self/ns/mnt").ok()?;
    Some(theirs == ours)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_why_a_process_publishes_no_port() {
        let facts = |netfx, mine| Facts {
            netfx,
            mine,
            ..Facts::default()
        };
        assert_eq!(reason_of(&facts(true, true), None).0, Reason::Netfx);
        assert_eq!(reason_of(&facts(false, false), None).0, Reason::OtherUser);
        assert_eq!(reason_of(&facts(false, true), None).0, Reason::Unreachable);

        let env = parse_environ(b"PATH=/usr/bin\0DOTNET_EnableDiagnostics=0\0");
        let mut known = Facts {
            mine: true,
            env: Some(&env),
            ..Facts::default()
        };
        assert_eq!(reason_of(&known, None).0, Reason::DiagnosticsDisabled);

        let env = parse_environ(b"TMPDIR=/run/user/1000/app/\0HOME=/home/dev\0");
        known.env = Some(&env);
        assert_eq!(
            reason_of(&known, None),
            (Reason::OtherTmpdir, Some("/run/user/1000/app".into()))
        );
        // The same folder written another way: not a reason.
        assert_eq!(
            reason_of(&known, Some("/run/user/1000/app")).0,
            Reason::Unreachable
        );
        known.same_namespace = Some(false);
        assert_eq!(reason_of(&known, None).0, Reason::Container);

        let env = parse_environ(b"HOME=/home/dev\0");
        known = Facts {
            mine: true,
            env: Some(&env),
            same_namespace: Some(true),
            ..Facts::default()
        };
        assert_eq!(reason_of(&known, Some("/tmp/")).0, Reason::Unreachable);
    }
}
