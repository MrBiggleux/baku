//! Light scan of the sources for tests: no compiler, no language server, so that the Tests
//! panel fills in at once (and the editor's "Run | Debug" lenses can be placed). C#: test
//! attributes (`[Fact]`, `[Theory]`, `[Test]`, `[TestCase]`, `[TestMethod]`…) on methods,
//! with their namespace and (nested) classes; F#: the same attributes on `let` and `member`
//! functions; JavaScript / TypeScript: `describe` / `it` / `test` calls with a literal title.
//! What the scan misses (inherited tests, generated ones, `it.each`) comes back from
//! `--list-tests` and from the run reports.

use std::path::Path;

use ignore::WalkBuilder;

use super::{relative_to, DiscoveryCache, Scanned, TestCase, TestFramework, TestProject};
use crate::files::DEFAULT_EXCLUSIONS;

/// Folders never scanned for tests.
const SKIPPED: &[&str] = &[
    "node_modules",
    "bin",
    "obj",
    "dist",
    "target",
    "coverage",
    ".angular",
    "playwright-report",
    "test-results",
    "TestResults",
];

/// Files of `dir` (absolute) accepted by `keep`, `.gitignore` honoured, at most `max`.
fn files_in(dir: &Path, keep: impl Fn(&Path) -> bool, max: usize) -> Vec<std::path::PathBuf> {
    let walker = WalkBuilder::new(dir)
        .hidden(false)
        .require_git(false)
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            let is_dir = entry.file_type().is_some_and(|t| t.is_dir());
            !(is_dir
                && (DEFAULT_EXCLUSIONS.contains(&name.as_ref())
                    || SKIPPED.contains(&name.as_ref())))
        })
        .build();
    let mut found: Vec<_> = walker
        .flatten()
        .filter(|e| e.file_type().is_some_and(|t| t.is_file()))
        .filter(|e| keep(e.path()))
        .map(|e| e.into_path())
        .take(max)
        .collect();
    found.sort();
    found
}

/// Tests of a .NET project, from its `.cs` (or `.fs`) files.
pub fn dotnet_project_tests(
    root: &Path,
    project: &TestProject,
    cache: &DiscoveryCache,
    max: usize,
) -> Vec<TestCase> {
    let fsharp = project.path.ends_with(".fsproj");
    let extension = if fsharp { ".fs" } else { ".cs" };
    let scan: fn(&str, &str) -> Scanned = if fsharp {
        |text, relative| Scanned::tests(scan_fsharp(text, relative))
    } else {
        |text, relative| Scanned::tests(scan_csharp(text, relative))
    };
    let dir = root.join(&project.dir);
    let mut tests = Vec::new();
    let keep = |path: &Path| path.to_string_lossy().ends_with(extension);
    for file in files_in(&dir, keep, max) {
        let Some(relative) = relative_to(root, &file) else {
            continue;
        };
        tests.extend(
            cache
                .scan_file(&file, &relative, scan)
                .tests
                .iter()
                .cloned(),
        );
    }
    tests
}

/// A JavaScript / TypeScript test file: `*.test.*`, `*.spec.*`, or under `__tests__`.
pub fn is_js_test_file(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    let Some((stem, extension)) = name.rsplit_once('.') else {
        return false;
    };
    if !matches!(
        extension,
        "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "mts" | "cts"
    ) || stem.ends_with(".d")
    {
        return false;
    }
    stem.ends_with(".test")
        || stem.ends_with(".spec")
        || stem.ends_with(".e2e-spec")
        || path.contains("__tests__/")
}

/// Tests of a JavaScript package for one runner. When the package also has Playwright Test,
/// the files importing `@playwright/test` are Playwright's, the others the unit runner's.
pub fn js_project_tests(
    root: &Path,
    project: &TestProject,
    playwright_too: bool,
    cache: &DiscoveryCache,
    max: usize,
) -> Vec<TestCase> {
    let dir = crate::tasks::task_dir(root, &project.dir);
    // An Angular project's builder only looks under its source root (several projects share
    // the workspace folder).
    let scanned_dir = match &project.angular {
        Some(target) if !target.source_root.is_empty() => dir.join(&target.source_root),
        _ => dir.clone(),
    };
    let mut tests = Vec::new();
    let keep = |path: &Path| is_js_test_file(&path.to_string_lossy().replace('\\', "/"));
    for file in files_in(&scanned_dir, keep, max) {
        let (Some(relative), Some(inside)) = (relative_to(root, &file), relative_to(&dir, &file))
        else {
            continue;
        };
        let scanned = cache.scan_file(&file, &relative, scan_js_file);
        let wanted = match project.framework {
            TestFramework::Playwright => scanned.playwright || !playwright_too,
            _ => !(playwright_too && scanned.playwright),
        };
        if wanted {
            // The first group is the file relative to the package (shorter in the tree).
            tests.extend(scanned.tests.iter().map(|test| {
                let mut test = test.clone();
                if let Some(first) = test.suite.first_mut() {
                    first.clone_from(&inside);
                }
                test
            }));
        }
    }
    tests
}

