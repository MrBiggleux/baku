//! Performance of find in files (issue #19). Generates a tree of N source files (C#-like, about
//! 60 lines each, with a `.gitignore`d `bin/` folder) in a temporary folder, or uses the folder
//! given, then times a few typical searches (twice each; the second run has the file cache of the first).
//!
//! ```bash
//! cargo run --release -p baku-core --example search               # generated, 20 000 files
//! cargo run --release -p baku-core --example search -- 50000      # generated, 50 000 files
//! cargo run --release -p baku-core --example search -- path/to/repo
//! ```

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};

use baku_core::search::{search, SearchOptions};

fn generate(dir: &Path, count: usize) -> PathBuf {
    std::fs::write(dir.join(".gitignore"), "bin/\nobj/\n").unwrap();
    for i in 0..count {
        let folder = dir.join(format!(
            "src/Module{:03}/Feature{:02}",
            i / 200,
            (i / 10) % 20
        ));
        std::fs::create_dir_all(&folder).unwrap();
        let mut text = format!("namespace Contoso.Module{:03};\n\n", i / 200);
        text.push_str(&format!("public sealed class Service{i}\n{{\n"));
        for line in 0..55 {
            match line % 11 {
                0 => text.push_str(&format!(
                    "    public async Task<Order> GetOrderAsync(int id) => await _repository.FindAsync(id + {line});\n"
                )),
                5 => text.push_str("    // TODO: cache the results of this call\n"),
                _ => text.push_str(&format!(
                    "    private readonly int _value{line} = Compute({i}, {line}) * Factor;\n"
                )),
            }
        }
        text.push_str("}\n");
        std::fs::write(folder.join(format!("Service{i}.cs")), text).unwrap();
    }
    // Build output, ignored by default.
    let bin = dir.join("bin/Debug");
    std::fs::create_dir_all(&bin).unwrap();
    for i in 0..count / 10 {
        std::fs::write(bin.join(format!("out{i}.txt")), "Order Order Order\n").unwrap();
    }
    dir.to_owned()
}

fn main() {
    let arg = std::env::args().nth(1);
    let temp = tempfile::tempdir().unwrap();
    let root = match arg.as_deref().map(|a| (a, a.parse::<usize>())) {
        Some((path, Err(_))) => PathBuf::from(path),
        Some((_, Ok(count))) => generate(temp.path(), count),
        None => generate(temp.path(), 20_000),
    };
    println!("{}", root.display());

    let cases: [(&str, SearchOptions); 5] = [
        ("literal, common (`Order`)", options("Order", |_| {})),
        (
            "literal, rare (`Service1234`)",
            options("Service1234", |_| {}),
        ),
        ("whole word, case (`Task`)", {
            options("Task", |o| {
                o.whole_word = true;
                o.case_sensitive = true;
            })
        }),
        (
            "regex (`Get\\w+Async`)",
            options(r"Get\w+Async", |o| o.regex = true),
        ),
        ("no match, ignored included", {
            options("zzzz-not-found", |o| o.include_ignored = true)
        }),
    ];
    for (name, options) in cases {
        for run in ["1st", "2nd"] {
            let cancel = AtomicBool::new(false);
            let start = Instant::now();
            let mut first = None;
            let mut batches = 0;
            let stats = search(&root, &options, &cancel, Duration::from_millis(50), |_| {
                batches += 1;
                first.get_or_insert_with(|| start.elapsed());
            })
            .expect("search failed");
            println!(
                "{name:<32} {run}: {:>7.1} ms (first batch {:>6.1} ms, {batches} batches) · {} files searched · {} matches in {} files{}",
                start.elapsed().as_secs_f64() * 1000.0,
                first.unwrap_or_default().as_secs_f64() * 1000.0,
                stats.searched,
                stats.matches,
                stats.files,
                if stats.limit_hit { " (limit reached)" } else { "" },
            );
        }
    }
}

fn options(query: &str, change: impl FnOnce(&mut SearchOptions)) -> SearchOptions {
    let mut options = SearchOptions {
        query: query.to_owned(),
        ..SearchOptions::default()
    };
    change(&mut options);
    options
}
