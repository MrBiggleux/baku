//! Engine benchmarks of specification §11 (issue #29, ADR 0008), in one run: the fast stage of
//! the explorer on generated solutions (100 and 1 000 SDK-style projects: open the solution,
//! read every project), directory listings (the 100 project folders of that solution, a flat
//! folder of 5 000 files), find in files on a generated tree of 20 000 files, and "Go to file"
//! on the same tree (its file index: built, then queried per key). Each case is run several
//! times on warm file caches; the median is kept.
//!
//! ```bash
//! cargo run --release -p baku-core --example bench            # table
//! cargo run --release -p baku-core --example bench -- --json  # JSON (scripts/bench.mjs, CI)
//! ```
//!
//! The generators are those of the `perf` and `search` examples (kept there for their own
//! command-line use).

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};

use baku_core::file_index::FileIndex;
use baku_core::files::list_dir;
use baku_core::search::{search, SearchOptions};
use baku_core::workspace::{open, parse_project, SolutionNode};

/// Generated solution of `count` SDK-style projects, each in its own folder with a few files.
fn generate_solution(dir: &Path, count: usize) -> PathBuf {
    let mut sln = String::from("Microsoft Visual Studio Solution File, Format Version 12.00\n");
    for i in 0..count {
        let name = format!("Project{i:04}");
        let project_dir = dir.join("src").join(&name);
        std::fs::create_dir_all(project_dir.join("Services")).unwrap();
        let reference = if i > 0 {
            format!(
                r#"<ProjectReference Include="..\Project{:04}\Project{:04}.csproj" />"#,
                i - 1,
                i - 1
            )
        } else {
            String::new()
        };
        std::fs::write(
            project_dir.join(format!("{name}.csproj")),
            format!(
                r#"<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net9.0</TargetFramework></PropertyGroup><ItemGroup>{reference}<PackageReference Include="Serilog" Version="4.1.0" /></ItemGroup></Project>"#
            ),
        )
        .unwrap();
        for file in ["Program.cs", "Services/OrderService.cs", "appsettings.json"] {
            std::fs::write(project_dir.join(file), "// generated\n").unwrap();
        }
        sln.push_str(&format!(
            "Project(\"{{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}}\") = \"{name}\", \"src\\{name}\\{name}.csproj\", \"{{00000000-0000-0000-0000-{i:012}}}\"\nEndProject\n"
        ));
    }
    let path = dir.join("Generated.sln");
    std::fs::write(&path, sln).unwrap();
    path
}

/// Generated tree of `count` C#-like files of about 60 lines, and a `.gitignore`d `bin/`.
fn generate_tree(dir: &Path, count: usize) {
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
    let bin = dir.join("bin/Debug");
    std::fs::create_dir_all(&bin).unwrap();
    for i in 0..count / 10 {
        std::fs::write(bin.join(format!("out{i}.txt")), "Order Order Order\n").unwrap();
    }
}

/// Median duration of `runs` runs of `f` (after one warm-up run), in milliseconds.
fn median_ms(runs: usize, mut f: impl FnMut()) -> f64 {
    f();
    let mut times: Vec<f64> = (0..runs)
        .map(|_| {
            let start = Instant::now();
            f();
            start.elapsed().as_secs_f64() * 1000.0
        })
        .collect();
    times.sort_by(f64::total_cmp);
    times[times.len() / 2]
}

/// Explorer fast stage: open the solution, then read and parse every project file.
fn open_solution(path: &Path) -> usize {
    let workspace = open(path).expect("cannot open the workspace");
    let mut read = 0;
    for node in workspace.solution.projects() {
        if let SolutionNode::Project { path, .. } = node {
            if let Ok(text) = std::fs::read_to_string(workspace.root.join(path)) {
                read += usize::from(parse_project(&text).is_ok());
            }
        }
    }
    read
}

fn options(query: &str, change: impl FnOnce(&mut SearchOptions)) -> SearchOptions {
    let mut options = SearchOptions {
        query: query.to_owned(),
        ..SearchOptions::default()
    };
    change(&mut options);
    options
}