/// A JavaScript file: its tests, and whether it is a Playwright Test file.
fn scan_js_file(text: &str, relative: &str) -> Scanned {
    Scanned {
        tests: scan_js(text, relative),
        playwright: text.contains("@playwright/test"),
    }
}

/* ── C# ───────────────────────────────────────────────────────────────────── */

/// Attributes that make a method a test (without `Attribute`, without namespace).
fn is_test_attribute(name: &str) -> bool {
    matches!(
        name,
        "Fact"
            | "Theory"
            | "Test"
            | "TestCase"
            | "TestCaseSource"
            | "TestMethod"
            | "DataTestMethod"
            | "Property"
    ) || name.ends_with("Fact")
        || name.ends_with("Theory")
}

/// Text with comments, strings and characters blanked (newlines kept, so lines still count).
fn blank_csharp(text: &str) -> Vec<u8> {
    let bytes = text.as_bytes();
    let mut out = bytes.to_vec();
    let mut i = 0;
    let blank = |out: &mut Vec<u8>, from: usize, to: usize| {
        for byte in &mut out[from..to.min(bytes.len())] {
            if *byte != b'\n' {
                *byte = b' ';
            }
        }
    };
    while i < bytes.len() {
        match bytes[i] {
            b'/' if bytes.get(i + 1) == Some(&b'/') => {
                let end = bytes[i..]
                    .iter()
                    .position(|&b| b == b'\n')
                    .map_or(bytes.len(), |p| i + p);
                blank(&mut out, i, end);
                i = end;
            }
            b'/' if bytes.get(i + 1) == Some(&b'*') => {
                let end = text[i + 2..]
                    .find("*/")
                    .map_or(bytes.len(), |p| i + 2 + p + 2);
                blank(&mut out, i, end);
                i = end;
            }
            b'"' | b'\'' => {
                let quote = bytes[i];
                // Verbatim (`@"…"`, `$@"…"`: quotes doubled, newlines allowed) or raw string.
                let verbatim = quote == b'"' && bytes[i.saturating_sub(2)..i].contains(&b'@');
                if quote == b'"' && text[i..].starts_with("\"\"\"") {
                    let end = text[i + 3..]
                        .find("\"\"\"")
                        .map_or(bytes.len(), |p| i + 3 + p + 3);
                    blank(&mut out, i + 1, end.saturating_sub(1));
                    i = end;
                    continue;
                }
                let mut j = i + 1;
                while j < bytes.len() {
                    if bytes[j] == quote {
                        if verbatim && bytes.get(j + 1) == Some(&quote) {
                            j += 2;
                            continue;
                        }
                        break;
                    }
                    if bytes[j] == b'\\' && !verbatim {
                        j += 1;
                    } else if bytes[j] == b'\n' && !verbatim {
                        break;
                    }
                    j += 1;
                }
                blank(&mut out, i + 1, j);
                i = j + 1;
            }
            _ => i += 1,
        }
    }
    out
}

#[derive(Debug, Clone, PartialEq)]
enum Token<'a> {
    Ident(&'a str),
    Punct(u8),
}

/// Identifiers (dotted) and punctuation of blanked C# text, with their line.
fn tokens(clean: &[u8]) -> Vec<(Token<'_>, u32)> {
    let mut out = Vec::new();
    let mut line = 1;
    let mut i = 0;
    while i < clean.len() {
        let byte = clean[i];
        if byte == b'\n' {
            line += 1;
            i += 1;
        } else if byte.is_ascii_whitespace() {
            i += 1;
        } else if byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'@' || byte >= 0x80 {
            let start = i;
            while i < clean.len()
                && (clean[i].is_ascii_alphanumeric()
                    || matches!(clean[i], b'_' | b'@' | b'.')
                    || clean[i] >= 0x80)
            {
                i += 1;
            }
            let word = std::str::from_utf8(&clean[start..i]).unwrap_or("");
            out.push((Token::Ident(word.trim_end_matches('.')), line));
        } else {
            out.push((Token::Punct(byte), line));
            i += 1;
        }
    }
    out
}

