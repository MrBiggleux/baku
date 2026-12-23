//! Workspace trust (ADR 0023): once the application has installed its decisions, what runs the
//! code of a folder is refused outside the trusted ones. And every file that starts a process is
//! known here: a new one either asks `trust::require`, or says why it does not have to.

use std::path::{Path, PathBuf};

use baku_core::process::{ProcessSpec, Processes};
use baku_core::trust::{self, TrustDecision, TrustStore};
use baku_core::ErrorCode;

/// Files that start processes without asking, and why.
const EXEMPT: &[(&str, &str)] = &[
    (
        "arduino/cli.rs",
        "builds arduino-cli commands; `arduino/runs.rs` starts the sketch ones",
    ),
    ("arduino/debug.rs", "probe-rs lists its chips"),
    ("dap/processes.rs", "lists the processes of the machine"),
    (
        "diagnostics.rs",
        "Baku's diagnostics host, in its own folder",
    ),
    (
        "dotnet/dev_certs.rs",
        "`dotnet dev-certs https --check`, in the temporary folder",
    ),
    ("dotnet/locate.rs", "`dotnet --list-sdks`"),
    ("dotnet/netfx/msbuild.rs", "vswhere"),
    ("loginu.rs", "opens Loginu"),
    (
        "lsp/server.rs",
        "the starters ask (`src-tauri/src/lsp.rs`): some servers are safe",
    ),
    ("node.rs", "`node --version`"),
    ("prerequisites.rs", "versions of the installed tools"),
    ("process/lifetime.rs", "`ps`, `taskkill`"),
    ("process_details.rs", "`ps`"),
    ("shell_env.rs", "the user's login shell, in the home folder"),
    ("shells.rs", "lists the WSL distributions"),
];

fn sources(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).unwrap().flatten() {
        let path = entry.path();
        if path.is_dir() {
            sources(&path, out);
        } else if path.extension().is_some_and(|e| e == "rs") {
            out.push(path);
        }
    }
}

#[test]
fn every_process_start_asks_for_trust() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut files = Vec::new();
    sources(&root, &mut files);
    let mut starting = Vec::new();
    for file in files {
        let text = std::fs::read_to_string(&file).unwrap();
        // The unit tests at the end of a file start what they want.
        let code = text.split("#[cfg(test)]\nmod ").next().unwrap_or_default();
        if !code.contains("Command::new(") {
            continue;
        }
        let name = file
            .strip_prefix(&root)
            .unwrap()
            .to_string_lossy()
            .replace('\\', "/");
        let exempt = EXEMPT.iter().any(|(f, _)| *f == name);
        assert!(
            code.contains("trust::require(") || exempt,
            "{name} starts a process: call `crate::trust::require` with its folder, or say in \
             EXEMPT why it runs nothing of a workspace"
        );
        starting.push(name);
    }
    for (file, _) in EXEMPT {
        assert!(
            starting.iter().any(|name| name == file),
            "{file} starts no process any more: remove it from EXEMPT"
        );
    }
}

#[test]
fn an_untrusted_folder_runs_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let repo = dir.path().join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    std::fs::write(repo.join("Cargo.toml"), "[package]\nname = \"a\"\n").unwrap();
    // The process of this test only: the other test does not run anything.
    let store = trust::install(TrustStore::new(dir.path().join("trust.json"), []));

    let processes = Processes::new(|_| {});
    let spec = ProcessSpec {
        program: std::env::current_exe().unwrap().display().to_string(),
        args: vec!["--list".into()],
        cwd: repo.display().to_string(),
        ..Default::default()
    };
    let refused = processes.start("tab", spec.clone()).unwrap_err();
    assert_eq!(refused.code, ErrorCode::WorkspaceUntrusted);
    let refused = baku_core::cargo::discover(&repo).unwrap_err();
    assert_eq!(refused.code, ErrorCode::WorkspaceUntrusted);
    // No folder: Baku's own installs, in the home folder.
    let installs = ProcessSpec {
        cwd: String::new(),
        ..spec.clone()
    };
    processes.start("tab", installs).unwrap();

    store.set(&repo, Some(TrustDecision::Trusted)).unwrap();
    processes.start("tab", spec.clone()).unwrap();

    store.set(&repo, Some(TrustDecision::Restricted)).unwrap();
    let refused = processes.start("tab", spec).unwrap_err();
    assert_eq!(refused.code, ErrorCode::WorkspaceUntrusted);
}
