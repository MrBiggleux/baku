//! Structured logs (issue #57): the output of a run, of a debug session or of a task, and log
//! files (`*.log`, `*.clef`, `*.ndjson`), read by the kit's log engine
//! (`bestiaire_logparse::LineDecoder`, Loginu's engine) into events with columns: time, level,
//! category, message, exception and properties. The UI shows them in a virtualised table and
//! only asks for the rows it draws (`LogStore::rows`), so a document can hold millions of events.
//!
//! - A **document** keeps every event of its source (the decoder's `feed` mode), a few facts of
//!   each event computed once (common level, category and correlation id, interned), and the
//!   positions of the events kept by the current filters. New data only decodes and filters the
//!   events that changed (the last multi-line event may grow).
//! - **Sources**: lines of an Output channel sent by the UI (`append`), or a file read at once
//!   then followed (`open_file`: polled every [`TAIL_EVERY`], truncation or rotation read again).
//! - **Format**: chosen by the user, or detected from the start of the data among the kit's
//!   built-in profiles (`detect_format_bytes`); a stream is detected again while its first
//!   [`SAMPLE_LINES`] lines arrive (a `dotnet run` prints a few lines before the logs start).
//! - **Filters** (`LogQuery`): levels, category prefix, text (the kit's `CompiledQuery`, over
//!   the event and all its values) and "only this request" (correlation id: `TraceId`,
//!   `RequestId`, `CorrelationId`… as a property, or written in the text by the console
//!   formats). Evaluated in parallel (rayon) by blocks; a newer query cancels an older one.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use bestiaire_logparse::query::utf16_ranges;
use bestiaire_logparse::{
    builtin_profiles, detect_format_bytes, BuiltinProfile, CompiledQuery, Entry, LineDecoder,
    Query, RAW_PROFILE_ID,
};
use rayon::prelude::*;
use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::{Error, ErrorCode};

/// Delay between two looks at a followed file.
pub const TAIL_EVERY: Duration = Duration::from_millis(300);
/// Lines of a stream used to detect its format (then the format stays).
pub const SAMPLE_LINES: usize = 200;
/// Bytes read from a file at once (the reading and the decoding alternate).
const READ_CHUNK: usize = 4 << 20;
/// Events filtered between two checks of the cancellation of a query.
const FILTER_BLOCK: usize = 64 * 1024;
/// Properties of a row at most, and characters of a value.
const MAX_PROPERTIES: usize = 64;
const MAX_VALUE: usize = 4_000;
/// Rows of one `rows` call at most.
const MAX_ROWS: usize = 2_000;
/// Categories listed by `facets` at most (the most frequent ones).
const MAX_CATEGORIES: usize = 300;

/// Common levels, as the kit names them (`bestiaire_logparse::level::LEVELS`).
const LEVELS: [&str; 6] = ["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL"];
/// Index of an event without a level: filtered as INFO (a plain line is informational).
const NO_LEVEL: u8 = 6;
const NONE: u32 = u32::MAX;

/// Names of the correlation columns, in order of preference (a property ending with `:name` or
/// `.name` counts too: `Properties:TraceId`, `req.id`).
const CORRELATION_NAMES: [&str; 6] = [
    "traceid",
    "requestid",
    "correlationid",
    "x-correlation-id",
    "reqid",
    "operationid",
];

/// Filters of a document. Empty fields keep everything.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LogQuery {
    /// Common levels shown (`ERROR`, `WARN`…); empty: all. Events without a level count as INFO.
    pub levels: Vec<String>,
    /// Category prefix (`Microsoft.AspNetCore` keeps its sub-categories), without case.
    pub category: String,
    /// Text searched in the event and all its values, without case.
    pub text: String,
    /// Only the events of this request (its correlation id).
    pub correlation: Option<String>,
}

/// A document as the UI knows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogInfo {
    pub id: String,
    /// Profile of the kit used (detected or chosen).
    pub profile: String,
    /// The profile was detected (not chosen by the user).
    pub detected: bool,
    /// Events of the document.
    pub total: u32,
    /// Events kept by the filters.
    pub matched: u32,
    /// Lines read.
    pub lines: u32,
}

/// New data in a document (`baku://logs`, or the answer of `append`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogUpdate {
    pub id: String,
    pub total: u32,
    pub matched: u32,
    /// First position of the filtered view that changed: rows from here are to be read again.
    pub from: u32,
    /// Everything changed (format detected again, file truncated): read every row again.
    pub reset: bool,
    pub profile: String,
}

/// A property of an event (a column of its format, or a value of a structured event).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LogProperty {
    pub name: String,
    pub value: String,
}

/// An event, ready to be drawn.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogRow {
    /// Index of the event in the document (stable while the document grows).
    pub index: u32,
    /// First line of the event in its source (1-based), and its number of lines.
    pub line: u32,
    pub line_count: u32,
    /// Time in milliseconds (UTC), when the format has one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ts: Option<i64>,
    /// Time as written (or formatted by the engine).
    pub time: String,
    /// Common level.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<String>,
    pub category: String,
    /// Message, without the exception that may follow it.
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exception: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub correlation: Option<String>,
    pub properties: Vec<LogProperty>,
    /// Matches of the text filter in the message (UTF-16 ranges).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub highlights: Vec<[u32; 2]>,
}

/// A value and how many events have it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LogCount {
    pub name: String,
    pub count: u32,
}

/// Levels and categories of a document (filter suggestions), every event counted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LogFacets {
    /// Common levels in order, then `""` for the events without a level.
    pub levels: Vec<LogCount>,
    /// The most frequent categories first.
    pub categories: Vec<LogCount>,
}