enum Scope {
    Namespace(String),
    Class(String),
    Other,
}

/// Tests of a C# file (`relative`: its path from the root, for `file`).
pub fn scan_csharp(text: &str, relative: &str) -> Vec<TestCase> {
    let clean = blank_csharp(text);
    let tokens = tokens(&clean);
    let mut found = Vec::new();
    // Open scopes, with the brace depth of their body.
    let mut scopes: Vec<(Scope, usize)> = Vec::new();
    let mut file_namespace = String::new();
    let mut depth = 0usize;
    let mut pending: Option<Scope> = None;
    // Attributes of the next member: a test one, a skip (`[Ignore]`, `Skip =`).
    let mut test_attribute = false;
    let mut skip_attribute = false;
    // Last punctuation (`None` after an identifier, or at the start: `Some(b'{')`).
    let mut previous: Option<u8> = Some(b'{');
    let mut i = 0;
    while i < tokens.len() {
        let (token, _) = &tokens[i];
        match token {
            Token::Punct(b'[') if matches!(previous, Some(b'{' | b'}' | b';' | b']')) => {
                // An attribute list: names at the start of each item, `Skip =` inside.
                let mut level = 0usize;
                let mut item_start = true;
                let mut j = i + 1;
                while j < tokens.len() {
                    match &tokens[j].0 {
                        Token::Punct(b'[' | b'(') => level += 1,
                        Token::Punct(b']') if level == 0 => break,
                        Token::Punct(b']' | b')') => level = level.saturating_sub(1),
                        Token::Punct(b',') if level == 0 => item_start = true,
                        Token::Ident(word) => {
                            if item_start && level == 0 {
                                let name = word.rsplit('.').next().unwrap_or(word);
                                let name = name.strip_suffix("Attribute").unwrap_or(name);
                                test_attribute |= is_test_attribute(name);
                                skip_attribute |= name == "Ignore";
                            } else if level > 0 && *word == "Skip" {
                                skip_attribute = true;
                            }
                            item_start = false;
                        }
                        Token::Punct(_) => item_start = false,
                    }
                    j += 1;
                }
                previous = Some(b']');
                i = j + 1;
                continue;
            }
            Token::Ident("namespace") => {
                if let Some((Token::Ident(name), _)) = tokens.get(i + 1) {
                    pending = Some(Scope::Namespace((*name).to_owned()));
                    i += 1;
                }
            }
            Token::Ident(kind @ ("class" | "struct" | "record" | "interface" | "enum")) => {
                let mut next = i + 1;
                // `record class X`, `record struct X`.
                if *kind == "record" {
                    if let Some((Token::Ident("class" | "struct"), _)) = tokens.get(next) {
                        next += 1;
                    }
                }
                match tokens.get(next) {
                    Some((Token::Ident(name), _)) if *name != "new" => {
                        pending = Some(if matches!(*kind, "class" | "struct" | "record") {
                            Scope::Class((*name).to_owned())
                        } else {
                            Scope::Other
                        });
                        (test_attribute, skip_attribute) = (false, false);
                        i = next;
                    }
                    _ => {}
                }
            }
            Token::Punct(b'(') => {
                if std::mem::take(&mut test_attribute) {
                    let skip = std::mem::take(&mut skip_attribute);
                    // The method name: the last identifier before `(`, generics skipped.
                    let in_class =
                        matches!(scopes.last(), Some((Scope::Class(_), d)) if *d == depth);
                    let mut k = i;
                    let mut angle = 0i32;
                    let mut name = None;
                    while k > 0 {
                        k -= 1;
                        match &tokens[k].0 {
                            Token::Punct(b'>') => angle += 1,
                            Token::Punct(b'<') => angle -= 1,
                            Token::Ident(word) if angle == 0 => {
                                name = Some((*word, tokens[k].1));
                                break;
                            }
                            Token::Punct(b']' | b';' | b'{' | b'}') if angle == 0 => break,
                            _ => {}
                        }
                    }
                    if let (true, Some((method, method_line))) = (in_class, name) {
                        let mut namespace: Vec<&str> = Vec::new();
                        if !file_namespace.is_empty() {
                            namespace.push(&file_namespace);
                        }
                        let mut classes: Vec<&str> = Vec::new();
                        for (scope, _) in &scopes {
                            match scope {
                                Scope::Namespace(n) => namespace.push(n),
                                Scope::Class(c) => classes.push(c),
                                Scope::Other => {}
                            }
                        }
                        let namespace = namespace.join(".");
                        let class = classes.join("+");
                        let method = method.rsplit('.').next().unwrap_or(method);
                        let id = if namespace.is_empty() {
                            format!("{class}.{method}")
                        } else {
                            format!("{namespace}.{class}.{method}")
                        };
                        if !found.iter().any(|t: &TestCase| t.id == id) {
                            found.push(TestCase {
                                id,
                                name: method.to_owned(),
                                suite: vec![namespace, class],
                                file: relative.to_owned(),
                                line: method_line,
                                skip,
                            });
                        }
                    }
                }
            }
            Token::Punct(b'{') => {
                depth += 1;
                match pending.take() {
                    Some(scope) => scopes.push((scope, depth)),
                    None => {
                        (test_attribute, skip_attribute) = (false, false);
                        scopes.push((Scope::Other, depth));
                    }
                }
            }
            Token::Punct(b'}') => {
                if scopes.last().is_some_and(|(_, d)| *d == depth) {
                    scopes.pop();
                }
                depth = depth.saturating_sub(1);
                (test_attribute, skip_attribute) = (false, false);
            }
            Token::Punct(b';') => {
                if let Some(Scope::Namespace(name)) = pending.take() {
                    // File-scoped namespace.
                    file_namespace = name;
                }
                (test_attribute, skip_attribute) = (false, false);
            }
            _ => {}
        }
        previous = match token {
            Token::Punct(byte) => Some(*byte),
            Token::Ident(_) => None,
        };
        i += 1;
    }
    found
}

