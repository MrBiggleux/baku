//! Memory and start time of processes, for the profiler's picker (several `dotnet` told apart
//! by when they started and how big they are): `ps` on Linux and macOS, `GetProcessTimes` and
//! `GetProcessMemoryInfo` on Windows. A process that cannot be read (gone, another user's) has
//! no details.

use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessDetails {
    pub pid: u32,
    /// Resident memory (working set), in bytes.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory: Option<u64>,
    /// When it started, in milliseconds since the Unix epoch.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started: Option<u64>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// `ps`'s elapsed time (`[[dd-]hh:]mm:ss`) in seconds.
pub fn parse_elapsed(text: &str) -> Option<u64> {
    let (days, rest) = match text.split_once('-') {
        Some((d, r)) => (d.parse::<u64>().ok()?, r),
        None => (0, text),
    };
    let mut seconds = 0u64;
    for part in rest.split(':') {
        seconds = seconds * 60 + part.parse::<u64>().ok()?;
    }
    Some(days * 86_400 + seconds)
}

/// Lines of `ps -o pid=,rss=,etime=` (memory in KiB), the start computed from `now` (ms).
pub fn parse_ps(text: &str, now: u64) -> Vec<ProcessDetails> {
    text.lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let pid = fields.next()?.parse().ok()?;
            let rss = fields.next().and_then(|r| r.parse::<u64>().ok());
            let elapsed = fields.next().and_then(parse_elapsed);
            Some(ProcessDetails {
                pid,
                memory: rss.map(|kib| kib * 1024),
                started: elapsed.map(|s| now.saturating_sub(s * 1000)),
            })
        })
        .collect()
}

/// The details of processes, in the order asked (empty details for those not read).
pub fn details(pids: &[u32]) -> Vec<ProcessDetails> {
    if pids.is_empty() {
        return Vec::new();
    }
    let found = platform(pids);
    pids.iter()
        .map(|&pid| {
            found
                .iter()
                .find(|d| d.pid == pid)
                .copied()
                .unwrap_or(ProcessDetails {
                    pid,
                    ..Default::default()
                })
        })
        .collect()
}

#[cfg(unix)]
fn platform(pids: &[u32]) -> Vec<ProcessDetails> {
    let list = pids
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(",");
    match std::process::Command::new("ps")
        .args(["-o", "pid=,rss=,etime=", "-p", &list])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
    {
        Ok(output) => parse_ps(&String::from_utf8_lossy(&output.stdout), now_ms()),
        Err(_) => Vec::new(),
    }
}

#[cfg(windows)]
fn platform(pids: &[u32]) -> Vec<ProcessDetails> {
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME};
    use windows_sys::Win32::System::ProcessStatus::{
        K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
    };
    use windows_sys::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ,
    };
    /// 100 ns intervals between 1601-01-01 (FILETIME) and 1970-01-01.
    const EPOCH: u64 = 116_444_736_000_000_000;
    let _ = now_ms;
    pids.iter()
        .map(|&pid| {
            let mut details = ProcessDetails {
                pid,
                ..Default::default()
            };
            // SAFETY: the handle is checked before use and closed once; the structures are
            // plain data, zeroed and sized as the calls expect.
            unsafe {
                let mut process =
                    OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
                if process.is_null() {
                    process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                }
                if process.is_null() {
                    return details;
                }
                let mut creation: FILETIME = std::mem::zeroed();
                let mut exit: FILETIME = std::mem::zeroed();
                let mut kernel: FILETIME = std::mem::zeroed();
                let mut user: FILETIME = std::mem::zeroed();
                if GetProcessTimes(process, &mut creation, &mut exit, &mut kernel, &mut user) != 0 {
                    let ticks = (u64::from(creation.dwHighDateTime) << 32)
                        | u64::from(creation.dwLowDateTime);
                    details.started = ticks.checked_sub(EPOCH).map(|t| t / 10_000);
                }
                let mut counters: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
                counters.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
                if K32GetProcessMemoryInfo(process, &mut counters, counters.cb) != 0 {
                    details.memory = Some(counters.WorkingSetSize as u64);
                }
                CloseHandle(process);
            }
            details
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_ps_lines() {
        assert_eq!(parse_elapsed("05:07"), Some(307));
        assert_eq!(parse_elapsed("01:00:00"), Some(3600));
        assert_eq!(
            parse_elapsed("2-03:04:05"),
            Some(2 * 86_400 + 3 * 3600 + 4 * 60 + 5)
        );
        assert_eq!(parse_elapsed("nope"), None);
        let now = 1_000_000_000;
        assert_eq!(
            parse_ps("  4242  253952     12:30\n  4318 1024 1-00:00:00\n", now),
            vec![
                ProcessDetails {
                    pid: 4242,
                    memory: Some(253_952 * 1024),
                    started: Some(now - 750_000),
                },
                ProcessDetails {
                    pid: 4318,
                    memory: Some(1024 * 1024),
                    started: Some(now - 86_400_000),
                },
            ]
        );
    }

    #[test]
    fn reads_this_process() {
        let me = std::process::id();
        // The pid of a process that has just ended: `ps` of macOS refuses the whole list for a pid
        // out of its range (99 999), which a made-up one would be.
        let gone = {
            let mut child = std::process::Command::new(std::env::current_exe().unwrap())
                .arg("--list")
                .stdout(std::process::Stdio::null())
                .spawn()
                .unwrap();
            child.wait().unwrap();
            child.id()
        };
        let found = details(&[me, gone]);
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].pid, me);
        assert!(found[0].memory.unwrap_or(0) > 0);
        let started = found[0].started.unwrap_or(0);
        assert!(started > 0 && started <= now_ms());
        assert_eq!(found[1].memory, None);
    }
}
