//! Lifetime of the processes Baku starts (issue #59): no child outlives Baku, however it ends.
//!
//! Every long-running child (tasks and builds, language servers, debug adapters, the workspace
//! host, plugin native sides, test listings, terminals) is the root of a [`Tree`]: the root and
//! everything it starts, stopped together.
//!
//! - **Windows**: one job object per tree (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`), assigned right
//!   after the spawn; descendants join it by themselves. Stopping is `TerminateJobObject`, and when
//!   Baku dies for any reason the system closes its handles, which kills every job.
//! - **Unix**: the root leads its own process group (a terminal's shell its own session), which
//!   receives the signals. Graceful ends are signals from Baku; abrupt ends (crash, `kill -9`,
//!   force quit) are covered by a **watchdog**: a tiny `/bin/sh` loop started on the first tree,
//!   in its own process group, that reads the groups to watch on a pipe from Baku and kills them
//!   when the pipe closes, which the kernel does whatever the way Baku ends. A pipe works the
//!   same on Linux and macOS (no `PR_SET_PDEATHSIG` on macOS, no kqueue needed).
//! - **Linux**, in addition: the root gets `PR_SET_PDEATHSIG = SIGKILL`, in case the watchdog
//!   itself was killed. The signal follows the *thread* that spawned the child, so every root is
//!   spawned by one thread that lives as long as Baku ([`spawn`]), never by a pool thread.
//!
//! A tree whose root ends by itself is released ([`Tree::release`]): what it left behind on
//! purpose (a build server) is not tracked any more, and its group id, free again, is never
//! signalled later.

use std::io;
use std::path::Path;
use std::process::{Child, Command};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Processes of a tree: its root and every descendant (see the module).
pub struct Tree {
    pid: u32,
    released: AtomicBool,
    /// Terminal of a shell started in a pseudo-terminal: its session is the tree (Unix).
    #[cfg(unix)]
    tty: Option<String>,
    #[cfg(windows)]
    job: Option<windows::Job>,
}

/// Spawns `command` as the root of a tree: its own process group (Unix), a death signal tied to
/// Baku (Linux), a job object (Windows).
pub fn spawn(mut command: Command) -> io::Result<(Child, Tree)> {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(target_os = "linux")]
    let child = {
        use std::os::unix::process::CommandExt;
        let parent = std::process::id();
        // SAFETY: `prctl` and `getppid` are async-signal-safe and allocate nothing.
        unsafe {
            command.pre_exec(move || {
                libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL);
                // Baku died between the fork and the `prctl`: the signal will never come.
                if libc::getppid() as u32 != parent {
                    return Err(io::Error::from_raw_os_error(libc::ESRCH));
                }
                Ok(())
            });
        }
        linux::on_spawner(move || command.spawn())
            .unwrap_or_else(|| Err(io::Error::other("spawner thread unavailable")))?
    };
    #[cfg(not(target_os = "linux"))]
    let child = command.spawn()?;
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut tree = Tree::new(child.id(), None);
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        tree.job = windows::Job::assign(child.as_raw_handle());
    }
    Ok((child, tree))
}

/// The tree of a shell started in a pseudo-terminal (`portable-pty`): on Unix its session, the
/// processes attached to `tty`; on Windows a job object, as [`spawn`].
pub fn adopt_terminal(pid: u32, tty: Option<&Path>) -> Tree {
    let tty = tty.map(|t| {
        let t = t.to_string_lossy();
        t.strip_prefix("/dev/").unwrap_or(&t).to_owned()
    });
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut tree = Tree::new(pid, tty);
    #[cfg(windows)]
    {
        tree.job = windows::Job::adopt(pid);
    }
    tree
}

impl Tree {
    #[cfg_attr(windows, allow(unused_variables))]
    fn new(pid: u32, tty: Option<String>) -> Self {
        let tree = Self {
            pid,
            released: AtomicBool::new(false),
            #[cfg(unix)]
            tty,
            #[cfg(windows)]
            job: None,
        };
        #[cfg(unix)]
        watchdog::watch(tree.entry());
        tree
    }

    /// Process id of the root.
    pub fn pid(&self) -> u32 {
        self.pid
    }

    /// Asks the tree to end: `SIGTERM` to the group (`SIGHUP` to a terminal's session, as when
    /// its window closes); Windows has no such request, the tree is killed.
    pub fn terminate(&self) {
        #[cfg(unix)]
        match self.tty {
            Some(_) => {
                self.signal(libc::SIGHUP);
                // Suspended jobs (Ctrl+Z) only see the hang-up once continued.
                self.signal(libc::SIGCONT);
            }
            None => self.signal(libc::SIGTERM),
        }
        #[cfg(windows)]
        self.kill();
    }

