//! Processes of the machine, for "attach to a process" (issues #42, #67): `/proc` on Linux (a
//! .NET process maps `libcoreclr.so`), `ps` on macOS, the CIM classes of PowerShell on Windows
//! (a command line and a session for each process, which `tasklist` does not give quickly) with
//! the owner read from each process's token. Each process says who runs it and whether it is
//! the user's own, so that the picker shows "My processes" by default. Baku itself and the
//! debug adapters are left out.

use serde::Serialize;

use crate::Error;

/// What a process runs, for the debugger that can attach to it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ProcessKind {
    /// `dotnet` itself, a `.dll` started by it, or (Linux) a process that loaded the CoreCLR
    /// (an apphost): netcoredbg.
    Dotnet,
    /// Node.js: js-debug.
    Node,
    /// A .NET Framework process (Windows: `clr.dll` loaded, no `coreclr.dll`, issue #73):
    /// netcoredbg only debugs the CoreCLR, so it is listed but cannot be attached.
    Netfx,
    Other,
}

/// Runtime a process loaded, read from its modules (`coreclr.dll`, `clr.dll`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Runtime {
    CoreClr,
    /// .NET Framework 4.x (`clr.dll`) or 2.0 to 3.5 (`mscorwks.dll`).
    Framework,
}

/// The .NET runtime of a process from the names of its modules; the CoreCLR wins when both
/// are loaded (a host may load the two).
pub fn runtime_of_modules<'a>(modules: impl IntoIterator<Item = &'a str>) -> Option<Runtime> {
    let mut framework = false;
    for module in modules {
        let name = module.rsplit(['/', '\\']).next().unwrap_or(module);
        if name.eq_ignore_ascii_case("coreclr.dll")
            || name == "libcoreclr.so"
            || name == "libcoreclr.dylib"
        {
            return Some(Runtime::CoreClr);
        }
        if name.eq_ignore_ascii_case("clr.dll") || name.eq_ignore_ascii_case("mscorwks.dll") {
            framework = true;
        }
    }
    framework.then_some(Runtime::Framework)
}

/// The .NET runtime a process loaded (Windows: a snapshot of its modules); `None` when it has
/// none, or when it cannot be read (another user's process, another system).
pub fn runtime_of(pid: u32) -> Option<Runtime> {
    #[cfg(windows)]
    {
        runtime_of_modules(modules::names(pid)?.iter().map(String::as_str))
    }
    #[cfg(not(windows))]
    {
        let _ = pid;
        None
    }
}

/// Module names of a process (Windows, Tool Help snapshot); `None` when it cannot be opened.
#[cfg(windows)]
mod modules {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Module32FirstW, Module32NextW, MODULEENTRY32W, TH32CS_SNAPMODULE,
        TH32CS_SNAPMODULE32,
    };

    pub fn names(pid: u32) -> Option<Vec<String>> {
        // SAFETY: a snapshot handle closed below; `entry` is sized as the API asks.
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid);
            if snapshot == INVALID_HANDLE_VALUE {
                return None;
            }
            let mut entry: MODULEENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<MODULEENTRY32W>() as u32;
            let mut names = Vec::new();
            let mut more = Module32FirstW(snapshot, &mut entry) != 0;
            while more {
                let module = &entry.szModule;
                let len = module.iter().position(|&c| c == 0).unwrap_or(module.len());
                names.push(String::from_utf16_lossy(&module[..len]));
                more = Module32NextW(snapshot, &mut entry) != 0;
            }
            CloseHandle(snapshot);
            Some(names)
        }
    }
}

/// A process the debugger can attach to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessInfo {
    pub pid: u32,
    /// Executable name (`dotnet`, `Contoso.Shop.Api`).
    pub name: String,
    /// Whole command line, when the system gives it.
    pub command_line: String,
    /// Title of its main window (Windows); empty elsewhere or without a window.
    pub title: String,
    /// Who runs it: `DOMAIN\name` on Windows, the login name elsewhere (the uid when it has
    /// none); empty when the system does not tell (another user's process).
    pub user: String,
    /// Run by the user running Baku.
    pub mine: bool,
    /// Windows: the session number (0 for the services); Linux: the session id; macOS: the
    /// terminal (`ttys001`). Empty when there is none.
    pub session: String,
    pub kind: ProcessKind,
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

