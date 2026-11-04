//! Performance of the fast explorer stage (spec §11: "100-project solution: explorer visible
//! < 2 s"). Generates a solution of N SDK-style projects in a temporary folder, or uses the
//! one given, then times opening it and reading every project file.
//!
//! ```bash
//! cargo run --release -p baku-core --example perf            # generated, 100 projects
//! cargo run --release -p baku-core --example perf -- 500     # generated, 500 projects
//! cargo run --release -p baku-core --example perf -- path/to/App.sln
//! ```

use std::path::{Path, PathBuf};
use std::time::Instant;

use baku_core::workspace::{open, parse_project, SolutionNode};

fn generate(dir: &Path, count: usize) -> PathBuf {
    let mut sln = String::from("Microsoft Visual Studio Solution File, Format Version 12.00\n");
    for i in 0..count {
        let name = format!("Project{i:03}");
        let project_dir = dir.join("src").join(&name);
        std::fs::create_dir_all(&project_dir).unwrap();
        let reference = if i > 0 {
            format!(
                r#"<ProjectReference Include="..\Project{:03}\Project{:03}.csproj" />"#,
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
        sln.push_str(&format!(
            "Project(\"{{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}}\") = \"{name}\", \"src\\{name}\\{name}.csproj\", \"{{00000000-0000-0000-0000-{i:012}}}\"\nEndProject\n"
        ));
    }
    let path = dir.join("Generated.sln");
    std::fs::write(&path, sln).unwrap();
    path
}

fn main() {
    let arg = std::env::args().nth(1);
    let temp = tempfile::tempdir().unwrap();
    let path = match arg.as_deref().map(|a| (a, a.parse::<usize>())) {
        Some((path, Err(_))) => PathBuf::from(path),
        Some((_, Ok(count))) => generate(temp.path(), count),
        None => generate(temp.path(), 100),
    };

    let start = Instant::now();
    let workspace = open(&path).expect("cannot open the workspace");
    let opened = start.elapsed();

    let projects: Vec<String> = workspace
        .solution
        .projects()
        .into_iter()
        .filter_map(|node| match node {
            SolutionNode::Project { path, .. } => Some(path.clone()),
            _ => None,
        })
        .collect();
    let start = Instant::now();
    let mut read = 0;
    for project in &projects {
        if let Ok(text) = std::fs::read_to_string(workspace.root.join(project)) {
            if parse_project(&text).is_ok() {
                read += 1;
            }
        }
    }
    let parsed = start.elapsed();

    println!("{}: {} projects", path.display(), projects.len());
    println!("  open solution      {opened:>10.2?}");
    println!("  read {read:>4} projects {parsed:>10.2?}");
    println!("  total              {:>10.2?}", opened + parsed);
}
