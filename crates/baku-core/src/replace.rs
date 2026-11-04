//! Replace in files (issue #71): the replacements of the matches of a search (same matcher as
//! [`crate::search`]: literal or regex, case, whole word), with the groups of a regular
//! expression (`$1`, `${name}`, `$0` or `$&` for the whole match, `$$` for a dollar; `\n` and `\t`
//! in a regex replacement), then applied to a file kept closed in the editor: written in its own
//! encoding and line ends, only if it did not change since the preview (`digest`). Each
//! application returns the edits that undo it. Positions are 1-based lines and UTF-16 columns,
//! as the search and the editor give them.

use std::path::Path;

use grep_matcher::{Captures, Matcher};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::files::{read_text, write_text};
use crate::search::{matcher, utf16_len, SearchOptions, DEFAULT_MAX_RESULTS};
use crate::{Error, ErrorCode};

/// Characters of a line kept around an occurrence in the preview (minified files).
const CONTEXT_BEFORE: usize = 60;
const CONTEXT_AFTER: usize = 200;

/// A file to preview: its text when the editor holds it (unsaved edits), else read from disk.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceInput {
    pub path: String,
    #[serde(default)]
    pub text: Option<String>,
}

/// One match and its replacement.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Occurrence {
    /// 1-based line.
    pub line: u64,
    /// 1-based UTF-16 column of the match in its line.
    pub column: usize,
    /// UTF-16 length of the match.
    pub length: usize,
    /// The replacement (groups expanded, line ends of the file).
    pub text: String,
    /// The line, without its end (cut around the match in a very long line).
    pub line_text: String,
    /// UTF-16 offset of `line_text` in the line (0 unless cut).
    pub line_start: usize,
}

/// The occurrences of one file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileReplacements {
    pub path: String,
    /// Fingerprint of the text the occurrences were computed on (`apply` checks it).
    pub digest: String,
    pub occurrences: Vec<Occurrence>,
}

/// A text edit: the range from (`line`, `column`) to (`end_line`, `end_column`) replaced by
/// `text` (1-based lines, UTF-16 columns, end excluded).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceEdit {
    pub line: u64,
    pub column: usize,
    pub end_line: u64,
    pub end_column: usize,
    pub text: String,
}

/// A file written by [`apply`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceApplied {
    /// Fingerprint of the new text: undoing checks it.
    pub digest: String,
    /// Edits that give the previous text back.
    pub undo: Vec<ReplaceEdit>,
}

/// Fingerprint of a text (FNV-1a, 64 bits, in hexadecimal: exact in JSON).
pub fn digest(text: &str) -> String {
    let hash = text.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3)
    });
    format!("{hash:016x}")
}

/// The replacement as written for a regex: `$&` is the whole match (`${0}`), `\n` a line end of
/// the file, `\t` a tab, `\\` a backslash. A literal replacement is taken as it is.
fn prepare(replacement: &str, regex: bool, eol: &str) -> String {
    if !regex {
        return replacement.to_owned();
    }
    let mut out = String::with_capacity(replacement.len());
    let mut chars = replacement.chars().peekable();
    while let Some(c) = chars.next() {
        match (c, chars.peek()) {
            ('\\', Some('n')) => {
                chars.next();
                out.push_str(eol);
            }
            ('\\', Some('t')) => {
                chars.next();
                out.push('\t');
            }
            ('\\', Some('\\')) => {
                chars.next();
                out.push('\\');
            }
            ('$', Some('$')) => {
                chars.next();
                out.push_str("$$");
            }
            ('$', Some('&')) => {
                chars.next();
                out.push_str("${0}");
            }
            _ => out.push(c),
        }
    }
    out
}

/// The part of a long line shown around a match: `(text, UTF-16 offset of the text)`.
fn context(line: &str, start: usize, end: usize) -> (String, usize) {
    let before = &line[..start];
    let count = before.chars().count();
    let skip = count.saturating_sub(CONTEXT_BEFORE);
    let from = before
        .char_indices()
        .nth(skip)
        .map_or(start, |(index, _)| index);
    let to = line[end..]
        .char_indices()
        .nth(CONTEXT_AFTER)
        .map_or(line.len(), |(index, _)| end + index);
    (line[from..to].to_owned(), utf16_len(&line[..from]))
}