/// Strings seen in a document, each with an id and how many events have it.
#[derive(Debug, Default)]
struct Interner {
    ids: HashMap<String, u32>,
    names: Vec<String>,
    counts: Vec<u32>,
}

impl Interner {
    fn add(&mut self, name: &str) -> u32 {
        if name.is_empty() {
            return NONE;
        }
        let id = match self.ids.get(name) {
            Some(&id) => id,
            None => {
                let id = self.names.len() as u32;
                self.ids.insert(name.to_owned(), id);
                self.names.push(name.to_owned());
                self.counts.push(0);
                id
            }
        };
        self.counts[id as usize] += 1;
        id
    }

    fn release(&mut self, id: u32) {
        if let Some(count) = self.counts.get_mut(id as usize) {
            *count = count.saturating_sub(1);
        }
    }

    fn name(&self, id: u32) -> Option<&str> {
        self.names.get(id as usize).map(String::as_str)
    }
}

/// What a document keeps of each event.
#[derive(Debug, Clone, Copy)]
struct Meta {
    level: u8,
    category: u32,
    correlation: u32,
}

/// Columns of the format the document reads (found again when the decoder discovers new ones).
#[derive(Debug, Default)]
struct Cols {
    known: usize,
    time: Option<usize>,
    level: Option<usize>,
    category: Option<usize>,
    message: Option<usize>,
    exception: Option<usize>,
    /// Correlation columns, the preferred first.
    correlation: Vec<usize>,
}

impl Cols {
    fn read(decoder: &LineDecoder) -> Self {
        let columns = decoder.columns();
        let find = |names: &[&str]| {
            names
                .iter()
                .find_map(|n| columns.iter().position(|c| c.name.eq_ignore_ascii_case(n)))
        };
        let mut correlation: Vec<(usize, usize)> = columns
            .iter()
            .enumerate()
            .filter_map(|(i, c)| correlation_rank(&c.name).map(|rank| (rank, i)))
            .collect();
        correlation.sort();
        Self {
            known: columns.len(),
            time: find(&["timestamp", "time"]),
            level: find(&["level"]),
            category: find(&["logger", "category", "sourcecontext"]),
            message: find(&["message"]),
            exception: find(&["exception"]),
            correlation: correlation.into_iter().map(|(_, i)| i).collect(),
        }
    }

    /// Columns shown as properties (not the time, level, category, message or exception).
    fn is_property(&self, column: usize) -> bool {
        ![
            self.time,
            self.level,
            self.category,
            self.message,
            self.exception,
        ]
        .contains(&Some(column))
    }
}

/// Rank of a correlation column (lower is preferred), or `None`.
fn correlation_rank(column: &str) -> Option<usize> {
    let lower = column.to_ascii_lowercase();
    CORRELATION_NAMES.iter().position(|name| {
        lower == *name
            || lower.ends_with(&format!(":{name}"))
            || lower.ends_with(&format!(".{name}"))
    })
}

/// Correlation ids written in the text by the console formats (`=> SpanId:…, TraceId:…`,
/// `RequestId:0HN…`, `CorrelationId=…`).
fn text_correlation() -> &'static Regex {
    static REGEX: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    REGEX.get_or_init(|| {
        Regex::new(
            r#"\b(?:TraceId|RequestId|CorrelationId)[:=]\s*"?([A-Za-z0-9][\w:.-]{3,}[A-Za-z0-9])"#,
        )
        .expect("valid correlation pattern")
    })
}

/// A line that starts an exception or a stack trace inside a message.
fn exception_start() -> &'static Regex {
    static REGEX: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    REGEX.get_or_init(|| {
        Regex::new(r"^\s*(?:(?:[A-Za-z_][\w`]*\.)*\w*(?:Exception|Error)\b(?::|\s*$)|at\s+\S|Traceback \(most recent call last\))")
            .expect("valid exception pattern")
    })
}

/// Splits a message into its text and the exception that follows it (`None`: no exception).
fn split_exception(message: &str) -> (&str, Option<&str>) {
    let mut offset = 0;
    for (index, line) in message.split_inclusive('\n').enumerate() {
        if index > 0 && exception_start().is_match(line) {
            return (message[..offset].trim_end(), Some(&message[offset..]));
        }
        offset += line.len();
    }
    (message, None)
}

/// Profiles of the kit that the detection may choose (the whole-file formats left out).
fn candidates() -> Vec<BuiltinProfile> {
    builtin_profiles()
        .into_iter()
        .filter(|p| !matches!(p.id.as_str(), "cpu-profile" | "har"))
        .collect()
}

/// Profile of the kit named `id` (`raw` when unknown).
fn profile(id: &str) -> Result<BuiltinProfile, Error> {
    let mut profiles = builtin_profiles();
    let index = profiles
        .iter()
        .position(|p| p.id == id)
        .or_else(|| profiles.iter().position(|p| p.id == RAW_PROFILE_ID))
        .ok_or_else(|| Error::new(ErrorCode::Internal).detail("no raw profile"))?;
    Ok(profiles.swap_remove(index))
}

/// Profile detected for the start of some data: the first lines that no format recognises (a
/// build banner) are skipped, up to eight of them. `raw` when nothing fits.
pub fn detect(sample: &[u8]) -> String {
    let profiles = candidates();
    let configs: Vec<_> = profiles.iter().map(|p| p.parser.clone()).collect();
    let mut start = 0;
    for _ in 0..=8 {
        if let Some(index) = detect_format_bytes(&sample[start..], &configs) {
            if profiles[index].id != RAW_PROFILE_ID {
                return profiles[index].id.clone();
            }
        }
        match memchr_newline(&sample[start..]) {
            Some(end) if start + end + 1 < sample.len() => start += end + 1,
            _ => break,
        }
    }
    RAW_PROFILE_ID.to_owned()
}

