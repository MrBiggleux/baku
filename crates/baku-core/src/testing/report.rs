//! Results of a test run, read from the reports the runners write: TRX (VSTest's logger, the
//! TRX report of Microsoft.Testing.Platform, xUnit.net v3's own), Jest-style JSON (Vitest and
//! Jest), Playwright's JSON, and the output of Karma's progress reporter (it writes no file).

use std::path::Path;

use bestiaire_logparse::ansi;
use serde::Serialize;

use super::{TestFramework, TestProject};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum TestOutcome {
    Passed,
    Failed,
    Skipped,
}

/// Result of one test, or of one case of a parameterised test.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    /// The id of its [`super::TestCase`] (method level for .NET); empty for Karma, whose
    /// output only gives the full name (`name`).
    pub id: String,
    /// Display name: the case (`Even(x: 1)`), the test title, or (Karma) the full name.
    pub name: String,
    /// Groups, as [`super::TestCase::suite`], for a test the sources did not show.
    pub suite: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    pub outcome: TestOutcome,
    pub duration_ms: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stack: Option<String>,
    /// What the test wrote (`StdOut` of TRX, Playwright's stdout).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
}

/// Counts printed by a runner (Karma), when its report lists the failures only.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestSummary {
    pub total: u32,
    pub executed: u32,
    pub failed: u32,
    pub skipped: u32,
}

/// Everything read after a run.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestRunReport {
    pub results: Vec<TestResult>,
    /// A report was found (a run that failed before testing has none: build error…).
    pub found: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<TestSummary>,
    /// The tests not listed passed (Karma lists only its failures).
    pub others_passed: bool,
}

fn clean(text: &str) -> String {
    ansi::strip(text)
        .replace("file:///", "/")
        .replace("\r\n", "\n")
        .trim_end()
        .to_owned()
}

/// Message and stack of a failure text: the stack starts at the first `at …` line.
fn split_failure(text: &str) -> (Option<String>, Option<String>) {
    let text = clean(text);
    let lines: Vec<&str> = text.lines().collect();
    let start = lines
        .iter()
        .position(|l| l.trim_start().starts_with("at "))
        .unwrap_or(lines.len());
    let message = lines[..start].join("\n").trim().to_owned();
    let stack = lines[start..].join("\n");
    (
        (!message.is_empty()).then_some(message),
        (!stack.trim().is_empty()).then_some(stack),
    )
}

/// Location of the first frame of a .NET stack trace: `… in /path/File.cs:line 20`.
fn dotnet_frame(stack: &str) -> Option<(String, u32)> {
    stack.lines().find_map(|line| {
        let (_, location) = line.split_once(" in ")?;
        let (file, number) = location.rsplit_once(":line ")?;
        Some((file.trim().to_owned(), number.trim().parse().ok()?))
    })
}

/// `hh:mm:ss.fffffff` in milliseconds.
fn trx_duration(text: &str) -> f64 {
    let mut parts = text.split(':');
    let (Some(h), Some(m), Some(s)) = (parts.next(), parts.next(), parts.next()) else {
        return 0.0;
    };
    let h: f64 = h.parse().unwrap_or(0.0);
    let m: f64 = m.parse().unwrap_or(0.0);
    let s: f64 = s.parse().unwrap_or(0.0);
    ((h * 60.0 + m) * 60.0 + s) * 1000.0
}

