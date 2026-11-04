//! Find in files (issue #19): the ripgrep crates (`ignore` for the parallel, `.gitignore`-aware
//! walk; `grep-regex` and `grep-searcher` for the search itself), run on the caller's thread
//! plus the walker's worker threads. Results are grouped by file and handed over in batches
//! (every `interval`), so that the UI receives a few updates per second, never one per match.
//! The search stops early when cancelled (`cancel`) or when `max_results` matches are found.

use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use grep_matcher::Matcher;
use grep_regex::{RegexMatcher, RegexMatcherBuilder};
use grep_searcher::{BinaryDetection, Searcher, SearcherBuilder, Sink, SinkMatch};
use ignore::overrides::OverrideBuilder;
use ignore::{WalkBuilder, WalkState};
use serde::{Deserialize, Serialize};

use crate::files::DEFAULT_EXCLUSIONS;
use crate::{Error, ErrorCode};

/// Matches kept at most by default (the UI says when the limit is reached).
pub const DEFAULT_MAX_RESULTS: usize = 20_000;
/// Larger files are skipped by default (generated bundles, dumps…).
pub const DEFAULT_MAX_FILE_SIZE: u64 = 4 * 1024 * 1024;
/// Length of a line preview, in characters, around the match.
const PREVIEW_CHARS: usize = 250;
/// Characters kept before the match, so that it stays visible in a narrow panel.
const PREVIEW_BEFORE: usize = 20;

/// What to search and where (`search_start`).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SearchOptions {
    pub query: String,
    /// `query` is a regular expression (Rust `regex` syntax); otherwise a literal text.
    pub regex: bool,
    pub case_sensitive: bool,
    /// Only matches surrounded by non-word characters.
    pub whole_word: bool,
    /// Globs of the files to search (`.gitignore` syntax: `*.cs`, `src/**`); empty: all.
    pub include: Vec<String>,
    /// Globs of the files and folders to skip (`.gitignore` syntax).
    pub exclude: Vec<String>,
    /// Also search what `.gitignore` excludes (`bin/`, `obj/`, `node_modules/`…).
    pub include_ignored: bool,
    pub max_results: usize,
    /// In bytes; larger files are skipped.
    pub max_file_size: u64,
}

impl Default for SearchOptions {
    fn default() -> Self {
        Self {
            query: String::new(),
            regex: false,
            case_sensitive: false,
            whole_word: false,
            include: Vec::new(),
            exclude: Vec::new(),
            include_ignored: false,
            max_results: DEFAULT_MAX_RESULTS,
            max_file_size: DEFAULT_MAX_FILE_SIZE,
        }
    }
}

/// One match. Columns and lengths are in UTF-16 code units, as in JavaScript strings and in
/// the editor (Monaco), so that the UI can use them without conversion.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LineMatch {
    /// 1-based line number.
    pub line: u64,
    /// 1-based column of the match in the full line.
    pub column: usize,
    /// Length of the match.
    pub length: usize,
    /// Preview of the line around the match (leading spaces removed, `…` where it is cut).
    pub text: String,
    /// Offset of the match in `text` (highlighted up to `start + length`, at most the end).
    pub start: usize,
}

/// Matches of one file, in line order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMatches {
    /// Relative to the searched root, `/` separators.
    pub path: String,
    pub matches: Vec<LineMatch>,
}

/// Summary of a finished search.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchStats {
    /// Files with at least one match.
    pub files: usize,
    pub matches: usize,
    /// Files read (text files within the size limit).
    pub searched: usize,
    /// `max_results` was reached: other matches may exist.
    pub limit_hit: bool,
    pub cancelled: bool,
    pub elapsed_ms: u64,
}

/// Matcher of the options: literal or regex, case, whole word. An invalid pattern is an
/// `invalid-pattern` error whose detail is the message of the regex engine.
pub(crate) fn matcher(options: &SearchOptions) -> Result<RegexMatcher, Error> {
    RegexMatcherBuilder::new()
        .case_insensitive(!options.case_sensitive)
        .word(options.whole_word)
        .fixed_strings(!options.regex)
        // One line at a time; NUL never matches (binary files are skipped).
        .line_terminator(Some(b'\n'))
        .ban_byte(Some(0))
        .build(&options.query)
        .map_err(|e| {
            Error::new(ErrorCode::InvalidPattern)
                .subject(options.query.clone())
                .detail(e)
        })
}