fn memchr_newline(data: &[u8]) -> Option<usize> {
    data.iter().position(|&b| b == b'\n')
}

/// Filters compiled for the document's current strings.
#[derive(Debug, Default)]
struct Filter {
    query: LogQuery,
    /// Bit `n`: level `n` shown (bit 6: no level).
    levels: u8,
    category: String,
    /// Categories kept, by id (`None`: all), extended as categories appear.
    categories: Option<Vec<bool>>,
    text: Option<CompiledQuery>,
}

impl Filter {
    fn new(query: LogQuery, decoder: &LineDecoder) -> Result<Self, Error> {
        let mut levels = 0u8;
        if query.levels.is_empty() {
            levels = 0x7f;
        } else {
            for (i, level) in LEVELS.iter().enumerate() {
                if query.levels.iter().any(|l| l.eq_ignore_ascii_case(level)) {
                    levels |= 1 << i;
                }
            }
            if levels & (1 << 2) != 0 {
                levels |= 1 << NO_LEVEL;
            }
        }
        let text = match query.text.trim() {
            "" => None,
            text => {
                let compiled = CompiledQuery::compile(
                    &Query {
                        text: text.to_owned(),
                        ..Default::default()
                    },
                    |name| decoder.column_index(name),
                )
                .map_err(|e| Error::new(ErrorCode::InvalidPattern).detail(format!("{e:?}")))?;
                Some(compiled)
            }
        };
        let category = query.category.trim().to_lowercase();
        Ok(Self {
            categories: (!category.is_empty()).then(Vec::new),
            category,
            levels,
            text,
            query,
        })
    }

    /// Decides the categories that appeared since the last evaluation.
    fn extend(&mut self, categories: &Interner) {
        if let Some(kept) = &mut self.categories {
            for name in &categories.names[kept.len()..] {
                kept.push(name.to_lowercase().starts_with(&self.category));
            }
        }
    }

    /// `wanted`: id of the correlation asked for (`NONE` if no event has it), `None` without
    /// that filter.
    fn matches(&self, entry: &Entry, meta: Meta, wanted: Option<u32>) -> bool {
        if self.levels & (1 << meta.level) == 0 {
            return false;
        }
        if let Some(kept) = &self.categories {
            if meta.category == NONE || !kept.get(meta.category as usize).copied().unwrap_or(false)
            {
                return false;
            }
        }
        if let Some(wanted) = wanted {
            if wanted == NONE || meta.correlation != wanted {
                return false;
            }
        }
        self.text.as_ref().is_none_or(|q| q.matches(entry))
    }
}

/// Events of one source, their facts and the filtered view.
pub struct LogDocument {
    profile: String,
    /// The profile is detected again while the sample grows.
    auto: bool,
    decoder: LineDecoder,
    cols: Cols,
    meta: Vec<Meta>,
    levels: [u32; 7],
    categories: Interner,
    correlations: Interner,
    filter: Filter,
    matched: Vec<u32>,
    /// Start of a stream, kept while its format may still change.
    sample: Option<Vec<u8>>,
}

impl LogDocument {
    /// `stream`: fed with lines (its format may be detected again while they come), else a
    /// file whose `sample` is the start.
    fn new(stream: bool, chosen: Option<&str>, sample: &[u8]) -> Result<Self, Error> {
        let auto = chosen.is_none_or(|p| p.is_empty());
        let id = match chosen {
            Some(id) if !id.is_empty() => id.to_owned(),
            _ if sample.is_empty() => RAW_PROFILE_ID.to_owned(),
            _ => detect(sample),
        };
        let decoder = decoder(&id)?;
        let filter = Filter::new(LogQuery::default(), &decoder)?;
        Ok(Self {
            sample: (auto && stream).then(Vec::new),
            profile: profile(&id)?.id,
            auto,
            cols: Cols::read(&decoder),
            decoder,
            meta: Vec::new(),
            levels: [0; 7],
            categories: Interner::default(),
            correlations: Interner::default(),
            filter,
            matched: Vec::new(),
        })
    }

    /// A document fed with lines (an Output channel); `profile` empty or `None`: detected.
    pub fn lines(profile: Option<&str>) -> Result<Self, Error> {
        Self::new(true, profile, &[])
    }

    pub fn profile(&self) -> &str {
        &self.profile
    }

    pub fn total(&self) -> u32 {
        self.meta.len() as u32
    }

    pub fn matched(&self) -> u32 {
        self.matched.len() as u32
    }

    fn info(&self, id: &str) -> LogInfo {
        LogInfo {
            id: id.to_owned(),
            profile: self.profile.clone(),
            detected: self.auto,
            total: self.total(),
            matched: self.matched(),
            lines: self.decoder.line_count(),
        }
    }

    fn update(&self, id: &str, from: u32, reset: bool) -> LogUpdate {
        LogUpdate {
            id: id.to_owned(),
            total: self.total(),
            matched: self.matched(),
            from,
            reset,
            profile: self.profile.clone(),
        }
    }

    /// Forgets every event (the decoder starts again with `profile`).
    fn reset(&mut self, profile: &str) -> Result<(), Error> {
        self.decoder = decoder(profile)?;
        profile.clone_into(&mut self.profile);
        self.cols = Cols::read(&self.decoder);
        self.meta.clear();
        self.levels = [0; 7];
        self.categories = Interner::default();
        self.correlations = Interner::default();
        self.matched.clear();
        let query = std::mem::take(&mut self.filter.query);
        self.filter = Filter::new(query, &self.decoder)?;
        Ok(())
    }