fn main() {
    let json = std::env::args().any(|a| a == "--json");
    let mut results: Vec<(&str, f64)> = Vec::new();
    let mut note = |name: &'static str, value: f64| {
        if !json {
            println!("  {name:<34} {value:>9.2} ms");
        }
        results.push((name, value));
    };

    if !json {
        println!("Engine benchmarks (median of warm runs)");
    }
    // Explorer, fast stage (spec: "100-project solution: explorer visible < 2 s").
    for (count, runs, name) in [
        (100, 15, "solution_100_projects_ms"),
        (1000, 7, "solution_1000_projects_ms"),
    ] {
        let temp = tempfile::tempdir().unwrap();
        let path = generate_solution(temp.path(), count);
        let mut read = 0;
        let ms = median_ms(runs, || read = open_solution(&path));
        assert_eq!(read, count, "every generated project is read");
        note(name, ms);
        if count == 100 {
            // Listing: the folder of every project, as when the tree is expanded.
            let root = temp.path().to_owned();
            let ms = median_ms(15, || {
                for i in 0..count {
                    let entries = list_dir(&root, &format!("src/Project{i:04}"), &[], false)
                        .expect("listing failed");
                    assert_eq!(entries.len(), 4);
                }
            });
            note("list_100_project_folders_ms", ms);
        }
    }

    // Listing of a flat folder of 5 000 files (generated code, assets…).
    let flat = tempfile::tempdir().unwrap();
    std::fs::write(flat.path().join(".gitignore"), "*.tmp\n").unwrap();
    for i in 0..5000 {
        std::fs::write(flat.path().join(format!("File{i:04}.cs")), "").unwrap();
    }
    note(
        "list_flat_5000_files_ms",
        median_ms(15, || {
            assert_eq!(list_dir(flat.path(), "", &[], false).unwrap().len(), 5001);
        }),
    );

    // Find in files on 20 000 files (the UI debounces and cancels: a search never waits).
    let tree = tempfile::tempdir().unwrap();
    generate_tree(tree.path(), 20_000);
    let cases: [(&'static str, SearchOptions); 4] = [
        ("search_common_literal_ms", options("Order", |_| {})),
        ("search_rare_literal_ms", options("Service1234", |_| {})),
        (
            "search_regex_ms",
            options(r"Get\w+Async", |o| o.regex = true),
        ),
        (
            "search_no_match_all_files_ms",
            options("zzzz-not-found", |o| o.include_ignored = true),
        ),
    ];
    for (name, options) in cases {
        note(
            name,
            median_ms(9, || {
                let cancel = AtomicBool::new(false);
                search(
                    tree.path(),
                    &options,
                    &cancel,
                    Duration::from_millis(50),
                    |_| {},
                )
                .expect("search failed");
            }),
        );
    }

    // Go to file (issue #41): the index of the 20 000 files (walked once in the background),
    // then a query per key, as typed.
    note(
        "file_index_20000_files_ms",
        median_ms(9, || {
            let index = FileIndex::build_now(tree.path());
            assert_eq!(index.status().0, 20_001);
        }),
    );
    let index = FileIndex::build_now(tree.path());
    for (name, query) in [
        ("file_query_one_letter_ms", "s"),
        ("file_query_word_ms", "service123"),
        ("file_query_path_ms", "mod004/feat1 svc"),
    ] {
        note(
            name,
            median_ms(15, || {
                let (found, _) = index.query(query, 50);
                assert!(!found.is_empty() || query.contains("svc"));
            }),
        );
    }

    if json {
        let engine: serde_json::Map<String, serde_json::Value> = results
            .into_iter()
            .map(|(name, value)| {
                (
                    name.to_owned(),
                    serde_json::json!((value * 1000.0).round() / 1000.0),
                )
            })
            .collect();
        let out = serde_json::json!({
            "engine": engine,
            "machine": {
                "os": std::env::consts::OS,
                "arch": std::env::consts::ARCH,
                "cpus": std::thread::available_parallelism().map_or(0, |n| n.get()),
            },
        });
        println!("{}", serde_json::to_string_pretty(&out).unwrap());
    }
}