    /// Kills the whole tree at once (nothing after [`Tree::release`]).
    pub fn kill(&self) {
        #[cfg(unix)]
        self.signal(libc::SIGKILL);
        #[cfg(windows)]
        if !self.released.load(Ordering::SeqCst) {
            match &self.job {
                Some(job) => job.terminate(),
                None => windows::taskkill(self.pid),
            }
        }
    }

    /// The root ended by itself: the tree is forgotten without being killed, and never
    /// signalled again (its group id may be reused).
    pub fn release(&self) {
        if self.released.swap(true, Ordering::SeqCst) {
            return;
        }
        #[cfg(unix)]
        watchdog::unwatch(&self.entry());
        #[cfg(windows)]
        if let Some(job) = &self.job {
            job.release();
        }
    }

    #[cfg(unix)]
    fn entry(&self) -> String {
        match self.tty {
            Some(_) => format!("s{}", self.pid),
            None => format!("g{}", self.pid),
        }
    }

    #[cfg(unix)]
    fn signal(&self, signal: i32) {
        // Never group 0 (Baku's own group) or 1 (every process).
        if self.released.load(Ordering::SeqCst) || self.pid <= 1 {
            return;
        }
        if let Some(tty) = &self.tty {
            for pid in tty_processes(tty) {
                // SAFETY: `kill` only sends a signal.
                unsafe {
                    libc::kill(pid, signal);
                }
            }
        }
        // SAFETY: as above; a group that no longer exists is an error code. The root itself
        // too: a shell with job control may leave its first group. Not reaped before the tree
        // is released, so its pid is still its own.
        unsafe {
            libc::kill(-(self.pid as i32), signal);
            libc::kill(self.pid as i32, signal);
        }
    }
}

impl Drop for Tree {
    /// A tree nobody owns any more is killed (its owner failed or was dropped).
    fn drop(&mut self) {
        self.kill();
        self.release();
    }
}

/// Asks each tree to end, waits up to `grace` for their roots (`done`: set once the root has
/// exited), then kills what is left of every tree: the children of a root that ended may still
/// run. Trees are stopped together, so Baku's exit waits `grace` at most. On Unix, the
/// descendants that left their root's group are found first and stopped with it.
pub fn stop_trees(trees: &[(&Tree, &AtomicBool)], grace: Duration) {
    #[cfg(unix)]
    let strays = strays(
        &trees
            .iter()
            .filter(|(tree, done)| {
                !done.load(Ordering::SeqCst) && !tree.released.load(Ordering::SeqCst)
            })
            .map(|(tree, _)| tree.pid as i32)
            .collect::<Vec<_>>(),
    );
    #[cfg(unix)]
    let signal_strays = |signal| {
        for &pid in &strays {
            // SAFETY: `kill` only sends a signal.
            unsafe {
                libc::kill(pid, signal);
            }
        }
    };
    for (tree, _) in trees {
        tree.terminate();
    }
    #[cfg(unix)]
    signal_strays(libc::SIGTERM);
    let deadline = Instant::now() + grace;
    while Instant::now() < deadline && trees.iter().any(|(_, done)| !done.load(Ordering::SeqCst)) {
        std::thread::sleep(Duration::from_millis(20));
    }
    for (tree, _) in trees {
        tree.kill();
    }
    #[cfg(unix)]
    signal_strays(libc::SIGKILL);
}

/// Descendants of running `roots` outside their process groups (`setsid`, Node's `detached`, as
/// js-debug starts a browser): found by parent while the roots still run, with `ps` (POSIX).
#[cfg(unix)]
fn strays(roots: &[i32]) -> Vec<i32> {
    if roots.is_empty() {
        return Vec::new();
    }
    let output = Command::new("ps")
        .args(["-A", "-o", "pid=,ppid=,pgid="])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output();
    let Ok(output) = output else {
        return Vec::new();
    };
    let table: Vec<[i32; 3]> = String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace().map(|f| f.parse().ok());
            Some([fields.next()??, fields.next()??, fields.next()??])
        })
        .collect();
    let mut found: Vec<i32> = roots.to_vec();
    let mut next = 0;
    while let Some(&parent) = found.get(next) {
        for &[pid, ppid, _] in &table {
            if ppid == parent && !found.contains(&pid) {
                found.push(pid);
            }
        }
        next += 1;
    }
    table
        .iter()
        .filter(|[pid, _, pgid]| found[roots.len()..].contains(pid) && !roots.contains(pgid))
        .map(|[pid, ..]| *pid)
        .collect()
}