    /// Adds text lines (an Output channel's); returns the first filtered position that changed
    /// and whether everything changed (the format was detected again).
    pub fn append_lines(&mut self, lines: &[String]) -> Result<(u32, bool), Error> {
        let mut bytes = Vec::with_capacity(lines.iter().map(|l| l.len() + 1).sum());
        for line in lines {
            bytes.extend_from_slice(line.as_bytes());
            bytes.push(b'\n');
        }
        if let Some(sample) = &mut self.sample {
            sample.extend_from_slice(&bytes);
            let count = sample.iter().filter(|&&b| b == b'\n').count();
            let complete = count >= SAMPLE_LINES || sample.len() >= 64 * 1024;
            let detected = detect(sample);
            if detected != self.profile {
                let all = match complete {
                    true => self.sample.take().unwrap_or_default(),
                    false => sample.clone(),
                };
                self.reset(&detected)?;
                let first = self.decoder.feed(&all);
                self.refresh(first);
                return Ok((0, true));
            }
            if complete {
                self.sample = None;
            }
        }
        let first = self.decoder.feed(&bytes);
        Ok((self.refresh(first), false))
    }

    /// Decodes bytes of a followed file; returns the first filtered position that changed.
    fn append_bytes(&mut self, bytes: &[u8]) -> u32 {
        let retracted = self.decoder.retract_provisional();
        let fed = self.decoder.feed(bytes);
        let pending = self.decoder.show_pending();
        self.refresh(retracted.min(fed).min(pending))
    }

    /// Events from `first` changed: their facts are computed again and they are filtered again.
    fn refresh(&mut self, first: usize) -> u32 {
        if self.decoder.columns().len() != self.cols.known {
            self.cols = Cols::read(&self.decoder);
        }
        let first = first.min(self.meta.len());
        for meta in self.meta.drain(first..) {
            self.levels[meta.level as usize] = self.levels[meta.level as usize].saturating_sub(1);
            if meta.category != NONE {
                self.categories.release(meta.category);
            }
            if meta.correlation != NONE {
                self.correlations.release(meta.correlation);
            }
        }
        let entries = self.decoder.entries();
        let new: Vec<(u8, &str, Option<&str>)> = entries[first..]
            .par_iter()
            .map(|entry| facts(entry, &self.cols))
            .collect();
        for (level, category, correlation) in new {
            self.levels[level as usize] += 1;
            let category = self.categories.add(category.trim());
            let correlation = correlation.map_or(NONE, |c| self.correlations.add(c));
            self.meta.push(Meta {
                level,
                category,
                correlation,
            });
        }
        let position = self.matched.partition_point(|&i| (i as usize) < first);
        self.matched.truncate(position);
        self.filter.extend(&self.categories);
        let wanted = Self::wanted(&self.filter.query, &self.correlations);
        let found: Vec<u32> = (first..self.meta.len())
            .into_par_iter()
            .filter(|&i| self.filter.matches(&entries[i], self.meta[i], wanted))
            .map(|i| i as u32)
            .collect();
        self.matched.extend(found);
        position as u32
    }

    /// Id of the correlation the filters ask for (`NONE` if no event has it yet).
    fn wanted(query: &LogQuery, correlations: &Interner) -> Option<u32> {
        query
            .correlation
            .as_deref()
            .map(|c| correlations.ids.get(c).copied().unwrap_or(NONE))
    }

    /// Applies new filters; `cancelled` is checked between blocks of events (a newer query).
    pub fn set_query(
        &mut self,
        query: LogQuery,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(), Error> {
        let mut filter = Filter::new(query, &self.decoder)?;
        filter.extend(&self.categories);
        let wanted = Self::wanted(&filter.query, &self.correlations);
        let entries = self.decoder.entries();
        let mut matched = Vec::new();
        let mut start = 0;
        while start < self.meta.len() {
            if cancelled() {
                return Err(Error::new(ErrorCode::Cancelled));
            }
            let end = (start + FILTER_BLOCK).min(self.meta.len());
            let block: Vec<u32> = (start..end)
                .into_par_iter()
                .filter(|&i| filter.matches(&entries[i], self.meta[i], wanted))
                .map(|i| i as u32)
                .collect();
            matched.extend(block);
            start = end;
        }
        self.filter = filter;
        self.matched = matched;
        Ok(())
    }

    /// Rows of the filtered view from `start`.
    pub fn rows(&self, start: u32, count: u32) -> Vec<LogRow> {
        let start = (start as usize).min(self.matched.len());
        let end = (start + (count as usize).min(MAX_ROWS)).min(self.matched.len());
        let entries = self.decoder.entries();
        let columns = self.decoder.columns();
        let search = self.filter.text.as_ref().and_then(|q| q.search());
        self.matched[start..end]
            .iter()
            .map(|&index| {
                let entry = &entries[index as usize];
                let meta = self.meta[index as usize];
                let field = |column: Option<usize>| column.map_or("", |c| entry.field(c));
                let raw = entry.raw();
                let mut dedented = String::new();
                let mut message = field(self.cols.message);
                if message.trim().is_empty() {
                    message = raw;
                }
                let exception_column = field(self.cols.exception).trim_end();
                let (message, exception) = if !exception_column.is_empty() {
                    (message.trim_end(), Some(exception_column))
                } else if !message.contains('\n') && entry.line_count > 1 {
                    // The message is the first line's; the next lines (an exception) follow it.
                    let rest = raw.split_once('\n').map(|(_, rest)| rest.trim_end());
                    (message.trim_end(), rest.filter(|r| !r.is_empty()))
                } else {
                    message = dedent(message, &mut dedented);
                    split_exception(message.trim_end())
                };
                let properties = columns
                    .iter()
                    .enumerate()
                    .filter(|(i, _)| self.cols.is_property(*i))
                    .filter_map(|(i, column)| {
                        let value = entry.field(i).trim();
                        (!value.is_empty()).then(|| LogProperty {
                            name: column.name.clone(),
                            value: clip(value),
                        })
                    })
                    .take(MAX_PROPERTIES)
                    .collect();
                LogRow {
                    index,
                    line: entry.line,
                    line_count: entry.line_count,
                    ts: entry.ts,
                    time: field(self.cols.time).trim().to_owned(),
                    level: LEVELS.get(meta.level as usize).map(|l| (*l).to_owned()),
                    category: self.categories.name(meta.category).unwrap_or("").to_owned(),
                    highlights: search
                        .map(|re| utf16_ranges(message, re))
                        .unwrap_or_default(),
                    message: message.to_owned(),
                    exception: exception.map(str::to_owned),
                    correlation: self.correlations.name(meta.correlation).map(str::to_owned),
                    properties,
                }
            })
            .collect()
    }

    /// Levels and categories, every event counted.
    pub fn facets(&self) -> LogFacets {
        let mut levels: Vec<LogCount> = LEVELS
            .iter()
            .zip(self.levels)
            .map(|(name, count)| LogCount {
                name: (*name).to_owned(),
                count,
            })
            .collect();
        levels.push(LogCount {
            name: String::new(),
            count: self.levels[NO_LEVEL as usize],
        });
        let mut categories: Vec<LogCount> = self
            .categories
            .names
            .iter()
            .zip(&self.categories.counts)
            .filter(|(_, &count)| count > 0)
            .map(|(name, &count)| LogCount {
                name: name.clone(),
                count,
            })
            .collect();
        categories.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.cmp(&b.name)));
        categories.truncate(MAX_CATEGORIES);
        LogFacets { levels, categories }
    }
}