/// Is a process Node.js, from its name or its program (`/usr/bin/node server.js`)?
pub fn looks_node(name: &str, command_line: &str) -> bool {
    let is_node = |program: &str| {
        let program = program.trim_matches('"').to_ascii_lowercase();
        let file = program.rsplit(['/', '\\']).next().unwrap_or(&program);
        matches!(file, "node" | "node.exe" | "nodejs")
    };
    is_node(name) || command_line.split_whitespace().next().is_some_and(is_node)
}

/// Kind of a process; `coreclr`: it loaded the CoreCLR (Linux).
pub fn kind_of(name: &str, command_line: &str, coreclr: bool) -> ProcessKind {
    if coreclr || looks_dotnet(name, command_line) {
        ProcessKind::Dotnet
    } else if looks_node(name, command_line) {
        ProcessKind::Node
    } else {
        ProcessKind::Other
    }
}

/// Processes left out of the picker: Baku, the debug adapters, the system's own process 0.
fn hidden(info: &ProcessInfo) -> bool {
    let name = info.name.to_ascii_lowercase();
    info.pid == 0
        || info.pid == std::process::id()
        || name.starts_with("netcoredbg")
        || name.starts_with("vsdbg")
}

/// Processes of the machine, by name then pid (the picker sorts them again).
pub fn list() -> Result<Vec<ProcessInfo>, Error> {
    let mut list = platform_list()?;
    list.retain(|p| !hidden(p));
    list.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then(a.pid.cmp(&b.pid))
    });
    Ok(list)
}

/// Login names of user ids, each looked up once (`getpwuid_r`; the uid itself without one).
#[cfg(unix)]
#[derive(Default)]
struct UserNames(std::collections::HashMap<u32, String>);

#[cfg(unix)]
impl UserNames {
    fn of(&mut self, uid: u32) -> String {
        self.0
            .entry(uid)
            .or_insert_with(|| {
                let mut buffer = vec![0 as libc::c_char; 4096];
                // SAFETY: `passwd` is plain data filled by `getpwuid_r`, whose strings point into
                // `buffer`, read before it is dropped.
                unsafe {
                    let mut entry: libc::passwd = std::mem::zeroed();
                    let mut found: *mut libc::passwd = std::ptr::null_mut();
                    let code = libc::getpwuid_r(
                        uid,
                        &mut entry,
                        buffer.as_mut_ptr(),
                        buffer.len(),
                        &mut found,
                    );
                    if code == 0 && !found.is_null() && !entry.pw_name.is_null() {
                        std::ffi::CStr::from_ptr(entry.pw_name)
                            .to_string_lossy()
                            .into_owned()
                    } else {
                        uid.to_string()
                    }
                }
            })
            .clone()
    }
}

/// Effective user id of the process running Baku.
#[cfg(unix)]
fn own_uid() -> u32 {
    // SAFETY: `geteuid` cannot fail.
    unsafe { libc::geteuid() }
}

/// Effective uid of a `/proc/<pid>/status` (`Uid:` real, effective, saved, file system).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn status_uid(status: &str) -> Option<u32> {
    status
        .lines()
        .find_map(|line| line.strip_prefix("Uid:"))?
        .split_whitespace()
        .nth(1)?
        .parse()
        .ok()
}

/// Session id of a `/proc/<pid>/stat`: the 6th field, counted after the command name in
/// parentheses (which may hold spaces).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn stat_session(stat: &str) -> Option<u32> {
    let (_, rest) = stat.rsplit_once(')')?;
    rest.split_whitespace().nth(3)?.parse().ok()
}