/// The occurrences of the search `options` in `text`, each with its replacement; `max` at most.
pub fn replacements(
    text: &str,
    options: &SearchOptions,
    replacement: &str,
    max: usize,
) -> Result<Vec<Occurrence>, Error> {
    if options.query.is_empty() {
        return Ok(Vec::new());
    }
    let matcher = matcher(options)?;
    let eol = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let replacement = prepare(replacement, options.regex, eol);
    let mut caps = matcher.new_captures().map_err(internal)?;
    let mut out = Vec::new();
    for (index, raw) in text.split('\n').enumerate() {
        if out.len() >= max {
            break;
        }
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        let bytes = line.as_bytes();
        let mut found = Vec::new();
        matcher
            .captures_iter(bytes, &mut caps, |caps| {
                let Some(m) = caps.get(0) else { return true };
                // An empty match (`a*`) shows nothing in the search: not replaced either.
                if m.is_empty() {
                    return true;
                }
                let new = if options.regex {
                    let mut dst = Vec::new();
                    caps.interpolate(
                        |name| matcher.capture_index(name),
                        bytes,
                        replacement.as_bytes(),
                        &mut dst,
                    );
                    String::from_utf8_lossy(&dst).into_owned()
                } else {
                    replacement.clone()
                };
                found.push((m.start(), m.end(), new));
                out.len() + found.len() < max
            })
            .map_err(internal)?;
        for (start, end, new) in found {
            // Matches end on characters (the matcher works on valid UTF-8 text).
            let (Some(_), Some(_)) = (line.get(..start), line.get(end..)) else {
                continue;
            };
            let (line_text, line_start) = if line.len() > CONTEXT_BEFORE + CONTEXT_AFTER + 200 {
                context(line, start, end)
            } else {
                (line.to_owned(), 0)
            };
            out.push(Occurrence {
                line: index as u64 + 1,
                column: utf16_len(&line[..start]) + 1,
                length: utf16_len(&line[start..end]),
                text: new,
                line_text,
                line_start,
            });
        }
    }
    Ok(out)
}

fn internal(e: impl std::fmt::Debug) -> Error {
    Error::new(ErrorCode::Internal).detail(format!("{e:?}"))
}

/// The occurrences of several files under `root` (in parallel), in the order of `files`; files
/// without any, or that cannot be read as text, are left out. An invalid pattern is an error.
pub fn preview(
    root: &Path,
    options: &SearchOptions,
    replacement: &str,
    files: &[ReplaceInput],
) -> Result<Vec<FileReplacements>, Error> {
    // Checked once, before reading anything.
    matcher(options)?;
    let max = if options.max_results == 0 {
        DEFAULT_MAX_RESULTS
    } else {
        options.max_results
    };
    let results: Vec<Option<FileReplacements>> = files
        .par_iter()
        .map(|input| {
            let text = match &input.text {
                Some(text) => text.clone(),
                None => read_text(root, &input.path).ok()?.text,
            };
            let occurrences = replacements(&text, options, replacement, max).ok()?;
            (!occurrences.is_empty()).then(|| FileReplacements {
                path: input.path.clone(),
                digest: digest(&text),
                occurrences,
            })
        })
        .collect();
    Ok(results.into_iter().flatten().collect())
}

/// Byte offsets of the line starts of a text.
fn line_starts(text: &str) -> Vec<usize> {
    std::iter::once(0)
        .chain(text.match_indices('\n').map(|(i, _)| i + 1))
        .collect()
}

/// Byte offset of a 1-based line and UTF-16 column; `None` beyond the text or the line.
fn offset_of(text: &str, starts: &[usize], line: u64, column: usize) -> Option<usize> {
    let start = *starts.get(usize::try_from(line).ok()?.checked_sub(1)?)?;
    let rest = &text[start..];
    let end = rest.find('\n').unwrap_or(rest.len());
    let line_text = &rest[..end];
    let mut units = 0;
    for (index, c) in line_text.char_indices() {
        if units + 1 == column {
            return Some(start + index);
        }
        units += c.len_utf16();
    }
    // Column right after the last character (a `\r` included).
    (units + 1 == column).then_some(start + line_text.len())
}

/// 1-based line and UTF-16 column of a byte offset.
fn position_of(text: &str, starts: &[usize], offset: usize) -> (u64, usize) {
    let line = starts.partition_point(|&s| s <= offset) - 1;
    (line as u64 + 1, utf16_len(&text[starts[line]..offset]) + 1)
}