/// Results of a TRX file (any producer): `UnitTest` definitions give the class and method,
/// `UnitTestResult`s the outcome of each test or case.
pub fn parse_trx(text: &str) -> Vec<TestResult> {
    let text = text.trim_start_matches('\u{feff}');
    let Ok(document) = roxmltree::Document::parse(text) else {
        return Vec::new();
    };
    let methods: std::collections::HashMap<&str, (&str, &str)> = document
        .descendants()
        .filter(|n| n.has_tag_name("UnitTest"))
        .filter_map(|test| {
            let method = test.children().find(|c| c.has_tag_name("TestMethod"))?;
            Some((
                test.attribute("id")?,
                (method.attribute("className")?, method.attribute("name")?),
            ))
        })
        .collect();
    let child_text = |node: roxmltree::Node, path: &[&str]| -> Option<String> {
        let mut current = node;
        for name in path {
            current = current.children().find(|c| c.has_tag_name(*name))?;
        }
        current.text().map(clean).filter(|t| !t.is_empty())
    };
    let mut results = Vec::new();
    for result in document
        .descendants()
        .filter(|n| n.has_tag_name("UnitTestResult"))
        // Data-driven MSTest (older versions): the parent only sums up its inner results.
        .filter(|n| !n.children().any(|c| c.has_tag_name("InnerResults")))
    {
        let test_id = result.attribute("testId").unwrap_or("");
        let test_name = result.attribute("testName").unwrap_or("");
        let (class, method) = methods.get(test_id).copied().unwrap_or(("", test_name));
        let method = method.split('(').next().unwrap_or(method).trim_end();
        let id = if class.is_empty() {
            method.to_owned()
        } else {
            format!("{class}.{method}")
        };
        let name = test_name
            .strip_prefix(class)
            .and_then(|rest| rest.strip_prefix('.'))
            .unwrap_or(test_name)
            .to_owned();
        let outcome = match result.attribute("outcome").unwrap_or("") {
            "Passed" | "PassedButRunAborted" | "Warning" | "Completed" => TestOutcome::Passed,
            "Failed" | "Error" | "Timeout" | "Aborted" => TestOutcome::Failed,
            _ => TestOutcome::Skipped,
        };
        let message = child_text(result, &["Output", "ErrorInfo", "Message"]);
        let stack = child_text(result, &["Output", "ErrorInfo", "StackTrace"]);
        let output = child_text(result, &["Output", "StdOut"]);
        let (namespace, class_name) = class.rsplit_once('.').unwrap_or(("", class));
        let frame = stack.as_deref().and_then(dotnet_frame);
        results.push(TestResult {
            id,
            name,
            suite: vec![namespace.to_owned(), class_name.to_owned()],
            file: frame.as_ref().map(|(f, _)| f.clone()),
            line: frame.map(|(_, l)| l),
            outcome,
            duration_ms: trx_duration(result.attribute("duration").unwrap_or("")),
            // A skipped xUnit test writes its reason to StdOut: it is its message.
            message: message.or_else(|| {
                (outcome == TestOutcome::Skipped)
                    .then(|| output.clone())
                    .flatten()
            }),
            stack,
            output: output.filter(|_| outcome != TestOutcome::Skipped),
        });
    }
    results
}

/// `path` (absolute, as the runner printed it) relative to `root`, `/` separators.
fn relative(root: &Path, path: &str) -> String {
    let normal = |p: &str| p.replace('\\', "/");
    let path = normal(path);
    let root = normal(&root.to_string_lossy());
    let root = root.trim_end_matches('/');
    path.strip_prefix(root)
        .map(|rest| rest.trim_start_matches('/').to_owned())
        .unwrap_or(path)
}

/// Id of a JavaScript test, as [`super::scan::scan_js`] builds it.
fn js_id(file: &str, titles: &[String]) -> String {
    format!("{file}::{}", titles.join(" > "))
}

/// Results of Vitest's `json` reporter or Jest's `--json` (the same shape): `root` is the
/// root of the workspace, for the ids.
pub fn parse_jest_json(text: &str, root: &Path, package_dir: &str) -> Vec<TestResult> {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(text) else {
        return Vec::new();
    };
    let mut results = Vec::new();
    for file in json["testResults"].as_array().into_iter().flatten() {
        let path = relative(root, file["name"].as_str().unwrap_or(""));
        let inside = path
            .strip_prefix(package_dir)
            .map(|p| p.trim_start_matches('/').to_owned())
            .filter(|_| !package_dir.is_empty())
            .unwrap_or_else(|| path.clone());
        let assertions = file["assertionResults"].as_array();
        if assertions.is_none_or(|a| a.is_empty()) {
            // The file itself failed (syntax error, import): one result for it.
            if file["status"] == "failed" {
                let (message, stack) = split_failure(file["message"].as_str().unwrap_or(""));
                results.push(TestResult {
                    id: format!("{path}::"),
                    name: inside.clone(),
                    suite: vec![inside.clone()],
                    file: Some(path.clone()),
                    line: None,
                    outcome: TestOutcome::Failed,
                    duration_ms: 0.0,
                    message,
                    stack,
                    output: None,
                });
            }
            continue;
        }
        for assertion in assertions.into_iter().flatten() {
            let ancestors: Vec<String> = assertion["ancestorTitles"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|t| t.as_str().map(str::to_owned))
                .collect();
            let title = assertion["title"].as_str().unwrap_or("").to_owned();
            let mut titles = ancestors.clone();
            titles.push(title.clone());
            let outcome = match assertion["status"].as_str().unwrap_or("") {
                "passed" => TestOutcome::Passed,
                "failed" => TestOutcome::Failed,
                _ => TestOutcome::Skipped,
            };
            let failures: Vec<&str> = assertion["failureMessages"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|m| m.as_str())
                .collect();
            let (message, stack) = split_failure(&failures.join("\n\n"));
            let mut suite = vec![inside.clone()];
            suite.extend(ancestors);
            results.push(TestResult {
                id: js_id(&path, &titles),
                name: title,
                suite,
                file: Some(path.clone()),
                line: assertion["location"]["line"].as_u64().map(|l| l as u32),
                outcome,
                duration_ms: assertion["duration"].as_f64().unwrap_or(0.0),
                message,
                stack,
                output: None,
            });
        }
    }
    results
}