#[cfg(target_os = "linux")]
fn platform_list() -> Result<Vec<ProcessInfo>, Error> {
    use std::io::{BufRead, BufReader};
    let own = own_uid();
    let mut names = UserNames::default();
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
        let uid = std::fs::read_to_string(dir.join("status"))
            .ok()
            .and_then(|s| status_uid(&s));
        let session = std::fs::read_to_string(dir.join("stat"))
            .ok()
            .and_then(|s| stat_session(&s))
            .filter(|sid| *sid > 0)
            .map(|sid| sid.to_string())
            .unwrap_or_default();
        // `maps` of another user's process is not readable: only its name and command line.
        let coreclr = !looks_dotnet(&name, &command_line)
            && std::fs::File::open(dir.join("maps"))
                .map(|file| {
                    BufReader::new(file)
                        .lines()
                        .map_while(Result::ok)
                        .any(|line| line.ends_with("libcoreclr.so"))
                })
                .unwrap_or(false);
        out.push(ProcessInfo {
            pid,
            kind: kind_of(&name, &command_line, coreclr),
            user: uid.map(|uid| names.of(uid)).unwrap_or_default(),
            mine: uid == Some(own),
            session,
            title: String::new(),
            name,
            command_line,
        });
    }
    Ok(out)
}

#[cfg(target_os = "macos")]
fn platform_list() -> Result<Vec<ProcessInfo>, Error> {
    let output = std::process::Command::new("ps")
        .args(["-axww", "-o", "pid=,uid=,tty=,args="])
        .output()
        .map_err(|e| Error::new(crate::ErrorCode::Io).subject("ps").detail(e))?;
    let own = own_uid();
    let mut names = UserNames::default();
    Ok(parse_ps(&String::from_utf8_lossy(&output.stdout))
        .into_iter()
        .map(|(uid, mut info)| {
            info.user = names.of(uid);
            info.mine = uid == own;
            info
        })
        .collect())
}

/// Lines of `ps -o pid=,uid=,tty=,args=`: the pid, the effective uid, the terminal (`??`
/// without), then the command line. The user is filled by the caller from the uid.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn parse_ps(text: &str) -> Vec<(u32, ProcessInfo)> {
    text.lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let pid = fields.next()?.parse().ok()?;
            let uid = fields.next()?.parse().ok()?;
            let tty = fields.next()?;
            let command_line = fields.collect::<Vec<_>>().join(" ");
            if command_line.is_empty() {
                return None;
            }
            let program = command_line.split_whitespace().next().unwrap_or_default();
            let name = program.rsplit('/').next().unwrap_or(program).to_owned();
            let info = ProcessInfo {
                pid,
                kind: kind_of(&name, &command_line, false),
                name,
                command_line,
                title: String::new(),
                user: String::new(),
                mine: false,
                session: if tty.starts_with('?') {
                    String::new()
                } else {
                    tty.to_owned()
                },
            };
            Some((uid, info))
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
         $titles = @{}; \
         Get-Process | ForEach-Object { if ($_.MainWindowTitle) { $titles[[int]$_.Id] = $_.MainWindowTitle -replace '[\\t\\r\\n]', ' ' } }; \
         Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId)`t$($_.SessionId)`t$($titles[[int]$_.ProcessId])`t$($_.Name)`t$($_.CommandLine)\" }",
    ]);
    crate::dotnet::quiet(&mut command);
    let output = command.output().map_err(|e| {
        Error::new(crate::ErrorCode::Io)
            .subject("powershell")
            .detail(e)
    })?;
    let mut owners = owner::Owners::default();
    let own = owners.of(std::process::id());
    let mut list = parse_tabs(&String::from_utf8_lossy(&output.stdout));
    for info in &mut list {
        if let Some(user) = owners.of(info.pid) {
            info.mine = own.as_deref() == Some(user.as_str());
            info.user = user;
        }
        // The user's own executables: their modules tell a .NET one (an apphost) from a .NET
        // Framework one (issue #73). Another user's process cannot be read without elevation.
        if info.mine && info.kind == ProcessKind::Other {
            info.kind = match runtime_of(info.pid) {
                Some(Runtime::CoreClr) => ProcessKind::Dotnet,
                Some(Runtime::Framework) => ProcessKind::Netfx,
                None => ProcessKind::Other,
            };
        }
    }
    Ok(list)
}