/// `text` with the edits applied, and the edits that undo them. Overlapping edits or positions
/// outside the text are refused (`invalid-data`).
pub fn apply_edits(text: &str, edits: &[ReplaceEdit]) -> Result<(String, Vec<ReplaceEdit>), Error> {
    let starts = line_starts(text);
    let invalid = || Error::new(ErrorCode::InvalidData).detail("edit outside the text");
    let mut ranges = edits
        .iter()
        .map(|e| {
            let from = offset_of(text, &starts, e.line, e.column).ok_or_else(invalid)?;
            let to = offset_of(text, &starts, e.end_line, e.end_column).ok_or_else(invalid)?;
            if to < from {
                return Err(invalid());
            }
            Ok((from, to, e.text.as_str()))
        })
        .collect::<Result<Vec<_>, Error>>()?;
    ranges.sort_by_key(|r| (r.0, r.1));
    if ranges.windows(2).any(|w| w[1].0 < w[0].1) {
        return Err(Error::new(ErrorCode::InvalidData).detail("overlapping edits"));
    }
    let mut out = String::with_capacity(text.len());
    let mut done = 0;
    // New ranges (byte offsets of the result) and the text they replaced.
    let mut replaced = Vec::with_capacity(ranges.len());
    for (from, to, new) in ranges {
        out.push_str(&text[done..from]);
        let at = out.len();
        out.push_str(new);
        replaced.push((at, out.len(), &text[from..to]));
        done = to;
    }
    out.push_str(&text[done..]);
    let new_starts = line_starts(&out);
    let undo = replaced
        .into_iter()
        .map(|(from, to, old)| {
            let (line, column) = position_of(&out, &new_starts, from);
            let (end_line, end_column) = position_of(&out, &new_starts, to);
            ReplaceEdit {
                line,
                column,
                end_line,
                end_column,
                text: old.to_owned(),
            }
        })
        .collect();
    Ok((out, undo))
}