/* ── F# ───────────────────────────────────────────────────────────────────── */

/// Tests of an F# file: `[<Fact>]`-style attributes on `let` functions of modules and
/// `member` methods of types (indentation gives the nesting).
pub fn scan_fsharp(text: &str, relative: &str) -> Vec<TestCase> {
    let mut found = Vec::new();
    let mut namespace = String::new();
    // Top-level `module A.B` (its members are not indented), then the nested modules and
    // types with their indentation.
    let mut top: Option<String> = None;
    let mut containers: Vec<(usize, String)> = Vec::new();
    let mut pending: Option<bool> = None;
    for (index, raw) in text.lines().enumerate() {
        let line = raw.trim_end();
        let content = line.trim_start();
        if content.is_empty() || content.starts_with("//") {
            continue;
        }
        let indent = line.len() - content.len();
        if let Some(rest) = content.strip_prefix("namespace ") {
            namespace = rest.trim().trim_start_matches("rec ").to_owned();
            top = None;
            containers.clear();
            continue;
        }
        if content.starts_with("[<") {
            let names: Vec<&str> = content
                .trim_start_matches("[<")
                .split(">]")
                .next()
                .unwrap_or("")
                .split(';')
                .map(|a| a.trim().split(['(', ' ']).next().unwrap_or(""))
                .collect();
            let is_test = names.iter().any(|n| is_test_attribute(n));
            let skip = content.contains("Skip") || names.contains(&"Ignore");
            if is_test || pending.is_some() {
                pending = Some(skip || pending.unwrap_or(false));
            }
            continue;
        }
        while containers.last().is_some_and(|(i, _)| *i >= indent) {
            containers.pop();
        }
        let word = |prefix: &str| content.strip_prefix(prefix).map(str::trim_start);
        if let Some(rest) = word("module ") {
            let name = rest
                .trim_start_matches("rec ")
                .split([' ', '='])
                .next()
                .unwrap_or("")
                .to_owned();
            if rest.contains('=') {
                containers.push((indent, name));
            } else {
                // Top-level `module A.B`: its namespace and module.
                containers.clear();
                top = Some(match name.rsplit_once('.') {
                    Some((ns, module)) => {
                        namespace = ns.to_owned();
                        module.to_owned()
                    }
                    None => name,
                });
            }
            pending = None;
            continue;
        }
        if let Some(rest) = word("type ") {
            let name = rest
                .split(|c: char| !(c.is_alphanumeric() || c == '_'))
                .next()
                .unwrap_or("")
                .to_owned();
            containers.push((indent, name));
            pending = None;
            continue;
        }
        let Some(skip) = pending.take() else {
            continue;
        };
        let declaration = word("let ")
            .or_else(|| word("member "))
            .or_else(|| word("static member "));
        let Some(declaration) = declaration else {
            continue;
        };
        let declaration = declaration.trim_start_matches("rec ");
        // `_.Name`, `this.Name`, ``` ``name with spaces`` ```.
        let declaration = match declaration.split_once('.') {
            Some((receiver, rest)) if !declaration.starts_with("``") && !receiver.contains(' ') => {
                rest
            }
            _ => declaration,
        };
        let name = if let Some(quoted) = declaration.strip_prefix("``") {
            quoted.split("``").next().unwrap_or("").to_owned()
        } else {
            declaration
                .split(|c: char| !(c.is_alphanumeric() || c == '_' || c == '\''))
                .next()
                .unwrap_or("")
                .to_owned()
        };
        if name.is_empty() {
            continue;
        }
        let class = top
            .iter()
            .map(String::as_str)
            .chain(containers.iter().map(|(_, n)| n.as_str()))
            .collect::<Vec<_>>()
            .join("+");
        let id = [namespace.as_str(), class.as_str(), name.as_str()]
            .iter()
            .filter(|p| !p.is_empty())
            .copied()
            .collect::<Vec<_>>()
            .join(".");
        found.push(TestCase {
            id,
            name,
            suite: vec![namespace.clone(), class],
            file: relative.to_owned(),
            line: index as u32 + 1,
            skip,
        });
    }
    found
}