/// Lines `pid<TAB>session<TAB>window title<TAB>name<TAB>command line` (Windows). The owner is
/// filled by the caller.
#[cfg_attr(not(windows), allow(dead_code))]
fn parse_tabs(text: &str) -> Vec<ProcessInfo> {
    text.lines()
        .filter_map(|line| {
            let mut parts = line.trim_end_matches('\r').splitn(5, '\t');
            let pid = parts.next()?.trim().parse().ok()?;
            let session = parts.next()?.trim().to_owned();
            let title = parts.next()?.trim().to_owned();
            let name = parts.next()?.trim().to_owned();
            let command_line = parts.next().unwrap_or_default().trim().to_owned();
            let kind = kind_of(&name, &command_line, false);
            Some(ProcessInfo {
                pid,
                name: name.trim_end_matches(".exe").to_owned(),
                command_line,
                title,
                user: String::new(),
                mine: false,
                session,
                kind,
            })
        })
        .collect()
}

/// Owners of the processes (Windows), from their access token: `DOMAIN\name`, each account
/// looked up once. Another user's process cannot be opened without elevation: no owner.
#[cfg(windows)]
mod owner {
    use std::collections::HashMap;

    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::Security::{
        GetLengthSid, GetTokenInformation, LookupAccountSidW, TokenUser, PSID, SID_NAME_USE,
        TOKEN_QUERY, TOKEN_USER,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
    };

    #[derive(Default)]
    pub struct Owners {
        /// Account names by SID (its bytes).
        names: HashMap<Vec<u8>, String>,
    }

    impl Owners {
        pub fn of(&mut self, pid: u32) -> Option<String> {
            // SAFETY: the handles are checked and closed once; the token's `TOKEN_USER` is read
            // from a buffer of the size the system asked for, aligned for its pointer, and its
            // SID is used while that buffer lives.
            unsafe {
                let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                if process.is_null() {
                    return None;
                }
                let mut token: HANDLE = std::ptr::null_mut();
                let opened = OpenProcessToken(process, TOKEN_QUERY, &mut token) != 0;
                CloseHandle(process);
                if !opened {
                    return None;
                }
                let mut length = 0u32;
                GetTokenInformation(token, TokenUser, std::ptr::null_mut(), 0, &mut length);
                let mut buffer = vec![0u64; (length as usize).div_ceil(8).max(1)];
                let read = GetTokenInformation(
                    token,
                    TokenUser,
                    buffer.as_mut_ptr().cast(),
                    length,
                    &mut length,
                ) != 0;
                CloseHandle(token);
                if !read {
                    return None;
                }
                let user = &*buffer.as_ptr().cast::<TOKEN_USER>();
                let sid = user.User.Sid;
                let key = std::slice::from_raw_parts(sid as *const u8, GetLengthSid(sid) as usize)
                    .to_vec();
                if let Some(name) = self.names.get(&key) {
                    return Some(name.clone());
                }
                let name = account(sid)?;
                self.names.insert(key, name.clone());
                Some(name)
            }
        }
    }