/// A multi-line message without the indentation its format adds to its next lines (the
/// console of ASP.NET Core indents them by six spaces); `out` keeps the new text.
fn dedent<'a>(message: &'a str, out: &'a mut String) -> &'a str {
    let indent = message
        .lines()
        .skip(1)
        .filter(|l| !l.trim().is_empty())
        .map(|l| l.len() - l.trim_start().len())
        .min()
        .unwrap_or(0);
    if indent == 0 {
        return message;
    }
    for (i, line) in message.lines().enumerate() {
        if i > 0 {
            out.push('\n');
            out.push_str(line.get(indent..).unwrap_or(line.trim_start()));
        } else {
            out.push_str(line);
        }
    }
    out
}

fn clip(value: &str) -> String {
    match value.char_indices().nth(MAX_VALUE) {
        Some((end, _)) => format!("{}…", &value[..end]),
        None => value.to_owned(),
    }
}

/// Level, category and correlation id of an event.
fn facts<'a>(entry: &'a Entry, cols: &Cols) -> (u8, &'a str, Option<&'a str>) {
    let level = cols
        .level
        .map(|c| entry.field(c))
        .and_then(bestiaire_logparse::level::normalize)
        .and_then(|l| LEVELS.iter().position(|x| *x == l))
        .map_or(NO_LEVEL, |i| i as u8);
    let category = cols.category.map_or("", |c| entry.field(c));
    let correlation = cols
        .correlation
        .iter()
        .map(|&c| entry.field(c).trim())
        .find(|v| !v.is_empty())
        .or_else(|| {
            let text = entry.text();
            // Cheap test first: most events name no id.
            (text.contains("Id:") || text.contains("Id="))
                .then(|| text_correlation().captures(text))
                .flatten()
                .and_then(|c| c.get(1))
                .map(|m| m.as_str())
        });
    (level, category, correlation)
}

fn decoder(profile_id: &str) -> Result<LineDecoder, Error> {
    let profile = profile(profile_id)?;
    LineDecoder::new(&profile.parser)
        .map_err(|e| Error::new(ErrorCode::InvalidPattern).detail(format!("{e:?}")))
}

/* ── Store: documents of every tab, followed files ───────────────────────── */

type Sink = Arc<dyn Fn(LogUpdate) + Send + Sync>;

struct Held {
    owner: String,
    document: Arc<Mutex<LogDocument>>,
    /// Generation of the last query: an older one stops at its next block.
    generation: Arc<AtomicU64>,
    /// Set when the document is closed (stops the tail thread).
    closed: Arc<AtomicBool>,
}

/// Documents by id; updates of the followed files go to one sink (the Tauri emitter).
#[derive(Clone)]
pub struct LogStore {
    held: Arc<Mutex<HashMap<String, Held>>>,
    sink: Sink,
}

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // A panic in another thread must not make every later call fail.
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

fn io_error(path: &Path, e: std::io::Error) -> Error {
    let code = match e.kind() {
        std::io::ErrorKind::NotFound => ErrorCode::NotFound,
        std::io::ErrorKind::PermissionDenied => ErrorCode::PermissionDenied,
        _ => ErrorCode::Io,
    };
    Error::new(code)
        .subject(path.display().to_string())
        .detail(e)
}

impl LogStore {
    pub fn new(sink: impl Fn(LogUpdate) + Send + Sync + 'static) -> Self {
        Self {
            held: Arc::default(),
            sink: Arc::new(sink),
        }
    }

    fn insert(
        &self,
        owner: &str,
        document: LogDocument,
    ) -> (String, Arc<Mutex<LogDocument>>, Arc<AtomicBool>) {
        let id = format!("l{}", NEXT_ID.fetch_add(1, Ordering::Relaxed));
        let document = Arc::new(Mutex::new(document));
        let closed = Arc::new(AtomicBool::new(false));
        lock(&self.held).insert(
            id.clone(),
            Held {
                owner: owner.to_owned(),
                document: document.clone(),
                generation: Arc::default(),
                closed: closed.clone(),
            },
        );
        (id, document, closed)
    }