/* ── JavaScript / TypeScript ──────────────────────────────────────────────── */

const TEST_NAMES: &[&str] = &["it", "test", "fit", "xit", "specify"];
const SUITE_NAMES: &[&str] = &["describe", "fdescribe", "xdescribe", "context", "suite"];
const MODIFIERS: &[&str] = &[
    "only",
    "skip",
    "todo",
    "fixme",
    "concurrent",
    "sequential",
    "serial",
    "parallel",
    "fails",
    "failing",
    "describe",
];

/// What a call like `test.describe.skip(` is: (suite, skipped), or `None` when it is not one.
fn call_kind(name: &str) -> Option<(bool, bool)> {
    let mut parts = name.split('.');
    let first = parts.next()?;
    let rest: Vec<&str> = parts.collect();
    if !(TEST_NAMES.contains(&first) || SUITE_NAMES.contains(&first))
        || !rest.iter().all(|p| MODIFIERS.contains(p))
    {
        return None;
    }
    let suite = SUITE_NAMES.contains(&first) || rest.contains(&"describe");
    let skip =
        first.starts_with('x') || rest.iter().any(|p| matches!(*p, "skip" | "todo" | "fixme"));
    Some((suite, skip))
}

/// Reads a string literal at `i` (`'`, `"` or a backtick without `${}`); its text and end.
fn string_at(bytes: &[u8], i: usize) -> Option<(String, usize)> {
    let quote = *bytes.get(i)?;
    if !matches!(quote, b'\'' | b'"' | b'`') {
        return None;
    }
    let mut out = Vec::new();
    let mut j = i + 1;
    while j < bytes.len() {
        match bytes[j] {
            b'\\' if j + 1 < bytes.len() => {
                out.push(match bytes[j + 1] {
                    b'n' => b'\n',
                    b't' => b'\t',
                    other => other,
                });
                j += 2;
                continue;
            }
            b'$' if quote == b'`' && bytes.get(j + 1) == Some(&b'{') => return None,
            b'\n' if quote != b'`' => return None,
            byte if byte == quote => {
                return Some((String::from_utf8_lossy(&out).into_owned(), j + 1));
            }
            byte => out.push(byte),
        }
        j += 1;
    }
    None
}