    /// `DOMAIN\name` of a SID.
    fn account(sid: PSID) -> Option<String> {
        let mut name = [0u16; 256];
        let mut domain = [0u16; 256];
        let (mut name_length, mut domain_length) = (name.len() as u32, domain.len() as u32);
        let mut use_: SID_NAME_USE = 0;
        // SAFETY: the buffers and their lengths match; the SID is valid (caller).
        let found = unsafe {
            LookupAccountSidW(
                std::ptr::null(),
                sid,
                name.as_mut_ptr(),
                &mut name_length,
                domain.as_mut_ptr(),
                &mut domain_length,
                &mut use_,
            )
        } != 0;
        if !found {
            return None;
        }
        let name = String::from_utf16_lossy(&name[..name_length as usize]);
        let domain = String::from_utf16_lossy(&domain[..domain_length as usize]);
        Some(if domain.is_empty() {
            name
        } else {
            format!("{domain}\\{name}")
        })
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn platform_list() -> Result<Vec<ProcessInfo>, Error> {
    Err(Error::new(crate::ErrorCode::Internal).detail("process list unsupported"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_the_core_clr_from_the_framework() {
        assert_eq!(
            runtime_of_modules(["App.exe", "ntdll.dll", "clr.dll", "mscoree.dll"]),
            Some(Runtime::Framework)
        );
        assert_eq!(
            runtime_of_modules(["w3wp.exe", "MSCORWKS.DLL"]),
            Some(Runtime::Framework)
        );
        assert_eq!(
            runtime_of_modules(["Api.exe", "hostfxr.dll", "clr.dll", "coreclr.dll"]),
            Some(Runtime::CoreClr)
        );
        assert_eq!(
            runtime_of_modules(["/usr/share/dotnet/shared/x/8.0.0/libcoreclr.so"]),
            Some(Runtime::CoreClr)
        );
        assert_eq!(runtime_of_modules(["notepad.exe", "kernel32.dll"]), None);
    }

    #[test]
    fn recognises_dotnet_and_node_processes() {
        assert!(looks_dotnet("dotnet", "dotnet run"));
        assert!(looks_dotnet("dotnet.exe", ""));
        assert!(looks_dotnet(
            "x",
            "/usr/bin/dotnet \"/w/bin/Debug/net8.0/Api.dll\" --urls x"
        ));
        assert!(!looks_dotnet("node", "node server.js"));
        assert!(looks_node("node", "node server.js"));
        assert!(looks_node(
            "MainThread",
            "/usr/local/bin/node /w/node_modules/.bin/ng serve"
        ));
        assert!(looks_node(
            "node",
            "\"C:\\Program Files\\nodejs\\node.exe\" server.js"
        ));
        assert!(!looks_node("nodemon", "nodemon app.js"));
        assert_eq!(kind_of("Api", "/w/Api", true), ProcessKind::Dotnet);
        assert_eq!(kind_of("node", "node a.js", false), ProcessKind::Node);
        assert_eq!(kind_of("bash", "/bin/bash", false), ProcessKind::Other);
    }

    #[test]
    fn reads_the_owner_and_the_session_on_linux() {
        let status = "Name:\tbash\nUmask:\t0022\nState:\tS (sleeping)\nUid:\t1000\t1001\t1000\t1000\nGid:\t1000\n";
        assert_eq!(status_uid(status), Some(1001));
        assert_eq!(status_uid("Name:\tx\n"), None);
        let stat = "4211 (Contoso Shop) S 1 4211 4100 34817 4211 4194304 0";
        assert_eq!(stat_session(stat), Some(4100));
        assert_eq!(stat_session("bad"), None);
    }

    #[test]
    fn parses_ps_and_powershell_lines() {
        let ps = parse_ps(
            "  412   501 ttys001 /usr/local/share/dotnet/dotnet /w/bin/Api.dll\n 77 0 ?? /bin/zsh -l\nbad line\n 9 501 ??\n",
        );
        assert_eq!(ps.len(), 2);
        let (uid, api) = &ps[0];
        assert_eq!((*uid, api.pid, api.name.as_str()), (501, 412, "dotnet"));
        assert_eq!(api.kind, ProcessKind::Dotnet);
        assert_eq!(api.session, "ttys001");
        assert_eq!(ps[1].1.name, "zsh");
        assert_eq!(ps[1].1.kind, ProcessKind::Other);
        assert_eq!(ps[1].1.session, "");
        let windows = parse_tabs(
            "4\t0\t\tSystem\t\r\n9120\t1\tContoso Shop - Swagger\tContoso.Shop.Api.exe\t\"C:\\w\\Api.exe\" --urls\thttp://x\r\n",
        );
        assert_eq!(windows.len(), 2);
        assert_eq!(windows[1].name, "Contoso.Shop.Api");
        assert_eq!(windows[1].pid, 9120);
        assert_eq!(windows[1].session, "1");
        assert_eq!(windows[1].title, "Contoso Shop - Swagger");
        assert_eq!(
            windows[1].command_line,
            "\"C:\\w\\Api.exe\" --urls\thttp://x"
        );
        assert_eq!(windows[0].session, "0");
    }

    #[test]
    fn lists_processes_without_baku_itself() {
        let list = list().unwrap();
        assert!(!list.is_empty());
        assert!(!list.iter().any(|p| p.pid == std::process::id()));
        // The test runs as its own user: its parent (cargo) is one of "my" processes.
        #[cfg(unix)]
        assert!(list.iter().any(|p| p.mine && !p.user.is_empty()));
    }
}