/// A child and its tree, owned together by a manager whose child has no waiter thread (language
/// servers, the workspace host, plugin native sides): every reap of the root goes through it, so
/// that the group is killed and released at the right time.
pub struct Supervised {
    child: Child,
    tree: Tree,
    ended: bool,
    keep_leftovers: bool,
}

impl Supervised {
    pub fn spawn(command: Command) -> io::Result<Self> {
        let (child, tree) = spawn(command)?;
        Ok(Self {
            child,
            tree,
            ended: false,
            keep_leftovers: false,
        })
    }

    /// What the root leaves when it ends by itself is released, as for a task (a one-shot
    /// command whose build servers serve the next builds), not killed.
    pub fn keep_leftovers(mut self) -> Self {
        self.keep_leftovers = true;
        self
    }

    /// The child, to take its pipes. Never reap it there: use [`Supervised::is_running`].
    pub fn child(&mut self) -> &mut Child {
        &mut self.child
    }

    pub fn pid(&self) -> u32 {
        self.tree.pid()
    }

    /// Whether the root still runs. Once it has ended, what it left in its tree is killed (a
    /// server's own children, such as tsserver, end with it; see `keep_leftovers`) and the tree
    /// is released.
    pub fn is_running(&mut self) -> bool {
        if self.ended {
            return false;
        }
        if matches!(self.child.try_wait(), Ok(None)) {
            return true;
        }
        self.ended = true;
        if !self.keep_leftovers {
            self.tree.kill();
        }
        self.tree.release();
        false
    }

    /// Waits up to `timeout` for the root to end by itself; `true` when it did.
    pub fn wait_exit(&mut self, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        while self.is_running() {
            if Instant::now() >= deadline {
                return false;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        true
    }

    /// Kills the tree and reaps the root.
    pub fn kill(&mut self) {
        if self.is_running() {
            self.tree.kill();
            let _ = self.child.wait();
            self.keep_leftovers = false;
            self.is_running();
        }
    }

    /// Asks the tree to end, waits up to `grace`, then kills it.
    pub fn stop(&mut self, grace: Duration) {
        if self.is_running() {
            self.tree.terminate();
            self.wait_exit(grace);
            self.kill();
        }
    }
}

impl Drop for Supervised {
    fn drop(&mut self) {
        self.kill();
    }
}

/// Processes attached to the terminal `tty` (`pts/3`, `ttys003`), zombies left out: `ps -t` is
/// POSIX, the same on Linux and macOS.
#[cfg(unix)]
pub fn tty_processes(tty: &str) -> Vec<i32> {
    let output = Command::new("ps")
        .args(["-o", "pid=,stat=", "-t", tty])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output();
    let Ok(output) = output else {
        return Vec::new();
    };
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let pid = fields.next()?.parse().ok()?;
            (!fields.next().unwrap_or("").starts_with('Z')).then_some(pid)
        })
        .collect()
}

#[cfg(target_os = "linux")]
mod linux {
    use std::sync::mpsc;
    use std::sync::{Mutex, OnceLock};

    type Work = Box<dyn FnOnce() + Send>;

    /// Runs `work` on the spawner thread, which lives as long as Baku: the death signal of a
    /// child follows the thread that spawned it, and a pool thread may end at any time.
    /// `None` when that thread is unavailable.
    pub fn on_spawner<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Option<T> {
        static SPAWNER: OnceLock<Option<Mutex<mpsc::Sender<Work>>>> = OnceLock::new();
        let spawner = SPAWNER.get_or_init(|| {
            let (sender, works) = mpsc::channel::<Work>();
            std::thread::Builder::new()
                .name("process-spawner".into())
                .spawn(move || works.into_iter().for_each(|work| work()))
                .ok()
                .map(|_| Mutex::new(sender))
        });
        let (answer, answered) = mpsc::sync_channel(1);
        let work: Work = Box::new(move || {
            let _ = answer.send(work());
        });
        spawner
            .as_ref()?
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .send(work)
            .ok()?;
        answered.recv().ok()
    }
}

/// The watchdog of the process groups (Unix, see the module).
#[cfg(unix)]
mod watchdog {
    use std::collections::BTreeSet;
    use std::io::Write;
    use std::process::{Child, ChildStdin, Command, Stdio};
    use std::sync::Mutex;