/// Results of Playwright's `json` reporter: one result per test and Playwright project
/// (`[chromium]`, `[firefox]` cases when there are several).
pub fn parse_playwright_json(text: &str, root: &Path, package_dir: &str) -> Vec<TestResult> {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(text) else {
        return Vec::new();
    };
    let test_dir = json["config"]["rootDir"].as_str().unwrap_or("").to_owned();
    let mut results = Vec::new();
    fn walk(
        suite: &serde_json::Value,
        titles: &mut Vec<String>,
        top: bool,
        visit: &mut dyn FnMut(&serde_json::Value, &[String]),
    ) {
        // The top-level suites are the files: their title is not a group.
        if !top {
            titles.push(suite["title"].as_str().unwrap_or("").to_owned());
        }
        for spec in suite["specs"].as_array().into_iter().flatten() {
            visit(spec, titles);
        }
        for child in suite["suites"].as_array().into_iter().flatten() {
            walk(child, titles, false, visit);
        }
        if !top {
            titles.pop();
        }
    }
    let mut visit = |spec: &serde_json::Value, titles: &[String]| {
        let file = spec["file"].as_str().unwrap_or("");
        let absolute = if test_dir.is_empty() {
            file.to_owned()
        } else {
            format!("{}/{file}", test_dir.trim_end_matches(['/', '\\']))
        };
        let path = relative(root, &absolute);
        let inside = path
            .strip_prefix(package_dir)
            .map(|p| p.trim_start_matches('/').to_owned())
            .filter(|_| !package_dir.is_empty())
            .unwrap_or_else(|| path.clone());
        let title = spec["title"].as_str().unwrap_or("").to_owned();
        let mut all = titles.to_vec();
        all.push(title.clone());
        let tests = spec["tests"].as_array().cloned().unwrap_or_default();
        let several = tests.len() > 1;
        for test in &tests {
            let runs = test["results"].as_array().cloned().unwrap_or_default();
            let last = runs.last();
            let outcome = match test["status"].as_str().unwrap_or("") {
                "expected" | "flaky" if test["expectedStatus"] == "skipped" => TestOutcome::Skipped,
                "expected" | "flaky" => TestOutcome::Passed,
                "unexpected" => TestOutcome::Failed,
                _ => TestOutcome::Skipped,
            };
            let error = last.map(|r| &r["error"]).filter(|e| e.is_object());
            let message = error
                .and_then(|e| e["message"].as_str())
                .map(|m| clean(m.trim_start_matches("Error: ")));
            let stack = error.and_then(|e| e["stack"].as_str()).map(|s| {
                let (_, stack) = split_failure(s);
                stack.unwrap_or_default()
            });
            let output: String = last
                .and_then(|r| r["stdout"].as_array())
                .into_iter()
                .flatten()
                .filter_map(|o| o["text"].as_str())
                .collect();
            let project = test["projectName"].as_str().unwrap_or("");
            let mut suite = vec![inside.clone()];
            suite.extend(titles.iter().cloned());
            results.push(TestResult {
                id: js_id(&path, &all),
                name: if several && !project.is_empty() {
                    format!("{title} [{project}]")
                } else {
                    title.clone()
                },
                suite,
                file: Some(path.clone()),
                line: spec["line"].as_u64().map(|l| l as u32),
                outcome,
                duration_ms: runs.iter().filter_map(|r| r["duration"].as_f64()).sum(),
                message,
                stack: stack.filter(|s| !s.is_empty()),
                output: (!output.is_empty()).then(|| clean(&output)),
            });
        }
    };
    for suite in json["suites"].as_array().into_iter().flatten() {
        walk(suite, &mut Vec::new(), true, &mut visit);
    }
    results
}