    fn get(&self, id: &str) -> Result<(Arc<Mutex<LogDocument>>, Arc<AtomicU64>), Error> {
        lock(&self.held)
            .get(id)
            .map(|h| (h.document.clone(), h.generation.clone()))
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(id))
    }

    /// A document fed with lines by the UI (an Output channel), for a main tab.
    pub fn create(&self, owner: &str, profile: Option<&str>) -> Result<LogInfo, Error> {
        let (id, document, _) = self.insert(owner, LogDocument::lines(profile)?);
        let info = lock(&document).info(&id);
        Ok(info)
    }

    /// Adds lines to a document made by [`LogStore::create`].
    pub fn append(&self, id: &str, lines: &[String]) -> Result<LogUpdate, Error> {
        let (document, _) = self.get(id)?;
        let mut document = lock(&document);
        let (from, reset) = document.append_lines(lines)?;
        Ok(document.update(id, from, reset))
    }

    /// Opens a log file: read at once (the format detected from its start unless `profile`
    /// names one), then followed until closed (appended data, truncation and rotation).
    pub fn open_file(
        &self,
        owner: &str,
        path: &Path,
        profile: Option<&str>,
    ) -> Result<LogInfo, Error> {
        let mut file = File::open(path).map_err(|e| io_error(path, e))?;
        let mut sample = Vec::new();
        (&mut file)
            .take(64 * 1024)
            .read_to_end(&mut sample)
            .map_err(|e| io_error(path, e))?;
        let mut document = LogDocument::new(false, profile, &sample)?;
        let (offset, _) = read_into(&mut document, &mut file, 0).map_err(|e| io_error(path, e))?;
        let (id, document, closed) = self.insert(owner, document);
        let info = lock(&document).info(&id);
        let sink = self.sink.clone();
        let tail_id = id.clone();
        let followed = path.to_owned();
        std::thread::Builder::new()
            .name("log-tail".into())
            .spawn(move || tail(&tail_id, &followed, document, offset, &closed, &*sink))
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
        Ok(info)
    }

    /// Applies filters; a newer query for the same document cancels this one (`cancelled`).
    pub fn query(&self, id: &str, query: LogQuery) -> Result<LogInfo, Error> {
        let (document, generation) = self.get(id)?;
        let mine = generation.fetch_add(1, Ordering::SeqCst) + 1;
        let cancelled = || generation.load(Ordering::SeqCst) != mine;
        let mut document = lock(&document);
        if cancelled() {
            return Err(Error::new(ErrorCode::Cancelled));
        }
        document.set_query(query, &cancelled)?;
        Ok(document.info(id))
    }

    pub fn rows(&self, id: &str, start: u32, count: u32) -> Result<Vec<LogRow>, Error> {
        let (document, _) = self.get(id)?;
        let rows = lock(&document).rows(start, count);
        Ok(rows)
    }

    pub fn facets(&self, id: &str) -> Result<LogFacets, Error> {
        let (document, _) = self.get(id)?;
        let facets = lock(&document).facets();
        Ok(facets)
    }

    pub fn info(&self, id: &str) -> Result<LogInfo, Error> {
        let (document, _) = self.get(id)?;
        let info = lock(&document).info(id);
        Ok(info)
    }

    /// Forgets a document (its file is no longer followed).
    pub fn close(&self, id: &str) {
        if let Some(held) = lock(&self.held).remove(id) {
            held.closed.store(true, Ordering::SeqCst);
            held.generation.fetch_add(1, Ordering::SeqCst);
        }
    }

    /// Forgets the documents of a closed main tab.
    pub fn close_owner(&self, owner: &str) {
        let ids: Vec<String> = lock(&self.held)
            .iter()
            .filter(|(_, h)| h.owner == owner)
            .map(|(id, _)| id.clone())
            .collect();
        for id in ids {
            self.close(&id);
        }
    }

    /// Forgets every document (Baku exits).
    pub fn close_all(&self) {
        let ids: Vec<String> = lock(&self.held).keys().cloned().collect();
        for id in ids {
            self.close(&id);
        }
    }
}

/// Reads `file` from `offset` to its end into the document; returns the new offset and the
/// first filtered position that changed.
fn read_into(
    document: &mut LogDocument,
    file: &mut File,
    offset: u64,
) -> std::io::Result<(u64, u32)> {
    file.seek(SeekFrom::Start(offset))?;
    let mut buffer = vec![0u8; READ_CHUNK];
    let mut offset = offset;
    let mut from = document.matched();
    loop {
        let n = file.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        from = from.min(document.append_bytes(&buffer[..n]));
        offset += n as u64;
    }
    Ok((offset, from))
}

