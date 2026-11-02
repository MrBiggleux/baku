//! Processes of the machine, for "attach to a process" (the picker filters the .NET ones):
//! `/proc` on Linux (a .NET process maps `libcoreclr.so`), `ps` on macOS, the CIM classes of
//! PowerShell on Windows (a command line for each process, which `tasklist` does not give).
//! Baku itself and the debug adapters are left out.

use serde::Serialize;

use crate::Error;

/// A process the debugger can attach to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessInfo {
    pub pid: u32,
    /// Executable name (`dotnet`, `Contoso.Shop.Api`).
    pub name: String,
    /// Whole command line, when the system gives it.
    pub command_line: String,
    /// A .NET process: `dotnet` itself, a `.dll` started by it, or (Linux) a process that loaded
    /// the CoreCLR (an apphost).
    pub dotnet: bool,
}

/// Is a process .NET, from its name and command line (`dotnet App.dll`, `App.dll`)?
pub fn looks_dotnet(name: &str, command_line: &str) -> bool {
    let name = name.to_ascii_lowercase();
    name == "dotnet"
        || name == "dotnet.exe"
        || command_line
            .split_whitespace()
            .any(|arg| arg.trim_matches('"').to_ascii_lowercase().ends_with(".dll"))
}

/// Processes left out of the picker: Baku, the debug adapters, the system's own process 0.
fn hidden(info: &ProcessInfo) -> bool {
    let name = info.name.to_ascii_lowercase();
    info.pid == 0
        || info.pid == std::process::id()
        || name.starts_with("netcoredbg")
        || name.starts_with("vsdbg")
}

/// Processes of the machine, by name then pid.
pub fn list() -> Result<Vec<ProcessInfo>, Error> {
    let mut list = platform_list()?;
    list.retain(|p| !hidden(p));
    list.sort_by(|a, b| {
        b.dotnet
            .cmp(&a.dotnet)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then(a.pid.cmp(&b.pid))
    });
    Ok(list)
}

#[cfg(target_os = "linux")]
fn platform_list() -> Result<Vec<ProcessInfo>, Error> {
    use std::io::{BufRead, BufReader};
    let mut out = Vec::new();
    for entry in std::fs::read_dir("/proc")?.flatten() {
        let Some(pid) = entry
            .file_name()
            .to_str()
            .and_then(|n| n.parse::<u32>().ok())
        else {
            continue;
        };
        let dir = entry.path();
        let Ok(name) = std::fs::read_to_string(dir.join("comm")) else {
            continue;
        };
        let name = name.trim().to_owned();
        let command_line = std::fs::read(dir.join("cmdline"))
            .map(|bytes| {
                bytes
                    .split(|b| *b == 0)
                    .filter(|part| !part.is_empty())
                    .map(|part| String::from_utf8_lossy(part).into_owned())
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .unwrap_or_default();
        // Kernel threads have no command line: nothing to attach to.
        if command_line.is_empty() {
            continue;
        }
        let dotnet = looks_dotnet(&name, &command_line)
            || std::fs::File::open(dir.join("maps"))
                .map(|file| {
                    BufReader::new(file)
                        .lines()
                        .map_while(Result::ok)
                        .any(|line| line.ends_with("libcoreclr.so"))
                })
                .unwrap_or(false);
        out.push(ProcessInfo {
            pid,
            name,
            command_line,
            dotnet,
        });
    }
    Ok(out)
}

#[cfg(target_os = "macos")]
fn platform_list() -> Result<Vec<ProcessInfo>, Error> {
    let output = std::process::Command::new("ps")
        .args(["-axww", "-o", "pid=,args="])
        .output()
        .map_err(|e| Error::new(crate::ErrorCode::Io).subject("ps").detail(e))?;
    Ok(parse_ps(&String::from_utf8_lossy(&output.stdout)))
}

/// Lines of `ps -o pid=,args=`: the pid, then the command line.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn parse_ps(text: &str) -> Vec<ProcessInfo> {
    text.lines()
        .filter_map(|line| {
            let line = line.trim_start();
            let (pid, command_line) = line.split_once(char::is_whitespace)?;
            let pid = pid.parse().ok()?;
            let command_line = command_line.trim().to_owned();
            let program = command_line.split_whitespace().next().unwrap_or_default();
            let name = program.rsplit('/').next().unwrap_or(program).to_owned();
            let dotnet = looks_dotnet(&name, &command_line);
            Some(ProcessInfo {
                pid,
                name,
                command_line,
                dotnet,
            })
        })
        .collect()
}

#[cfg(windows)]
fn platform_list() -> Result<Vec<ProcessInfo>, Error> {
    let mut command = std::process::Command::new("powershell.exe");
    command.args([
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "[Console]::OutputEncoding = [Text.Encoding]::UTF8; \
         Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId)`t$($_.Name)`t$($_.CommandLine)\" }",
    ]);
    crate::dotnet::quiet(&mut command);
    let output = command.output().map_err(|e| {
        Error::new(crate::ErrorCode::Io)
            .subject("powershell")
            .detail(e)
    })?;
    Ok(parse_tabs(&String::from_utf8_lossy(&output.stdout)))
}

/// Lines `pid<TAB>name<TAB>command line` (Windows).
#[cfg_attr(not(windows), allow(dead_code))]
fn parse_tabs(text: &str) -> Vec<ProcessInfo> {
    text.lines()
        .filter_map(|line| {
            let mut parts = line.trim_end_matches('\r').splitn(3, '\t');
            let pid = parts.next()?.trim().parse().ok()?;
            let name = parts.next()?.trim().to_owned();
            let command_line = parts.next().unwrap_or_default().trim().to_owned();
            let dotnet = looks_dotnet(&name, &command_line);
            Some(ProcessInfo {
                pid,
                name: name.trim_end_matches(".exe").to_owned(),
                command_line,
                dotnet,
            })
        })
        .collect()
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn platform_list() -> Result<Vec<ProcessInfo>, Error> {
    Err(Error::new(crate::ErrorCode::Internal).detail("process list unsupported"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_dotnet_processes() {
        assert!(looks_dotnet("dotnet", "dotnet run"));
        assert!(looks_dotnet("dotnet.exe", ""));
        assert!(looks_dotnet(
            "x",
            "/usr/bin/dotnet \"/w/bin/Debug/net8.0/Api.dll\" --urls x"
        ));
        assert!(!looks_dotnet("node", "node server.js"));
    }

    #[test]
    fn parses_ps_and_powershell_lines() {
        let ps = parse_ps(
            "  412 /usr/local/share/dotnet/dotnet /w/bin/Api.dll\n 77 /bin/zsh -l\nbad line\n",
        );
        assert_eq!(ps.len(), 2);
        assert_eq!(ps[0].pid, 412);
        assert_eq!(ps[0].name, "dotnet");
        assert!(ps[0].dotnet);
        assert_eq!(ps[1].name, "zsh");
        assert!(!ps[1].dotnet);
        let windows =
            parse_tabs("4\tSystem\t\r\n9120\tContoso.Shop.Api.exe\t\"C:\\w\\Api.exe\"\r\n");
        assert_eq!(windows.len(), 2);
        assert_eq!(windows[1].name, "Contoso.Shop.Api");
        assert_eq!(windows[1].pid, 9120);
    }

    #[test]
    fn lists_processes_without_baku_itself() {
        let list = list().unwrap();
        assert!(!list.is_empty());
        assert!(!list.iter().any(|p| p.pid == std::process::id()));
    }
}
