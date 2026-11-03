//! Timings of the Git state (issue #75, docs/performance.md) on a real repository:
//!
//! ```bash
//! cargo run --release -p baku-core --example vcs -- path/to/repo [path/of/a/file]
//! ```
//!
//! Reports `info` (branch, ahead / behind), the whole status (cold, then warm), the status of a
//! batch of 50 paths (what a save or a watcher batch costs), the lines of a file against HEAD
//! and its blame, and `info` on a folder outside any repository.

use std::path::Path;
use std::time::Instant;

use baku_core::git::{blame, info, lines, status};

fn time<T>(label: &str, runs: usize, mut work: impl FnMut() -> T) -> T {
    let mut best = f64::MAX;
    let mut out = None;
    for _ in 0..runs {
        let start = Instant::now();
        out = Some(work());
        best = best.min(start.elapsed().as_secs_f64() * 1000.0);
    }
    println!("{label:<44} {best:>9.1} ms (best of {runs})");
    out.expect("one run")
}

fn main() {
    let mut args = std::env::args().skip(1);
    let root = args.next().expect("usage: vcs <repository> [file]");
    let root = Path::new(&root);
    let file = args.next();

    let found = time("info (branch, ahead / behind)", 5, || info(root).unwrap());
    let found = found.expect("not a repository");
    println!(
        "  branch {:?}, ahead {}, behind {}",
        found.branch, found.ahead, found.behind
    );

    time("open the repository", 10, || {
        baku_core::git::open(root).unwrap()
    });
    time("open + index", 10, || {
        baku_core::git::open(root)
            .unwrap()
            .unwrap()
            .repo
            .index()
            .unwrap()
            .len()
    });
    let repo = git2::Repository::open(root).unwrap();
    let tracked = repo.index().unwrap().len();
    println!("  {tracked} tracked files");

    let cold = time("status, whole (first run)", 1, || {
        status::status(root, None).unwrap()
    });
    println!("  {} changed paths", cold.entries.len());
    time("status, whole", 5, || status::status(root, None).unwrap());

    // A batch of the watcher: 50 tracked paths spread over the repository.
    let index = repo.index().unwrap();
    let step = (tracked / 50).max(1);
    let batch: Vec<String> = index
        .iter()
        .step_by(step)
        .take(50)
        .map(|e| String::from_utf8_lossy(&e.path).into_owned())
        .collect();
    time("status, a batch of 50 paths", 10, || {
        status::status(root, Some(&batch)).unwrap()
    });
    time("status, one path (a save)", 10, || {
        status::status(root, Some(&batch[..1])).unwrap()
    });

    let file = file.unwrap_or_else(|| batch[batch.len() / 2].clone());
    let text = std::fs::read_to_string(root.join(&file)).unwrap_or_default();
    let edited = format!("// edited\n{text}");
    println!("  file {file} ({} lines)", text.lines().count());
    time("lines against HEAD (gutter)", 10, || {
        lines::line_changes(root, &file, &edited).unwrap()
    });
    time("blame of the file", 3, || {
        blame::blame(root, &file, &edited).unwrap()
    });

    let outside = std::env::temp_dir().join("baku-vcs-outside");
    std::fs::create_dir_all(&outside).unwrap();
    time("info outside a repository", 10, || info(&outside).unwrap());
}