/// Failures and counts of Karma's output (`… <full name> FAILED`, then the tab-indented
/// error; `Executed n of m (k FAILED) (skipped s)`).
pub fn parse_karma(output: &str) -> (Vec<TestResult>, Option<TestSummary>) {
    let text = clean(output);
    let lines: Vec<&str> = text
        .lines()
        // A progress reporter rewrites its line: the last segment counts.
        .map(|l| l.rsplit('\r').next().unwrap_or(l))
        .collect();
    let mut results: Vec<TestResult> = Vec::new();
    let mut summary = None;
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        if let Some(found) = executed(line) {
            summary = Some(found);
        } else if let Some(name) = line
            .strip_suffix(" FAILED")
            .and_then(|head| head.split_once(") ").map(|(_, n)| n.trim()))
        {
            let mut detail = Vec::new();
            while i + 1 < lines.len() && lines[i + 1].starts_with(['\t', ' ']) {
                i += 1;
                detail.push(lines[i].trim_start_matches('\t'));
            }
            let (message, stack) = split_failure(&detail.join("\n"));
            if !results.iter().any(|r| r.name == name) {
                results.push(TestResult {
                    id: String::new(),
                    name: name.to_owned(),
                    suite: Vec::new(),
                    file: None,
                    line: None,
                    outcome: TestOutcome::Failed,
                    duration_ms: 0.0,
                    message,
                    stack,
                    output: None,
                });
            }
        }
        i += 1;
    }
    (results, summary)
}

/// `…: Executed 5 of 6 (2 FAILED) (skipped 1) (0.123 secs / 0.1 secs)`.
fn executed(line: &str) -> Option<TestSummary> {
    let (_, rest) = line.split_once("Executed ")?;
    let (executed, rest) = rest.split_once(" of ")?;
    let total: String = rest.chars().take_while(char::is_ascii_digit).collect();
    let number_before = |marker: &str| -> u32 {
        rest.split_once(marker)
            .map(|(head, _)| {
                head.rsplit(|c: char| !c.is_ascii_digit())
                    .next()
                    .unwrap_or("")
                    .parse()
                    .unwrap_or(0)
            })
            .unwrap_or(0)
    };
    let skipped = rest
        .split_once("(skipped ")
        .and_then(|(_, s)| s.split(')').next()?.trim().parse().ok())
        .unwrap_or(0);
    Some(TestSummary {
        executed: executed.trim().parse().ok()?,
        total: total.parse().ok()?,
        failed: number_before(" FAILED)"),
        skipped,
    })
}

/// Reads the report of a run of `project` in `results_dir` (and, for Karma, its output).
pub fn read(
    root: &Path,
    project: &TestProject,
    results_dir: &Path,
    output: Option<&str>,
) -> TestRunReport {
    let mut report = TestRunReport::default();
    if project.framework == TestFramework::Karma {
        let (results, summary) = parse_karma(output.unwrap_or(""));
        report.found = summary.is_some();
        report.others_passed = summary.is_some();
        report.results = results;
        report.summary = summary;
        return report;
    }
    let mut files = Vec::new();
    collect_files(results_dir, &mut files, 0);
    files.sort();
    for file in files {
        let Ok(text) = std::fs::read_to_string(&file) else {
            continue;
        };
        let name = file.to_string_lossy().to_ascii_lowercase();
        let results = match project.framework {
            _ if name.ends_with(".trx") => parse_trx(&text),
            TestFramework::Vitest | TestFramework::Jest if name.ends_with(".json") => {
                parse_jest_json(&text, root, &project.dir)
            }
            TestFramework::Playwright if name.ends_with(".json") => {
                parse_playwright_json(&text, root, &project.dir)
            }
            _ => continue,
        };
        report.found = true;
        report.results.extend(results);
    }
    report
}

