//! Discovery by the test platform after a build (`dotnet test --list-tests`, or the test
//! application's `--list-tests` on Microsoft.Testing.Platform): the names it prints, and the
//! tests they add to what the sources showed (inherited tests, generated ones, theories whose
//! data comes from elsewhere).

use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use super::TestCase;
use crate::process::lifetime::Supervised;
use crate::process::{resolve_program, ProcessSpec};
use crate::{Error, ErrorCode};

/// Names printed by `--list-tests`: VSTest prints them under "The following Tests are
/// available:", Microsoft.Testing.Platform before its "Test discovery summary".
pub fn parse_list_output(output: &str) -> Vec<String> {
    let lines: Vec<&str> = output.lines().map(|l| l.trim_end_matches('\r')).collect();
    if let Some(start) = lines
        .iter()
        .position(|l| l.trim() == "The following Tests are available:")
    {
        return lines[start + 1..]
            .iter()
            .take_while(|l| l.starts_with(char::is_whitespace) && !l.trim().is_empty())
            .map(|l| l.trim().to_owned())
            .collect();
    }
    let Some(end) = lines
        .iter()
        .position(|l| l.trim_start().starts_with("Test discovery summary"))
    else {
        return Vec::new();
    };
    lines[..end]
        .iter()
        .rev()
        .skip_while(|l| l.trim().is_empty())
        .take_while(|l| l.starts_with("  ") && !l.trim().is_empty())
        .map(|l| l.trim().to_owned())
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect()
}

/// Method part of a listed name: `Ns.C.M(x: 1)` → `Ns.C.M`, `Even (2)` → `Even`.
fn without_arguments(name: &str) -> &str {
    name.split('(').next().unwrap_or(name).trim_end()
}

/// Tests that the listed names add to `known` (the tests found in the sources): a name that
/// matches a known test by id or by method name adds nothing; the others become tests of
/// their own, grouped by namespace and class when the name is qualified.
pub fn extra_tests(known: &[TestCase], listed: &[String]) -> Vec<TestCase> {
    let mut extra: Vec<TestCase> = Vec::new();
    for name in listed {
        let method = without_arguments(name);
        let found = known
            .iter()
            .any(|t| t.id == method || t.name == method || t.id.ends_with(&format!(".{method}")));
        if found || extra.iter().any(|t| t.id == method) {
            continue;
        }
        let (suite, short) = match method.rsplit_once('.') {
            Some((class_path, short)) => {
                let (namespace, class) = class_path.rsplit_once('.').unwrap_or(("", class_path));
                (vec![namespace.to_owned(), class.to_owned()], short)
            }
            None => (Vec::new(), method),
        };
        extra.push(TestCase {
            id: method.to_owned(),
            name: short.to_owned(),
            suite,
            file: String::new(),
            line: 0,
            skip: false,
        });
    }
    extra
}

/// Runs a command to its end and returns its output (stdout then stderr); killed after
/// `timeout`.
pub fn capture(spec: &ProcessSpec, timeout: Duration) -> Result<String, Error> {
    crate::trust::require(Path::new(&spec.cwd))?;
    let mut command = Command::new(resolve_program(&spec.program));
    command
        .args(&spec.args)
        .current_dir(&spec.cwd)
        .envs(&spec.env)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // `dotnet test --list-tests` starts testhost, vitest its workers: killed with it on a
    // timeout, and when Baku ends.
    let mut child = Supervised::spawn(command)
        .map_err(|e| Error::from(e).subject(&spec.program))?
        .keep_leftovers();
    let pipes = child.child();
    let readers: Vec<_> = [
        pipes
            .stdout
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
        pipes
            .stderr
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
    ]
    .into_iter()
    .flatten()
    .map(|mut pipe| {
        std::thread::spawn(move || {
            let mut text = Vec::new();
            let _ = pipe.read_to_end(&mut text);
            String::from_utf8_lossy(&text).into_owned()
        })
    })
    .collect();
    if !child.wait_exit(timeout) {
        child.kill();
        return Err(Error::new(ErrorCode::Timeout).subject(&spec.program));
    }
    Ok(readers
        .into_iter()
        .filter_map(|r| r.join().ok())
        .collect::<Vec<_>>()
        .join("\n"))
}

/// Names listed for a build of a project (its build stamp, the names).
type Listed = (SystemTime, Vec<String>);

/// Listed names by project file, kept while its build output keeps its modification time.
#[derive(Clone, Default)]
pub struct ListingCache {
    entries: Arc<Mutex<HashMap<PathBuf, Listed>>>,
}

impl ListingCache {
    pub fn get(&self, project: &Path, stamp: SystemTime) -> Option<Vec<String>> {
        let entries = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        entries
            .get(project)
            .filter(|(s, _)| *s == stamp)
            .map(|(_, names)| names.clone())
    }