/// Applies edits to a file under `root` that is not open in the editor, if its text still has
/// the fingerprint `digest` (`changed-on-disk` otherwise). The file keeps its encoding (byte
/// order mark included) and its line ends; the write is atomic.
pub fn apply(
    root: &Path,
    path: &str,
    expected: &str,
    edits: &[ReplaceEdit],
) -> Result<ReplaceApplied, Error> {
    let file = read_text(root, path)?;
    if digest(&file.text) != expected {
        return Err(Error::new(ErrorCode::ChangedOnDisk).subject(path));
    }
    let (text, undo) = apply_edits(&file.text, edits)?;
    write_text(root, path, &text)?;
    Ok(ReplaceApplied {
        digest: digest(&text),
        undo,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn options(query: &str, regex: bool) -> SearchOptions {
        SearchOptions {
            query: query.to_owned(),
            regex,
            ..SearchOptions::default()
        }
    }

    fn edits(occurrences: &[Occurrence]) -> Vec<ReplaceEdit> {
        occurrences
            .iter()
            .map(|o| ReplaceEdit {
                line: o.line,
                column: o.column,
                end_line: o.line,
                end_column: o.column + o.length,
                text: o.text.clone(),
            })
            .collect()
    }

    #[test]
    fn replaces_literal_text_in_utf16_columns() {
        let text = "été Order\norder → ORDER\n";
        let found = replacements(text, &options("order", false), "Item$1", 100).unwrap();
        let places: Vec<_> = found
            .iter()
            .map(|o| (o.line, o.column, o.length, o.text.as_str()))
            .collect();
        // A literal replacement keeps its `$`; case-insensitive by default.
        assert_eq!(
            places,
            [
                (1, 5, 5, "Item$1"),
                (2, 1, 5, "Item$1"),
                (2, 9, 5, "Item$1")
            ]
        );
        assert_eq!(found[1].line_text, "order → ORDER");
        let (out, _) = apply_edits(text, &edits(&found)).unwrap();
        assert_eq!(out, "été Item$1\nItem$1 → Item$1\n");
    }

    #[test]
    fn expands_regex_groups_and_escapes() {
        let text = "var total = GetTotal(order);\r\nvar count = GetCount(items);\r\n";
        let found = replacements(
            text,
            &options(r"Get(?<what>\w+)\((\w+)\)", true),
            r"${what}Of($2)$$ [$&]\n",
            100,
        )
        .unwrap();
        assert_eq!(found.len(), 2);
        assert_eq!(
            found[0].text, "TotalOf(order)$ [GetTotal(order)]\r\n",
            "named and numbered groups, `$$`, `$&`, `\\n` as the file's line end"
        );
        // Case-sensitive and whole word.
        let strict = SearchOptions {
            case_sensitive: true,
            whole_word: true,
            ..options("Get", false)
        };
        assert!(replacements(text, &strict, "x", 100).unwrap().is_empty());
        assert_eq!(
            replacements("a Get b", &strict, "x", 100).unwrap()[0].column,
            3
        );
    }

    #[test]
    fn stops_at_the_limit_and_cuts_long_lines() {
        let found = replacements("a a a\na a\n", &options("a", false), "b", 3).unwrap();
        assert_eq!(found.len(), 3);
        let long = format!("{}needle{}", "x".repeat(1000), "y".repeat(1000));
        let found = replacements(&long, &options("needle", false), "pin", 10).unwrap();
        let o = &found[0];
        assert_eq!(o.column, 1001);
        assert_eq!(o.line_start, 1000 - CONTEXT_BEFORE);
        assert_eq!(&o.line_text[o.column - 1 - o.line_start..][..6], "needle");
        assert!(o.line_text.len() < 300);
    }

    #[test]
    fn applies_to_a_closed_file_keeping_its_encoding_and_undoes_it() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Order.cs");
        // UTF-8 with a byte order mark and CRLF line ends, as Visual Studio writes them.
        std::fs::write(
            &file,
            b"\xEF\xBB\xBFclass Order\r\n{\r\n    Order Next;\r\n}\r\n",
        )
        .unwrap();
        let input = ReplaceInput {
            path: "Order.cs".into(),
            text: None,
        };
        let files = preview(
            dir.path(),
            &options(r"Order(\b)", true),
            "Purchase\\nOrder",
            &[input],
        )
        .unwrap();
        let file_edits = edits(&files[0].occurrences);
        let applied = apply(dir.path(), "Order.cs", &files[0].digest, &file_edits).unwrap();
        let written = std::fs::read(&file).unwrap();
        assert_eq!(
            written,
            b"\xEF\xBB\xBFclass Purchase\r\nOrder\r\n{\r\n    Purchase\r\nOrder Next;\r\n}\r\n"
        );
        // Applying the same preview again: the file changed meanwhile.
        let error = apply(dir.path(), "Order.cs", &files[0].digest, &file_edits).unwrap_err();
        assert_eq!(error.code, ErrorCode::ChangedOnDisk);
        // Undone: the original bytes.
        apply(dir.path(), "Order.cs", &applied.digest, &applied.undo).unwrap();
        assert_eq!(
            std::fs::read(&file).unwrap(),
            b"\xEF\xBB\xBFclass Order\r\n{\r\n    Order Next;\r\n}\r\n"
        );
    }

    #[test]
    fn previews_open_texts_and_skips_unreadable_files() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.txt"), "old old").unwrap();
        std::fs::write(dir.path().join("bin.dat"), b"old\0old").unwrap();
        let files = preview(
            dir.path(),
            &options("old", false),
            "new",
            &[
                ReplaceInput {
                    path: "a.txt".into(),
                    // The editor's unsaved text wins over the disk's.
                    text: Some("old".into()),
                },
                ReplaceInput {
                    path: "bin.dat".into(),
                    text: None,
                },
                ReplaceInput {
                    path: "missing.txt".into(),
                    text: None,
                },
            ],
        )
        .unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].occurrences.len(), 1);
        assert_eq!(files[0].digest, digest("old"));
        let invalid = preview(dir.path(), &options("(", true), "", &[]).unwrap_err();
        assert_eq!(invalid.code, ErrorCode::InvalidPattern);
    }

    #[test]
    fn refuses_overlapping_or_outside_edits() {
        let edit = |line, column, end_column| ReplaceEdit {
            line,
            column,
            end_line: line,
            end_column,
            text: String::new(),
        };
        assert!(apply_edits("abc", &[edit(1, 1, 3), edit(1, 2, 4)]).is_err());
        assert!(apply_edits("abc", &[edit(2, 1, 1)]).is_err());
        assert_eq!(apply_edits("abc", &[edit(1, 4, 4)]).unwrap().0, "abc");
    }
}