/// Follows a file until the document is closed: appended data is decoded; a shorter file
/// (truncated, or replaced by a rotation) is read again from its start.
fn tail(
    id: &str,
    path: &Path,
    document: Arc<Mutex<LogDocument>>,
    mut offset: u64,
    closed: &AtomicBool,
    sink: &dyn Fn(LogUpdate),
) {
    while !closed.load(Ordering::SeqCst) {
        std::thread::sleep(TAIL_EVERY);
        let Ok(len) = std::fs::metadata(path).map(|m| m.len()) else {
            continue;
        };
        if len == offset {
            continue;
        }
        let Ok(mut file) = File::open(path) else {
            continue;
        };
        let mut document = lock(&document);
        if closed.load(Ordering::SeqCst) {
            return;
        }
        let reset = len < offset;
        if reset {
            let profile = document.profile.clone();
            if document.reset(&profile).is_err() {
                return;
            }
            offset = 0;
        }
        let from = match read_into(&mut document, &mut file, offset) {
            Ok((end, from)) => {
                offset = end;
                from
            }
            Err(_) => continue,
        };
        sink(document.update(id, if reset { 0 } else { from }, reset));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(text: &str) -> Vec<String> {
        text.lines().map(str::to_owned).collect()
    }

    const MEL_JSON: &str = r#"{"EventId":14,"LogLevel":"Information","Category":"Microsoft.Hosting.Lifetime","Message":"Now listening on: http://localhost:5000","State":{"Message":"Now listening on: http://localhost:5000","address":"http://localhost:5000","{OriginalFormat}":"Now listening on: {address}"}}
{"EventId":1,"LogLevel":"Information","Category":"Microsoft.AspNetCore.Hosting.Diagnostics","Message":"Request starting HTTP/1.1 GET http://localhost:5000/api/orders/42","State":{"Message":"Request starting","Method":"GET"},"Scopes":[{"Message":"SpanId:b7ad, TraceId:0af7651916cd43dd, ParentId:0000","SpanId":"b7ad","TraceId":"0af7651916cd43dd","ParentId":"0000"},{"Message":"RequestPath:/api/orders/42 RequestId:0HN1:00000001","RequestId":"0HN1:00000001","RequestPath":"/api/orders/42"}]}
{"EventId":0,"LogLevel":"Error","Category":"Contoso.Shop.Api.OrdersController","Message":"Order 42 not found","Exception":"System.InvalidOperationException: Order 42 not found\n   at Contoso.Shop.Api.OrdersController.Get(Int32 id) in /src/Contoso.Shop.Api/Controllers/OrdersController.cs:line 31","State":{"Message":"Order 42 not found","OrderId":42},"Scopes":[{"Message":"SpanId:b7ad, TraceId:0af7651916cd43dd, ParentId:0000","SpanId":"b7ad","TraceId":"0af7651916cd43dd","ParentId":"0000"}]}
{"EventId":1,"LogLevel":"Information","Category":"Microsoft.AspNetCore.Hosting.Diagnostics","Message":"Request starting HTTP/1.1 GET http://localhost:5000/health","State":{"Message":"Request starting"},"Scopes":[{"Message":"SpanId:c1, TraceId:99aa77bb66cc, ParentId:0000","SpanId":"c1","TraceId":"99aa77bb66cc","ParentId":"0000"}]}"#;

    #[test]
    fn detects_and_reads_dotnet_json_console() {
        let mut doc = LogDocument::lines(None).unwrap();
        let (_, reset) = doc.append_lines(&lines(MEL_JSON)).unwrap();
        assert!(reset, "detected as JSON after the first lines");
        assert_eq!(doc.profile(), "json");
        assert_eq!(doc.total(), 4);
        let rows = doc.rows(0, 10);
        assert_eq!(rows[0].level.as_deref(), Some("INFO"));
        assert_eq!(rows[0].category, "Microsoft.Hosting.Lifetime");
        assert_eq!(rows[0].message, "Now listening on: http://localhost:5000");
        assert!(rows[0].properties.iter().any(|p| p.name == "address"));
        let error = &rows[2];
        assert_eq!(error.level.as_deref(), Some("ERROR"));
        assert_eq!(error.message, "Order 42 not found");
        assert!(error
            .exception
            .as_deref()
            .unwrap()
            .contains("OrdersController.cs:line 31"));
        assert_eq!(error.correlation.as_deref(), Some("0af7651916cd43dd"));

        let facets = doc.facets();
        assert_eq!(facets.levels[2].count, 3);
        assert_eq!(facets.levels[4].count, 1);
        assert_eq!(
            facets.categories[0].name,
            "Microsoft.AspNetCore.Hosting.Diagnostics"
        );
        assert_eq!(facets.categories[0].count, 2);
    }

    #[test]
    fn filters_by_level_category_text_and_request() {
        let mut doc = LogDocument::lines(Some("json")).unwrap();
        doc.append_lines(&lines(MEL_JSON)).unwrap();
        let never = || false;
        let query = |q: LogQuery, doc: &mut LogDocument| {
            doc.set_query(q, &never).unwrap();
            doc.rows(0, 100)
                .into_iter()
                .map(|r| r.index)
                .collect::<Vec<_>>()
        };
        let errors = LogQuery {
            levels: vec!["ERROR".into(), "FATAL".into()],
            ..Default::default()
        };
        assert_eq!(query(errors, &mut doc), [2]);
        let aspnet = LogQuery {
            category: "microsoft.aspnetcore".into(),
            ..Default::default()
        };
        assert_eq!(query(aspnet, &mut doc), [1, 3]);
        let request = LogQuery {
            correlation: Some("0af7651916cd43dd".into()),
            ..Default::default()
        };
        assert_eq!(query(request, &mut doc), [1, 2]);
        let text = LogQuery {
            text: "HEALTH".into(),
            ..Default::default()
        };
        assert_eq!(query(text.clone(), &mut doc), [3]);
        let rows = doc.rows(0, 1);
        assert_eq!(rows[0].highlights, [[52, 58]]);
        // New lines are filtered as they come.
        let (from, _) = doc
            .append_lines(&[r#"{"LogLevel":"Warning","Category":"X","EventId":2,"Message":"health check slow"}"#.into()])
            .unwrap();
        assert_eq!(from, 1);
        assert_eq!(doc.matched(), 2);
        let unknown = LogQuery {
            correlation: Some("nope".into()),
            ..Default::default()
        };
        assert!(query(unknown, &mut doc).is_empty());
        assert!(doc.set_query(LogQuery::default(), &|| true).is_err());
    }

    #[test]
    fn reads_console_formats_with_exceptions_and_scopes() {
        let simple = "\
Building...
info: Microsoft.Hosting.Lifetime[14]
      Now listening on: http://localhost:5000
fail: Contoso.Shop.Api.OrdersController[0]
      => SpanId:b7ad, TraceId:0af7651916cd43dd, ParentId:0000 => RequestPath:/api/orders RequestId:0HN1:00000002
      Order 42 not found
      System.InvalidOperationException: Order 42 not found
         at Contoso.Shop.Api.OrdersController.Get(Int32 id) in /src/OrdersController.cs:line 31
info: Microsoft.Hosting.Lifetime[0]
      Application started.";
        let mut doc = LogDocument::lines(None).unwrap();
        doc.append_lines(&lines(simple)).unwrap();
        assert_eq!(doc.profile(), "aspnetcore");
        let rows = doc.rows(0, 10);
        let fail = rows
            .iter()
            .find(|r| r.level.as_deref() == Some("ERROR"))
            .unwrap();
        assert_eq!(fail.category, "Contoso.Shop.Api.OrdersController");
        assert_eq!(fail.message, "Order 42 not found");
        assert!(fail
            .exception
            .as_deref()
            .unwrap()
            .starts_with("System.InvalidOperationException"));
        assert_eq!(fail.correlation.as_deref(), Some("0af7651916cd43dd"));

        let serilog = "\
[09:41:02 INF] Contoso.Shop.Api.OrdersController: Reading order 42
[09:41:03 ERR] Contoso.Shop.Api.OrdersController: Order 42 not found
System.InvalidOperationException: Order 42 not found
   at Contoso.Shop.Api.OrdersController.Get(Int32 id) in /src/OrdersController.cs:line 31
[09:41:04 INF] HTTP GET /api/orders/42 responded 404 in 12.4 ms";
        let mut doc = LogDocument::lines(None).unwrap();
        doc.append_lines(&lines(serilog)).unwrap();
        assert_eq!(doc.profile(), "serilog-console");
        let rows = doc.rows(0, 10);
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[1].message, "Order 42 not found");
        assert!(rows[1].exception.as_deref().unwrap().ends_with("line 31"));
        assert_eq!(rows[2].category, "");
    }

    #[test]
    fn splits_messages_from_their_exceptions() {
        assert_eq!(split_exception("one line"), ("one line", None));
        let (message, exception) = split_exception("Boom\nSystem.Exception: x\n   at A.B()");
        assert_eq!(message, "Boom");
        assert_eq!(exception, Some("System.Exception: x\n   at A.B()"));
        let (_, js) = split_exception("Failed\nTypeError: x is undefined\n    at f (/a.js:1:2)");
        assert!(js.unwrap().starts_with("TypeError"));
        assert_eq!(split_exception("Line one\nline two").1, None);
        assert_eq!(correlation_rank("Properties:TraceId"), Some(0));
        assert_eq!(correlation_rank("traceId"), Some(0));
        assert_eq!(correlation_rank("RequestPath"), None);
    }

    #[test]
    fn follows_a_file_with_truncation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.clef");
        std::fs::write(
            &path,
            "{\"@t\":\"2026-11-03T09:41:02Z\",\"@mt\":\"Started {App}\",\"App\":\"shop\"}\n",
        )
        .unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let store = LogStore::new(move |update| {
            let _ = tx.send(update);
        });
        let info = store.open_file("tab", &path, None).unwrap();
        assert_eq!(info.profile, "json");
        assert_eq!(info.total, 1);
        let rows = store.rows(&info.id, 0, 10).unwrap();
        assert_eq!(rows[0].message, "Started shop");
        assert_eq!(rows[0].level.as_deref(), Some("INFO"));

        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(&path)
            .unwrap();
        writeln!(
            file,
            "{{\"@t\":\"2026-11-03T09:41:03Z\",\"@l\":\"Error\",\"@mt\":\"Failed\"}}"
        )
        .unwrap();
        drop(file);
        let update = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(update.total, 2);
        assert!(!update.reset);

        std::fs::write(&path, "{\"@mt\":\"Again\"}\n").unwrap();
        let update = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(update.reset);
        assert_eq!(update.total, 1);
        store.close_owner("tab");
        assert!(store.rows(&info.id, 0, 1).is_err());
    }

    #[test]
    fn detection_skips_a_banner() {
        let text = "Building...\nRestore complete\n[09:41:02 INF] Started\n[09:41:03 WRN] Slow\n[09:41:04 INF] Done\n";
        assert_eq!(detect(text.as_bytes()), "serilog-console");
        assert_eq!(detect(b"just text\nmore text\n"), "raw");
    }

    /// A file read by blocks (or followed) gives the same events as at once: multi-line
    /// events that grow in a later block keep their level.
    #[test]
    fn blocks_give_the_same_events() {
        let mut text = String::new();
        for i in 0..400 {
            let level = if i % 50 == 49 { "ERR" } else { "INF" };
            text.push_str(&format!(
                "[09:41:{:02} {level}] Contoso.Api: message {i}\n",
                i % 60
            ));
            if i % 50 == 49 {
                text.push_str("System.Exception: boom\n   at A.B() in /src/A.cs:line 3\n");
            }
        }
        for size in [7usize, 64, 1000, 100_000] {
            let mut doc = LogDocument::new(false, Some("serilog-console"), &[]).unwrap();
            for block in text.as_bytes().chunks(size) {
                doc.append_bytes(block);
            }
            let levels: Vec<u32> = doc.facets().levels.iter().map(|l| l.count).collect();
            assert_eq!(doc.total(), 400, "blocks of {size}");
            assert_eq!(levels, [0, 0, 392, 0, 8, 0, 0], "blocks of {size}");
        }
    }
}