    pub fn put(&self, project: &Path, stamp: SystemTime, names: Vec<String>) {
        let mut entries = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        entries.insert(project.to_owned(), (stamp, names));
    }
}

/// Newest modification time of the project's assemblies under `bin/` (`bin/<config>/<tfm>/
/// <name>.dll`), what `--list-tests --no-build` reads: `None` when it was never built.
pub fn build_stamp(project_file: &Path) -> Option<SystemTime> {
    let dir = project_file.parent()?;
    let stem = project_file.file_stem()?.to_string_lossy().into_owned();
    let mut newest = None;
    let mut visit = |path: PathBuf| {
        if let Ok(modified) = std::fs::metadata(&path).and_then(|m| m.modified()) {
            newest = newest.max(Some(modified));
        }
    };
    for configuration in std::fs::read_dir(dir.join("bin")).ok()?.flatten() {
        for tfm in std::fs::read_dir(configuration.path())
            .into_iter()
            .flatten()
            .flatten()
        {
            visit(tfm.path().join(format!("{stem}.dll")));
            // `bin/<config>/<platform>/<tfm>/`.
            for inner in std::fs::read_dir(tfm.path())
                .into_iter()
                .flatten()
                .flatten()
            {
                if inner.path().is_dir() {
                    visit(inner.path().join(format!("{stem}.dll")));
                }
            }
        }
    }
    newest
}

#[cfg(test)]
mod tests {
    use super::*;

    const VSTEST: &str =
        "Test run for /w/XTests/bin/Debug/net8.0/XTests.dll (.NETCoreApp,Version=v8.0)
Microsoft (R) Test Execution Command Line Tool Version 17.8.0 (x64)
Copyright (c) Microsoft Corporation.  All rights reserved.

The following Tests are available:
    XTests.UnitTest1.Passes
    XTests.UnitTest1.Even(x: 1)
    XTests.UnitTest1.Even(x: 2)
    XTests.UnitTest1+Nested.Inner
    XTests.Inherited.FromBase
";

    const MTP: &str = "
  X3Tests.UnitTest1.Passes
  X3Tests.UnitTest1.Even(x: 1)

Test discovery summary: found 2 test(s) - /w/X3Tests/bin/Debug/net8.0/X3Tests.dll (net8.0|x64)
  duration: 180ms
";

    #[test]
    fn names_of_both_platforms() {
        assert_eq!(
            parse_list_output(VSTEST),
            [
                "XTests.UnitTest1.Passes",
                "XTests.UnitTest1.Even(x: 1)",
                "XTests.UnitTest1.Even(x: 2)",
                "XTests.UnitTest1+Nested.Inner",
                "XTests.Inherited.FromBase",
            ]
        );
        assert_eq!(
            parse_list_output(MTP),
            ["X3Tests.UnitTest1.Passes", "X3Tests.UnitTest1.Even(x: 1)"]
        );
        // NUnit and MSTest list bare names.
        let nunit = "The following Tests are available:\n    Even(1)\n    Fails\n";
        assert_eq!(parse_list_output(nunit), ["Even(1)", "Fails"]);
        assert!(parse_list_output("Build FAILED.").is_empty());
    }

    #[test]
    fn only_unknown_names_become_tests() {
        let known = |id: &str, name: &str| TestCase {
            id: id.into(),
            name: name.into(),
            suite: vec![],
            file: "a.cs".into(),
            line: 3,
            skip: false,
        };
        let known = vec![
            known("XTests.UnitTest1.Passes", "Passes"),
            known("XTests.UnitTest1.Even", "Even"),
            known("XTests.UnitTest1+Nested.Inner", "Inner"),
        ];
        let extra = extra_tests(&known, &parse_list_output(VSTEST));
        assert_eq!(extra.len(), 1);
        assert_eq!(extra[0].id, "XTests.Inherited.FromBase");
        assert_eq!(extra[0].suite, ["XTests", "Inherited"]);
        assert_eq!(extra[0].name, "FromBase");
        // Bare names match by method name.
        assert!(extra_tests(&known, &["Even (2)".into()]).is_empty());
    }

    #[test]
    fn build_stamp_of_a_built_project() {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("A.Tests.csproj");
        std::fs::write(&project, "<Project />").unwrap();
        assert_eq!(build_stamp(&project), None);
        std::fs::create_dir_all(dir.path().join("bin/Debug/net8.0")).unwrap();
        std::fs::write(dir.path().join("bin/Debug/net8.0/A.Tests.dll"), "x").unwrap();
        assert!(build_stamp(&project).is_some());
    }
}