/// Number of UTF-16 code units of a text (JavaScript string length).
pub(crate) fn utf16_len(text: &str) -> usize {
    text.chars().map(char::len_utf16).sum()
}

/// Preview of a line around a match: `(text, start)`, `start` in UTF-16 code units.
fn preview(before: &str, matched: &str, after: &str) -> (String, usize) {
    let before = before.trim_start();
    let mut text = String::new();
    let count = before.chars().count();
    if count > PREVIEW_BEFORE {
        text.push('…');
        text.extend(before.chars().skip(count - PREVIEW_BEFORE));
    } else {
        text.push_str(before);
    }
    let start = utf16_len(&text);
    let mut budget = PREVIEW_CHARS.saturating_sub(count.min(PREVIEW_BEFORE));
    let matched_count = matched.chars().count();
    text.extend(matched.chars().take(budget));
    budget = budget.saturating_sub(matched_count);
    let after = after.trim_end();
    if budget > 0 {
        let after_count = after.chars().count();
        text.extend(after.chars().take(budget));
        if after_count > budget {
            text.push('…');
        }
    }
    (text, start)
}

/// Collects the matches of one file.
struct FileSink<'a> {
    matcher: &'a RegexMatcher,
    matches: Vec<LineMatch>,
    binary: bool,
    cancel: &'a AtomicBool,
    /// Matches reserved by every file so far (limit shared by all threads).
    total: &'a AtomicUsize,
    max: usize,
    limit_hit: &'a AtomicBool,
}

impl Sink for FileSink<'_> {
    type Error = std::io::Error;

    fn matched(&mut self, _: &Searcher, found: &SinkMatch<'_>) -> Result<bool, Self::Error> {
        if self.cancel.load(Ordering::Relaxed) {
            return Ok(false);
        }
        let mut line = found.bytes();
        while let [rest @ .., b'\n' | b'\r'] = line {
            line = rest;
        }
        let number = found.line_number().unwrap_or(0);
        let mut more = true;
        let mut ranges = Vec::new();
        self.matcher
            .find_iter(line, |m| {
                // An empty match (`a*`) shows nothing: skipped.
                if !m.is_empty() {
                    ranges.push((m.start(), m.end()));
                }
                true
            })
            .map_err(|e| std::io::Error::other(e.to_string()))?;
        for (start, end) in ranges {
            if self.total.fetch_add(1, Ordering::Relaxed) >= self.max {
                self.total.fetch_sub(1, Ordering::Relaxed);
                self.limit_hit.store(true, Ordering::Relaxed);
                more = false;
                break;
            }
            let before = String::from_utf8_lossy(&line[..start]);
            let matched = String::from_utf8_lossy(&line[start..end]);
            let after = String::from_utf8_lossy(&line[end..]);
            let (text, offset) = preview(&before, &matched, &after);
            self.matches.push(LineMatch {
                line: number,
                column: utf16_len(&before) + 1,
                length: utf16_len(&matched),
                text,
                start: offset,
            });
        }
        Ok(more)
    }

    fn binary_data(&mut self, _: &Searcher, _: u64) -> Result<bool, Self::Error> {
        self.binary = true;
        Ok(false)
    }
}