/// End of a string, template or regular expression literal starting at `i`.
fn skip_literal(bytes: &[u8], i: usize) -> usize {
    let quote = bytes[i];
    let mut j = i + 1;
    let mut braces = 0usize;
    let mut class = false;
    while j < bytes.len() {
        let byte = bytes[j];
        if byte == b'\\' {
            j += 2;
            continue;
        }
        match quote {
            b'`' => {
                if byte == b'$' && bytes.get(j + 1) == Some(&b'{') {
                    braces += 1;
                    j += 2;
                    continue;
                }
                if braces > 0 && byte == b'}' {
                    braces -= 1;
                } else if braces == 0 && byte == b'`' {
                    return j + 1;
                }
            }
            b'/' => {
                if byte == b'[' {
                    class = true;
                } else if byte == b']' {
                    class = false;
                } else if byte == b'/' && !class {
                    return j + 1;
                } else if byte == b'\n' {
                    return j;
                }
            }
            _ => {
                if byte == quote || byte == b'\n' {
                    return j + 1;
                }
            }
        }
        j += 1;
    }
    bytes.len()
}

/// Tests of a JavaScript / TypeScript file: `suite` starts with the file, then the titles of
/// the enclosing `describe` blocks.
pub fn scan_js(text: &str, relative: &str) -> Vec<TestCase> {
    let bytes = text.as_bytes();
    let mut found = Vec::new();
    // Open `describe` blocks: title, brace depth of the call, whether its body opened.
    let mut suites: Vec<(String, usize, bool)> = Vec::new();
    let mut depth = 0usize;
    let mut line = 1u32;
    let mut i = 0;
    // Last significant byte, to tell a regular expression from a division.
    let mut last = b'{';
    while i < bytes.len() {
        let byte = bytes[i];
        match byte {
            b'\n' => {
                line += 1;
                i += 1;
                continue;
            }
            b' ' | b'\t' | b'\r' => {
                i += 1;
                continue;
            }
            b'/' if bytes.get(i + 1) == Some(&b'/') => {
                i = bytes[i..]
                    .iter()
                    .position(|&b| b == b'\n')
                    .map_or(bytes.len(), |p| i + p);
                continue;
            }
            b'/' if bytes.get(i + 1) == Some(&b'*') => {
                let end = text[i + 2..]
                    .find("*/")
                    .map_or(bytes.len(), |p| i + 2 + p + 2);
                line += bytes[i..end].iter().filter(|&&b| b == b'\n').count() as u32;
                i = end;
                continue;
            }
            b'\'' | b'"' | b'`' => {
                let end = skip_literal(bytes, i);
                line += bytes[i..end].iter().filter(|&&b| b == b'\n').count() as u32;
                i = end;
                last = b'a';
                continue;
            }
            b'/' if b"(,=:[!&|?{};+-*%<>~^".contains(&last) => {
                i = skip_literal(bytes, i);
                last = b'a';
                continue;
            }
            b'{' => depth += 1,
            b'}' => {
                depth = depth.saturating_sub(1);
                while suites
                    .last()
                    .is_some_and(|(_, d, opened)| *opened && depth <= *d)
                {
                    suites.pop();
                }
            }
            _ if byte.is_ascii_alphabetic() || byte == b'_' || byte == b'$' => {
                let start = i;
                while i < bytes.len()
                    && (bytes[i].is_ascii_alphanumeric() || matches!(bytes[i], b'_' | b'$' | b'.'))
                {
                    i += 1;
                }
                let word = &text[start..i];
                let after_dot = start > 0 && bytes[start - 1] == b'.';
                last = b'a';
                if after_dot {
                    continue;
                }
                let Some((is_suite, skip)) = call_kind(word) else {
                    continue;
                };
                let mut j = i;
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if bytes.get(j) != Some(&b'(') {
                    continue;
                }
                j += 1;
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                let Some((title, _)) = string_at(bytes, j) else {
                    continue;
                };
                let skipped = skip || suites.iter().any(|(t, _, _)| t.starts_with('\u{0}'));
                let mut path: Vec<String> = suites
                    .iter()
                    .map(|(t, _, _)| t.trim_start_matches('\u{0}').to_owned())
                    .collect();
                if is_suite {
                    // A skipped suite skips its tests: marked by a leading NUL in the stack.
                    let marked = if skipped {
                        format!("\u{0}{title}")
                    } else {
                        title
                    };
                    suites.push((marked, depth, false));
                    continue;
                }
                let id = {
                    path.push(title.clone());
                    let id = format!("{relative}::{}", path.join(" > "));
                    path.pop();
                    id
                };
                if !found.iter().any(|t: &TestCase| t.id == id) {
                    let mut suite = vec![relative.to_owned()];
                    suite.extend(path);
                    found.push(TestCase {
                        id,
                        name: title,
                        suite,
                        file: relative.to_owned(),
                        line,
                        skip: skipped,
                    });
                }
                continue;
            }
            _ => {}
        }
        if byte == b'{' {
            if let Some(top) = suites.last_mut() {
                if depth > top.1 {
                    top.2 = true;
                }
            }
        }
        last = byte;
        i += 1;
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(tests: &[TestCase]) -> Vec<(String, u32, bool)> {
        tests
            .iter()
            .map(|t| (t.id.clone(), t.line, t.skip))
            .collect()
    }

    #[test]
    fn csharp_xunit_with_nested_classes_and_file_namespace() {
        let text = r#"using Xunit;

namespace Contoso.Shop.Tests;

/// <summary>Tests of [Order] { not code }.</summary>
public class OrderTests
{
    private readonly int[] values = [1, 2];

    [Fact]
    public void Total_sums_the_lines()
    {
        var s = "[Fact] public void Fake() { }";
        Assert.Equal(values[0], 1);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-3)]
    public void AddLine_refuses(int quantity) => Assert.True(quantity < 1);

    [Fact(Skip = "later")]
    public async Task Skipped() { await Task.Yield(); }

    public void Helper() { }

    public class Nested
    {
        [Xunit.FactAttribute]
        public void Inner<T>() where T : class { }
    }
}
"#;
        let tests = scan_csharp(text, "tests/OrderTests.cs");
        assert_eq!(
            names(&tests),
            [
                (
                    "Contoso.Shop.Tests.OrderTests.Total_sums_the_lines".into(),
                    11,
                    false
                ),
                (
                    "Contoso.Shop.Tests.OrderTests.AddLine_refuses".into(),
                    20,
                    false
                ),
                ("Contoso.Shop.Tests.OrderTests.Skipped".into(), 23, true),
                (
                    "Contoso.Shop.Tests.OrderTests+Nested.Inner".into(),
                    30,
                    false
                ),
            ]
        );
        assert_eq!(tests[3].suite, ["Contoso.Shop.Tests", "OrderTests+Nested"]);
        assert_eq!(tests[0].file, "tests/OrderTests.cs");
    }

    #[test]
    fn csharp_nunit_and_mstest_with_block_namespaces() {
        let text = r#"
namespace Company.Product
{
    namespace Tests
    {
        [TestFixture]
        public class Calculator
        {
            [SetUp] public void Init() { }

            [Test, Ignore("later")]
            public void Ignored() { }

            [TestCase(1, 2)]
            [TestCase(3, 4)]
            public void Adds(int a, int b) { }
        }

        [TestClass]
        public sealed class Store
        {
            [TestMethod]
            public void Saves() { }

            [DataTestMethod]
            [DataRow(1)]
            public void Loads(int id) { }
        }
    }
}
"#;
        let tests = scan_csharp(text, "Calc.cs");
        assert_eq!(
            names(&tests),
            [
                ("Company.Product.Tests.Calculator.Ignored".into(), 12, true),
                ("Company.Product.Tests.Calculator.Adds".into(), 16, false),
                ("Company.Product.Tests.Store.Saves".into(), 23, false),
                ("Company.Product.Tests.Store.Loads".into(), 27, false),
            ]
        );
    }

    #[test]
    fn fsharp_module_functions_and_type_members() {
        let text = r#"namespace Fabrikam.Logging.Tests

open Xunit

module SinkTests =

    [<Fact>]
    let ``flushes a full batch`` () =
        Assert.True(true)

    [<Fact(Skip = "slow")>]
    let slowOne () = ()

type ClassTests() =
    [<Test>]
    member _.``member test`` () = ()
"#;
        let tests = scan_fsharp(text, "SinkTests.fs");
        assert_eq!(
            names(&tests),
            [
                (
                    "Fabrikam.Logging.Tests.SinkTests.flushes a full batch".into(),
                    8,
                    false
                ),
                ("Fabrikam.Logging.Tests.SinkTests.slowOne".into(), 12, true),
                (
                    "Fabrikam.Logging.Tests.ClassTests.member test".into(),
                    16,
                    false
                ),
            ]
        );
    }

    #[test]
    fn javascript_suites_tests_and_modifiers() {
        let text = r#"import { describe, expect, it, test } from 'vitest';
// it('commented out', () => {});
describe('OrdersService', () => {
  const re = /it\('not a test'\)/;
  beforeEach(() => { setup({ a: '}' }); });

  it('loads the orders', async () => {
    expect(`${1 + 1}`).toBe('2');
  });

  describe("totals", function () {
    test.skip('rounds', () => {});
    it.each([1, 2])('case %s', () => {});
  });

  xit(`is pending`, () => {});
});

describe.skip('Later', () => {
  it('inherits the skip', () => {});
});

test('top level', () => {});
"#;
        let tests = scan_js(text, "src/orders.spec.ts");
        assert_eq!(
            names(&tests),
            [
                (
                    "src/orders.spec.ts::OrdersService > loads the orders".into(),
                    7,
                    false
                ),
                (
                    "src/orders.spec.ts::OrdersService > totals > rounds".into(),
                    12,
                    true
                ),
                (
                    "src/orders.spec.ts::OrdersService > is pending".into(),
                    16,
                    true
                ),
                (
                    "src/orders.spec.ts::Later > inherits the skip".into(),
                    20,
                    true
                ),
                ("src/orders.spec.ts::top level".into(), 23, false),
            ]
        );
        assert_eq!(
            tests[1].suite,
            ["src/orders.spec.ts", "OrdersService", "totals"]
        );
    }

    #[test]
    fn playwright_describe_and_test() {
        let text = r#"import { test, expect } from '@playwright/test';

test.describe('checkout', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/'); });
  test('pays', async ({ page }) => {
    await test.step('fills the form', async () => {});
  });
  test.fixme('refunds', async () => {});
});
"#;
        let tests = scan_js(text, "e2e/checkout.spec.ts");
        assert_eq!(
            names(&tests),
            [
                ("e2e/checkout.spec.ts::checkout > pays".into(), 5, false),
                ("e2e/checkout.spec.ts::checkout > refunds".into(), 8, true),
            ]
        );
    }

    #[test]
    fn javascript_test_files() {
        assert!(is_js_test_file("src/app/a.component.spec.ts"));
        assert!(is_js_test_file("src/math.test.mjs"));
        assert!(is_js_test_file("src/__tests__/util.js"));
        assert!(!is_js_test_file("src/types.spec.d.ts"));
        assert!(!is_js_test_file("src/main.ts"));
    }

    #[test]
    fn projects_are_scanned_with_the_cache() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("web/src")).unwrap();
        std::fs::create_dir_all(root.join("web/e2e")).unwrap();
        std::fs::create_dir_all(root.join("web/node_modules/x")).unwrap();
        std::fs::write(
            root.join("web/src/a.test.ts"),
            "import { it } from 'vitest';\nit('a', () => {});\n",
        )
        .unwrap();
        std::fs::write(
            root.join("web/e2e/b.spec.ts"),
            "import { test } from '@playwright/test';\ntest('b', async () => {});\n",
        )
        .unwrap();
        std::fs::write(
            root.join("web/node_modules/x/c.test.js"),
            "it('c', () => {});",
        )
        .unwrap();
        let project = |framework| TestProject {
            id: String::new(),
            name: String::new(),
            framework,
            platform: super::super::TestPlatform::Node,
            path: "web/package.json".into(),
            dir: "web".into(),
            manager: None,
            angular: None,
            coverage: None,
            legacy: false,
            tests: Vec::new(),
        };
        let cache = DiscoveryCache::default();
        let unit = js_project_tests(root, &project(TestFramework::Vitest), true, &cache, 100);
        assert_eq!(names(&unit), [("web/src/a.test.ts::a".into(), 2, false)]);
        assert_eq!(unit[0].suite, ["src/a.test.ts"]);
        let e2e = js_project_tests(root, &project(TestFramework::Playwright), true, &cache, 100);
        assert_eq!(names(&e2e), [("web/e2e/b.spec.ts::b".into(), 2, false)]);
        // Second scan: from the cache (same result).
        let again = js_project_tests(root, &project(TestFramework::Vitest), true, &cache, 100);
        assert_eq!(again, unit);
    }
}