/// Files of a report folder, coverage reports left out (`coverage-final.json` is no Jest
/// report; they are read by [`super::coverage::read`]).
fn collect_files(dir: &Path, out: &mut Vec<std::path::PathBuf>, depth: usize) {
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.is_dir() && depth < 4 {
            collect_files(&path, out, depth + 1);
        } else if path.is_file()
            && !bestiaire_coverage::is_report_name(&entry.file_name().to_string_lossy())
        {
            out.push(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn outcomes(results: &[TestResult]) -> Vec<(&str, &str, TestOutcome)> {
        let mut out: Vec<_> = results
            .iter()
            .map(|r| (r.id.as_str(), r.name.as_str(), r.outcome))
            .collect();
        out.sort_by(|a, b| (a.0, a.1).cmp(&(b.0, b.1)));
        out
    }

    use TestOutcome::{Failed, Passed, Skipped};

    #[test]
    fn trx_of_xunit_with_theories_and_nested_classes() {
        let results = parse_trx(&format!("\u{feff}{}", include_str!("fixtures/xunit.trx")));
        assert_eq!(
            outcomes(&results),
            [
                ("XTests.UnitTest1+Nested.Inner", "Inner", Passed),
                ("XTests.UnitTest1.Even", "Even(x: 1)", Failed),
                ("XTests.UnitTest1.Even", "Even(x: 2)", Passed),
                ("XTests.UnitTest1.Fails", "Fails", Failed),
                ("XTests.UnitTest1.Passes", "Passes", Passed),
                ("XTests.UnitTest1.Skipped", "Skipped", Skipped),
            ]
        );
        let fails = results.iter().find(|r| r.name == "Fails").unwrap();
        assert_eq!(
            fails.message.as_deref(),
            Some("Assert.Equal() Failure\nExpected: 2\nActual:   3")
        );
        assert!(fails
            .stack
            .as_deref()
            .unwrap()
            .starts_with("   at XTests.UnitTest1.Fails() in /work/XTests/UnitTest1.cs:line 11"));
        assert_eq!(fails.file.as_deref(), Some("/work/XTests/UnitTest1.cs"));
        assert_eq!(fails.line, Some(11));
        assert_eq!(fails.suite, ["XTests", "UnitTest1"]);
        assert!(fails.duration_ms > 2.0 && fails.duration_ms < 4.0);
        let skipped = results.iter().find(|r| r.name == "Skipped").unwrap();
        assert_eq!(skipped.message.as_deref(), Some("not now"));
        assert_eq!(skipped.output, None);
    }

    #[test]
    fn trx_of_nunit_and_mstest() {
        let nunit = parse_trx(include_str!("fixtures/nunit.trx"));
        assert_eq!(
            outcomes(&nunit),
            [
                ("NTests.Tests.Even", "Even(1)", Failed),
                ("NTests.Tests.Even", "Even(2)", Passed),
                ("NTests.Tests.Fails", "Fails", Failed),
                ("NTests.Tests.Ignored", "Ignored", Skipped),
                ("NTests.Tests.Passes", "Passes", Passed),
            ]
        );
        let mstest = parse_trx(include_str!("fixtures/mstest.trx"));
        assert_eq!(
            outcomes(&mstest),
            [
                ("MTests.UnitTest1.Even", "Even (1)", Failed),
                ("MTests.UnitTest1.Even", "Even (2)", Passed),
                ("MTests.UnitTest1.Fails", "Fails", Failed),
                ("MTests.UnitTest1.Passes", "Passes", Passed),
            ]
        );
        let fails = mstest.iter().find(|r| r.name == "Fails").unwrap();
        assert_eq!(
            fails.message.as_deref(),
            Some("Assert.AreEqual failed. Expected:<2>. Actual:<3>.")
        );
    }

    #[test]
    fn trx_of_the_testing_platform() {
        let results = parse_trx(include_str!("fixtures/xunit-v3-mtp.trx"));
        assert_eq!(results.len(), 6);
        assert_eq!(
            outcomes(&results)
                .into_iter()
                .filter(|r| r.2 == Failed)
                .collect::<Vec<_>>(),
            [
                ("X3Tests.UnitTest1.Even", "Even(x: 1)", Failed),
                ("X3Tests.UnitTest1.Fails", "Fails", Failed),
            ]
        );
    }

    #[test]
    fn vitest_json() {
        let results = parse_jest_json(
            include_str!("fixtures/vitest.json"),
            Path::new("/work"),
            "web",
        );
        assert_eq!(
            outcomes(&results),
            [
                ("web/src/math.test.ts::math > adds", "adds", Passed),
                (
                    "web/src/math.test.ts::math > nested > fails",
                    "fails",
                    Failed
                ),
                (
                    "web/src/math.test.ts::math > nested > skipped",
                    "skipped",
                    Skipped
                ),
                ("web/src/math.test.ts::top level", "top level", Passed),
            ]
        );
        let fails = results.iter().find(|r| r.name == "fails").unwrap();
        assert_eq!(
            fails.message.as_deref(),
            Some("AssertionError: expected 3 to be 2 // Object.is equality")
        );
        assert!(fails
            .stack
            .as_deref()
            .unwrap()
            .starts_with("    at /work/web/src/math.test.ts:10:21"));
        assert_eq!(fails.suite, ["src/math.test.ts", "math", "nested"]);
        assert_eq!(fails.line, Some(9));
    }

    #[test]
    fn jest_json() {
        let results = parse_jest_json(
            include_str!("fixtures/jest.json"),
            Path::new("/work/web"),
            "",
        );
        assert_eq!(
            outcomes(&results),
            [
                ("src/math.spec.js::jest math > adds", "adds", Passed),
                ("src/math.spec.js::jest math > fails", "fails", Failed),
                ("src/math.spec.js::jest math > skipped", "skipped", Skipped),
            ]
        );
        let fails = results.iter().find(|r| r.name == "fails").unwrap();
        assert!(fails
            .message
            .as_deref()
            .unwrap()
            .contains("Expected: 2\nReceived: 3"));
    }

    #[test]
    fn a_file_that_fails_to_load() {
        let text = r#"{ "testResults": [ { "name": "/work/src/broken.test.ts", "status": "failed",
            "message": "SyntaxError: Unexpected token\n    at /work/src/broken.test.ts:3:1",
            "assertionResults": [] } ] }"#;
        let results = parse_jest_json(text, Path::new("/work"), "");
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].id, "src/broken.test.ts::");
        assert_eq!(
            results[0].message.as_deref(),
            Some("SyntaxError: Unexpected token")
        );
    }

    #[test]
    fn playwright_json() {
        let results = parse_playwright_json(
            include_str!("fixtures/playwright.json"),
            Path::new("/work/web"),
            "",
        );
        assert_eq!(
            outcomes(&results),
            [
                ("e2e/smoke.spec.ts::smoke > fails", "fails", Failed),
                ("e2e/smoke.spec.ts::smoke > passes", "passes", Passed),
            ]
        );
        let fails = results.iter().find(|r| r.name == "fails").unwrap();
        // ANSI colours removed.
        assert_eq!(
            fails.message.as_deref(),
            Some(
                "expect(received).toBe(expected) // Object.is equality\n\nExpected: 2\nReceived: 1"
            )
        );
        assert_eq!(fails.line, Some(7));
        assert_eq!(fails.suite, ["e2e/smoke.spec.ts", "smoke"]);
    }

    #[test]
    fn karma_failures_and_counts() {
        let (results, summary) = parse_karma(include_str!("fixtures/karma.txt"));
        assert_eq!(
            outcomes(&results),
            [
                ("", "AppComponent should render the title", Failed),
                ("", "OrdersService computes the total", Failed),
            ]
        );
        assert_eq!(
            results[0].message.as_deref(),
            Some("Error: Expected 21.8 to be 22.")
        );
        assert!(results[0]
            .stack
            .as_deref()
            .unwrap()
            .contains("src/app/orders/orders.service.spec.ts:24:31"));
        assert_eq!(
            summary,
            Some(TestSummary {
                total: 6,
                executed: 5,
                failed: 2,
                skipped: 1
            })
        );
    }

    #[test]
    fn reports_are_read_from_the_results_folder() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("net8.0")).unwrap();
        std::fs::write(
            dir.path().join("net8.0/a.trx"),
            include_str!("fixtures/nunit.trx"),
        )
        .unwrap();
        let project = TestProject {
            id: "dotnet:N.csproj".into(),
            name: "N".into(),
            framework: TestFramework::Nunit,
            platform: super::super::TestPlatform::Vstest,
            path: "N.csproj".into(),
            dir: String::new(),
            manager: None,
            angular: None,
            coverage: None,
            legacy: false,
            tests: Vec::new(),
        };
        let report = read(Path::new("/work"), &project, dir.path(), None);
        assert!(report.found);
        assert_eq!(report.results.len(), 5);
        let empty = tempfile::tempdir().unwrap();
        assert!(!read(Path::new("/work"), &project, empty.path(), None).found);
    }
}