/// Searches the files under `root`. `on_batch` receives the files with matches, grouped every
/// `interval` (on the calling thread). Returns the summary; an invalid pattern or glob is an
/// `invalid-pattern` error, a missing root `not-found`.
pub fn search(
    root: &Path,
    options: &SearchOptions,
    cancel: &AtomicBool,
    interval: Duration,
    mut on_batch: impl FnMut(Vec<FileMatches>),
) -> Result<SearchStats, Error> {
    let started = Instant::now();
    if !root.is_dir() {
        return Err(Error::new(ErrorCode::NotFound).subject(root.display().to_string()));
    }
    if options.query.is_empty() {
        return Ok(SearchStats::default());
    }
    let matcher = matcher(options)?;

    // Include and exclude globs (`!` for an exclusion, as ripgrep's `--glob`).
    let mut overrides = OverrideBuilder::new(root);
    let globs = options
        .include
        .iter()
        .map(|g| g.trim().to_owned())
        .chain(options.exclude.iter().map(|g| format!("!{}", g.trim())))
        .filter(|g| !g.is_empty() && g != "!");
    for glob in globs {
        overrides.add(&glob).map_err(|e| {
            Error::new(ErrorCode::InvalidPattern)
                .subject(glob.clone())
                .detail(e)
        })?;
    }
    let overrides = overrides
        .build()
        .map_err(|e| Error::new(ErrorCode::InvalidPattern).detail(e))?;

    let respect = !options.include_ignored;
    // The user's exclusions (issue #72), even when ignored files are searched.
    let rules = crate::exclusions::of(root);
    let owned_root = root.to_owned();
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .git_ignore(respect)
        .git_global(respect)
        .git_exclude(respect)
        .ignore(respect)
        .parents(respect)
        .max_filesize(Some(options.max_file_size))
        .overrides(overrides)
        .filter_entry(move |entry| {
            !DEFAULT_EXCLUSIONS.contains(&entry.file_name().to_string_lossy().as_ref())
                && !rules.as_ref().is_some_and(|rules| {
                    entry.path().strip_prefix(&owned_root).is_ok_and(|path| {
                        let path = path.to_string_lossy().replace('\\', "/");
                        rules.excludes(&path, entry.file_type().is_some_and(|t| t.is_dir()))
                    })
                })
        })
        .build_parallel();

    let total = AtomicUsize::new(0);
    let searched = AtomicUsize::new(0);
    let limit_hit = AtomicBool::new(false);
    let mut stats = SearchStats::default();
    let (sender, receiver) = mpsc::channel::<FileMatches>();

    std::thread::scope(|scope| {
        let (matcher, total, searched, limit_hit) = (&matcher, &total, &searched, &limit_hit);
        scope.spawn(move || {
            walker.run(|| {
                let sender = sender.clone();
                let mut searcher = SearcherBuilder::new()
                    .line_number(true)
                    .binary_detection(BinaryDetection::quit(0))
                    .build();
                Box::new(move |entry| {
                    if cancel.load(Ordering::Relaxed) || limit_hit.load(Ordering::Relaxed) {
                        return WalkState::Quit;
                    }
                    let Ok(entry) = entry else {
                        return WalkState::Continue;
                    };
                    if !entry.file_type().is_some_and(|t| t.is_file()) {
                        return WalkState::Continue;
                    }
                    let mut sink = FileSink {
                        matcher,
                        matches: Vec::new(),
                        binary: false,
                        cancel,
                        total,
                        max: options.max_results,
                        limit_hit,
                    };
                    // Unreadable file (access denied, removed meanwhile): skipped.
                    if searcher
                        .search_path(matcher, entry.path(), &mut sink)
                        .is_err()
                    {
                        total.fetch_sub(sink.matches.len(), Ordering::Relaxed);
                        return WalkState::Continue;
                    }
                    if sink.binary {
                        total.fetch_sub(sink.matches.len(), Ordering::Relaxed);
                        return WalkState::Continue;
                    }
                    searched.fetch_add(1, Ordering::Relaxed);
                    if !sink.matches.is_empty() {
                        let relative = entry.path().strip_prefix(root).unwrap_or(entry.path());
                        let path = relative.to_string_lossy().replace('\\', "/");
                        let _ = sender.send(FileMatches {
                            path,
                            matches: sink.matches,
                        });
                    }
                    WalkState::Continue
                })
            });
        });

        // Batches: the files received since the last one, at most every `interval`. The first
        // file is sent at once (results appear while typing). Nothing pending: wait for a file.
        let mut batch: Vec<FileMatches> = Vec::new();
        let mut last = started.checked_sub(interval).unwrap_or(started);
        loop {
            let received = if batch.is_empty() {
                receiver
                    .recv()
                    .map_err(|_| mpsc::RecvTimeoutError::Disconnected)
            } else {
                receiver.recv_timeout(interval.saturating_sub(last.elapsed()))
            };
            match received {
                Ok(file) => {
                    stats.files += 1;
                    stats.matches += file.matches.len();
                    batch.push(file);
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
            if !batch.is_empty() && last.elapsed() >= interval {
                on_batch(std::mem::take(&mut batch));
                last = Instant::now();
            }
        }
        if !batch.is_empty() {
            on_batch(batch);
        }
    });

    stats.searched = searched.load(Ordering::Relaxed);
    stats.limit_hit = limit_hit.load(Ordering::Relaxed);
    stats.cancelled = cancel.load(Ordering::Relaxed);
    stats.elapsed_ms = started.elapsed().as_millis() as u64;
    Ok(stats)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn tree(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (path, content) in files {
            let path = dir.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, content).unwrap();
        }
        dir
    }

    fn run(root: &Path, options: SearchOptions) -> (Vec<FileMatches>, SearchStats) {
        let cancel = AtomicBool::new(false);
        let mut files = Vec::new();
        let stats = search(root, &options, &cancel, Duration::from_millis(5), |batch| {
            files.extend(batch)
        })
        .unwrap();
        files.sort_by(|a, b| a.path.cmp(&b.path));
        (files, stats)
    }

    fn query(query: &str) -> SearchOptions {
        SearchOptions {
            query: query.to_owned(),
            ..SearchOptions::default()
        }
    }

    fn paths(files: &[FileMatches]) -> Vec<&str> {
        files.iter().map(|f| f.path.as_str()).collect()
    }

    #[test]
    fn finds_literal_text_case_insensitively_with_positions() {
        let dir = tree(&[
            ("src/Order.cs", "class Order {\n    // order (a+b)\n}\n"),
            ("README.md", "nothing here\n"),
        ]);
        let (files, stats) = run(dir.path(), query("ORDER"));
        assert_eq!(paths(&files), ["src/Order.cs"]);
        let m = &files[0].matches;
        assert_eq!(m.len(), 2);
        assert_eq!((m[0].line, m[0].column, m[0].length), (1, 7, 5));
        assert_eq!(m[0].text, "class Order {");
        assert_eq!(m[0].start, 6);
        // Leading spaces are removed from the preview, not from the column.
        assert_eq!((m[1].line, m[1].column), (2, 8));
        assert_eq!((m[1].text.as_str(), m[1].start), ("// order (a+b)", 3));
        assert_eq!((stats.files, stats.matches, stats.searched), (1, 2, 2));
        // A literal is not a regex.
        let (files, _) = run(dir.path(), query("(a+b)"));
        assert_eq!(files[0].matches[0].column, 14);
    }

    #[test]
    fn honours_case_regex_and_whole_word() {
        let dir = tree(&[("a.txt", "Order orders ORDER\nOrderLine\n")]);
        let count = |options: SearchOptions| run(dir.path(), options).1.matches;
        assert_eq!(count(query("order")), 4);
        assert_eq!(
            count(SearchOptions {
                case_sensitive: true,
                ..query("Order")
            }),
            2
        );
        assert_eq!(
            count(SearchOptions {
                whole_word: true,
                ..query("order")
            }),
            2
        );
        let (files, _) = run(
            dir.path(),
            SearchOptions {
                regex: true,
                case_sensitive: true,
                ..query(r"Order\w+")
            },
        );
        let m = &files[0].matches[0];
        assert_eq!((m.line, m.column, m.length), (2, 1, 9));
        // Invalid regex: a structured error, not a panic.
        let error = search(
            dir.path(),
            &SearchOptions {
                regex: true,
                ..query("(")
            },
            &AtomicBool::new(false),
            Duration::from_millis(5),
            |_| {},
        )
        .unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidPattern);
    }

    #[test]
    fn leaves_the_user_exclusions_out_of_the_search_explorer_and_index() {
        let dir = tree(&[
            ("src/a.js", "needle\n"),
            ("src/a.min.js", "needle\n"),
            ("dist/out.js", "needle\n"),
        ]);
        let root = dir.path();
        crate::exclusions::set(root, &["dist/".into(), "*.min.js".into()]);
        let (files, _) = run(
            root,
            SearchOptions {
                include_ignored: true,
                ..query("needle")
            },
        );
        assert_eq!(paths(&files), ["src/a.js"]);
        let names = |relative: &str| -> Vec<String> {
            crate::files::list_dir(root, relative, &[], true)
                .unwrap()
                .into_iter()
                .map(|e| e.name)
                .collect()
        };
        assert_eq!(names(""), ["src"]);
        assert_eq!(names("src"), ["a.js"]);
        let index = crate::file_index::FileIndex::build_now(root);
        let (found, _) = index.query("", 10);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].path, "src/a.js");
        crate::exclusions::set(root, &[]);
        assert_eq!(names(""), ["dist", "src"]);
    }

    #[test]
    fn filters_with_globs_gitignore_and_binary_detection() {
        let dir = tree(&[
            (".gitignore", "bin/\n*.log\n"),
            ("src/A.cs", "needle\n"),
            ("src/b.ts", "needle\n"),
            ("tests/T.cs", "needle\n"),
            ("bin/Debug/A.dll.txt", "needle\n"),
            ("trace.log", "needle\n"),
            (".git/config", "needle\n"),
            ("image.png", "needle\0\0binary"),
        ]);
        let (files, _) = run(dir.path(), query("needle"));
        assert_eq!(paths(&files), ["src/A.cs", "src/b.ts", "tests/T.cs"]);

        let (files, _) = run(
            dir.path(),
            SearchOptions {
                include: vec!["*.cs".into()],
                exclude: vec!["tests/".into()],
                ..query("needle")
            },
        );
        assert_eq!(paths(&files), ["src/A.cs"]);

        let (files, _) = run(
            dir.path(),
            SearchOptions {
                include_ignored: true,
                ..query("needle")
            },
        );
        assert_eq!(
            paths(&files),
            [
                "bin/Debug/A.dll.txt",
                "src/A.cs",
                "src/b.ts",
                "tests/T.cs",
                "trace.log"
            ]
        );
    }

    #[test]
    fn stops_at_the_limit_and_skips_large_files() {
        let content = "x\n".repeat(100);
        let files: Vec<(String, &str)> = (0..20)
            .map(|i| (format!("f{i:02}.txt"), content.as_str()))
            .collect();
        let files: Vec<(&str, &str)> = files.iter().map(|(p, c)| (p.as_str(), *c)).collect();
        let dir = tree(&files);
        let (found, stats) = run(
            dir.path(),
            SearchOptions {
                max_results: 250,
                ..query("x")
            },
        );
        assert!(stats.limit_hit);
        assert_eq!(stats.matches, 250);
        assert_eq!(found.iter().map(|f| f.matches.len()).sum::<usize>(), 250);

        let (_, stats) = run(
            dir.path(),
            SearchOptions {
                max_file_size: 100,
                ..query("x")
            },
        );
        assert_eq!((stats.searched, stats.matches), (0, 0));
    }

    #[test]
    fn stops_when_cancelled() {
        let dir = tree(&[("a.txt", "x\n"), ("b.txt", "x\n")]);
        let cancel = AtomicBool::new(true);
        let mut batches = 0;
        let stats = search(
            dir.path(),
            &query("x"),
            &cancel,
            Duration::from_millis(5),
            |_| batches += 1,
        )
        .unwrap();
        assert!(stats.cancelled);
        assert_eq!((stats.matches, batches), (0, 0));
        // Cancelled while running (from the batch callback, as the UI does): the walk stops.
        let files: Vec<(String, &str)> = (0..3000)
            .map(|i| (format!("d{}/f{i}.txt", i % 30), "x\n"))
            .collect();
        let files: Vec<(&str, &str)> = files.iter().map(|(p, c)| (p.as_str(), *c)).collect();
        let big = tree(&files);
        let cancel = AtomicBool::new(false);
        let stats = search(big.path(), &query("x"), &cancel, Duration::ZERO, |_| {
            cancel.store(true, Ordering::Relaxed)
        })
        .unwrap();
        assert!(stats.cancelled);
        assert!(stats.searched < 3000, "{stats:?}");
        // Missing root.
        let missing = PathBuf::from(dir.path()).join("missing");
        let error = search(&missing, &query("x"), &cancel, Duration::ZERO, |_| {}).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound);
    }

    #[test]
    fn previews_long_lines_around_the_match_in_utf16_units() {
        let long = format!("{}é😀 needle {}", "a".repeat(300), "b".repeat(400));
        let dir = tree(&[("long.txt", long.as_str())]);
        let (files, _) = run(dir.path(), query("needle"));
        let m = &files[0].matches[0];
        // "é" is one UTF-16 unit, "😀" two.
        assert_eq!(m.column, 300 + 1 + 2 + 1 + 1);
        assert!(m.text.starts_with('…') && m.text.ends_with('…'));
        assert!(m.text.chars().count() <= PREVIEW_CHARS + 2);
        let units: Vec<u16> = m.text.encode_utf16().collect();
        assert_eq!(
            String::from_utf16(&units[m.start..m.start + m.length]).unwrap(),
            "needle"
        );
    }
}