    /// Lines `+g<pgid>` / `-g<pgid>` (a process group), `+s<sid>` / `-s<sid>` (a terminal's
    /// session). At the end of its input (Baku gone), the watchdog kills what is left; it
    /// ignores the signals of the terminal Baku may have been started from.
    const SCRIPT: &str = r#"trap '' HUP INT TERM QUIT
list=' '
while IFS= read -r line; do
  e=${line#?}
  case $line in
    +*) list="$list$e " ;;
    -*) case $list in *" $e "*) list="${list%% $e *} ${list#* $e }" ;; esac ;;
  esac
done
for e in $list; do
  case $e in
    g*) kill -s KILL -- "-${e#g}" "${e#g}" ;;
    s*) pkill -KILL -s "${e#s}"; kill -s KILL -- "-${e#s}" "${e#s}" ;;
  esac
done 2>/dev/null
"#;

    struct State {
        child: Option<(Child, ChildStdin)>,
        entries: BTreeSet<String>,
    }

    static STATE: Mutex<State> = Mutex::new(State {
        child: None,
        entries: BTreeSet::new(),
    });

    fn send(state: &mut State, line: &str) -> bool {
        state
            .child
            .as_mut()
            .is_some_and(|(_, input)| input.write_all(line.as_bytes()).is_ok())
    }

    pub fn watch(entry: String) {
        let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
        let line = format!("+{entry}\n");
        state.entries.insert(entry);
        if send(&mut state, &line) {
            return;
        }
        // First tree, or the watchdog was killed: a new one gets every entry.
        if let Some((mut old, _)) = state.child.take() {
            let _ = old.kill();
            let _ = old.wait();
        }
        let mut command = Command::new("/bin/sh");
        command
            .args(["-c", SCRIPT])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        match command.spawn() {
            Ok(mut child) => {
                if let Some(input) = child.stdin.take() {
                    state.child = Some((child, input));
                    let all: String = state.entries.iter().map(|e| format!("+{e}\n")).collect();
                    send(&mut state, &all);
                }
            }
            Err(e) => log::warn!("process watchdog not started: {e}"),
        }
    }

    pub fn unwatch(entry: &str) {
        let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
        if state.entries.remove(entry) {
            send(&mut state, &format!("-{entry}\n"));
        }
    }

    /// Process id of the watchdog (tests).
    #[allow(dead_code)]
    pub fn pid() -> Option<u32> {
        let state = STATE.lock().unwrap_or_else(|e| e.into_inner());
        state.child.as_ref().map(|(child, _)| child.id())
    }
}

/// Process id of the watchdog, once a tree has been started (tests, Unix).
#[cfg(unix)]
pub fn watchdog_pid() -> Option<u32> {
    watchdog::pid()
}

#[cfg(windows)]
mod windows {
    use std::ffi::c_void;
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};

    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_BREAKAWAY_OK, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE,
    };

    /// A job object with `KILL_ON_JOB_CLOSE`; `BREAKAWAY_OK` lets a process that asks for it
    /// leave (an installer, a browser that manages its own jobs) instead of failing to start.
    pub struct Job(HANDLE);

    // SAFETY: a job handle can be used from any thread.
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    fn limits(job: HANDLE, flags: u32) -> bool {
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = flags;
        // SAFETY: `info` is a valid structure of the size given.
        unsafe {
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            ) != 0
        }
    }

    impl Job {
        /// A new job holding `process` (a handle with `PROCESS_SET_QUOTA | PROCESS_TERMINATE`).
        pub fn assign(process: HANDLE) -> Option<Self> {
            // SAFETY: plain Win32 calls; the job is closed on failure.
            unsafe {
                let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if job.is_null() {
                    return None;
                }
                let job = Job(job);
                let flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;
                (limits(job.0, flags) && AssignProcessToJobObject(job.0, process) != 0)
                    .then_some(job)
            }
        }

        /// The job of a process known by its id (a shell started by ConPTY).
        pub fn adopt(pid: u32) -> Option<Self> {
            // SAFETY: the process handle is closed after the assignment.
            unsafe {
                let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
                if process.is_null() {
                    return None;
                }
                let job = Self::assign(process);
                CloseHandle(process);
                job
            }
        }

        pub fn terminate(&self) {
            // SAFETY: a valid job handle.
            unsafe {
                TerminateJobObject(self.0, 1);
            }
        }

        /// The processes left in the job are not killed when it closes.
        pub fn release(&self) {
            limits(self.0, 0);
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            // SAFETY: closed once; `KILL_ON_JOB_CLOSE` ends what is left unless released.
            unsafe {
                CloseHandle(self.0);
            }
        }
    }

    /// Without a job (the assignment failed): `taskkill /T /F`, which ships with every Windows.
    pub fn taskkill(pid: u32) {
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000)
            .status();
    }
}
