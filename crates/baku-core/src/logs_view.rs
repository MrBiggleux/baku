//! Views of several log sources (issue #60): files, files of followed folders, network streams
//! (`bestiaire_logingest::stream`, received by `logs_ingest`) and an Output channel, merged in
//! the order of their times, each with its own clock offset. Adapted from Loginu's `View`
//! (`crates/loginu-core/src/view.rs`, 6e6cf01): one `LogDocument` per source (its events, facts
//! and filtered positions, `logs.rs`) instead of one view over all of them, and an incremental
//! merge instead of a sorted order computed again.
//!
//! - **Order**: each source gets a key per event, its time plus the source's offset, never
//!   smaller than the previous event's key (the running maximum: an event without a time, or
//!   written late, stays after the one before it). The merged view is the kept events of every
//!   source ordered by `(key, source, position)`. New data in a source only merges again from
//!   the key of the last unchanged event of that source (a binary search in each source), so a
//!   followed file or a stream costs the size of what arrived, not of the view.
//! - **Live**: `poll` reads what was appended to the files (truncation or rotation read again),
//!   what arrived in the streams (nothing when `stream::revision` did not move) and, every
//!   [`FOLDER_EVERY`] polls, the new files of the folders. One update per poll: the UI reads
//!   again the rows from the first merged position that changed.
//! - **Trace** (`trace`): the events of the same trace id in every source, spans (OTLP: start,
//!   `duration`, `spanId`, `parentSpanId`, `kind`, `operation`, `service`) and logs apart, with
//!   their positions in the filtered view.

use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use bestiaire_logingest::folder::{scan, NamePattern};
use bestiaire_logingest::stream;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::logs::{
    io_error, read_into, LogCount, LogDocument, LogFacets, LogInfo, LogProperty, LogQuery, LogRow,
    LogUpdate, MAX_CATEGORIES, MAX_ROWS,
};
use crate::{Error, ErrorCode};

/// Polls between two scans of the followed folders (2.5 s with the default tail delay).
pub const FOLDER_EVERY: u32 = 10;
/// Sources of one view at most (a folder adds one per file, up to 200 of its newest).
pub const MAX_SOURCES: usize = 400;
/// Events of a trace at most (`LogTrace::truncated` beyond).
const MAX_TRACE_EVENTS: usize = 5_000;
/// Attributes of a span kept for its tooltip.
const MAX_SPAN_ATTRIBUTES: usize = 24;

/// What a source is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LogSourceKind {
    /// Lines of an Output channel, sent by the UI.
    Channel,
    File,
    /// A followed folder (its files become sources).
    Folder,
    /// A network stream (`stream://name`).
    Stream,
}

/// A source to add to a view.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogSourceSpec {
    pub kind: LogSourceKind,
    /// File or folder path (absolute), or stream name.
    pub path: String,
    /// Folder: file name patterns (`*.log;*.txt`, empty: every file).
    #[serde(default)]
    pub pattern: String,
    /// Folder: sub-folders too.
    #[serde(default)]
    pub recursive: bool,
    /// Profile of the kit, or nothing to detect it.
    #[serde(default)]
    pub profile: Option<String>,
    /// Clock offset of the source, in minutes (added to its times).
    #[serde(default)]
    pub offset_minutes: i32,
}

/// A source of a view, as the UI lists it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogSourceInfo {
    pub index: u16,
    pub kind: LogSourceKind,
    /// File name, folder-relative path, or stream name.
    pub name: String,
    pub path: String,
    /// Index of its folder in `LogSources::folders`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<u16>,
    pub profile: String,
    pub detected: bool,
    pub events: u32,
    pub offset_minutes: i32,
    /// The file or the stream is gone (deleted, stream forgotten): the events read stay.
    pub missing: bool,
    /// Time of its first and last events (ms UTC, offset included).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last: Option<i64>,
}

/// A followed folder of a view.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogFolderInfo {
    pub index: u16,
    pub path: String,
    pub pattern: String,
    pub recursive: bool,
    pub offset_minutes: i32,
    /// Its files read by the view.
    pub files: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LogSources {
    pub sources: Vec<LogSourceInfo>,
    pub folders: Vec<LogFolderInfo>,
}

/// A span of a trace (OpenTelemetry, or any event with a `spanId` and a `duration`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TraceSpan {
    pub source: u16,
    pub index: u32,
    /// Position in the filtered view, when the span is kept by the filters.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<u32>,
    pub span_id: String,
    pub parent_span_id: String,
    /// Message of the span: its name, SQL query or URL called.
    pub name: String,
    pub service: String,
    pub kind: String,
    pub operation: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<String>,
    /// Start (ms UTC, offset included) and duration (ms).
    pub start: i64,
    pub duration: f64,
    pub attributes: Vec<LogProperty>,
}

/// A log of a trace, at its time.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TraceLog {
    pub source: u16,
    pub index: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<u32>,
    /// Span in progress when it was written (empty when unknown).
    pub span_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ts: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<String>,
    pub message: String,
}

/// The events of one trace id.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogTrace {
    pub trace_id: String,
    pub spans: Vec<TraceSpan>,
    pub logs: Vec<TraceLog>,
    /// More events than the limit: the next ones are left out.
    pub truncated: bool,
}

/// Fields of a span shown by `TraceSpan` itself: not repeated in its attributes.
const SPAN_FIELDS: [&str; 13] = [
    "type",
    "service",
    "name",
    "kind",
    "operation",
    "duration",
    "status",
    "traceId",
    "spanId",
    "parentSpanId",
    "timestamp",
    "level",
    "message",
];

/// Where the events of a source come from.
enum Input {
    Lines,
    File {
        path: PathBuf,
        offset: u64,
    },
    Stream {
        name: String,
        generation: u64,
        offset: usize,
    },
}

struct Part {
    doc: LogDocument,
    input: Input,
    kind: LogSourceKind,
    name: String,
    folder: Option<usize>,
    offset_minutes: i32,
    /// Merge key of each event: time + offset, never below the previous event's key.
    keys: Vec<i64>,
    missing: bool,
}

impl Part {
    fn offset_ms(&self) -> i64 {
        i64::from(self.offset_minutes) * 60_000
    }

    /// Keys of the events from `first` (their predecessors are unchanged).
    fn rekey(&mut self, first: usize) {
        let first = first.min(self.keys.len());
        self.keys.truncate(first);
        let offset = self.offset_ms();
        let mut previous = self.keys.last().copied().unwrap_or(i64::MIN);
        for entry in &self.doc.entries()[first..] {
            if let Some(ts) = entry.ts {
                previous = previous.max(ts.saturating_add(offset));
            }
            self.keys.push(previous);
        }
    }

    /// Key of the event before `first` (`i64::MIN` for the first one).
    fn key_before(&self, first: usize) -> i64 {
        first
            .checked_sub(1)
            .and_then(|i| self.keys.get(i))
            .copied()
            .unwrap_or(i64::MIN)
    }

    fn key_at(&self, position: u32) -> i64 {
        let index = self.doc.kept()[position as usize] as usize;
        self.keys[index]
    }

    fn path(&self) -> String {
        match &self.input {
            Input::Lines => String::new(),
            Input::File { path, .. } => path.display().to_string(),
            Input::Stream { name, .. } => format!("{}{name}", stream::STREAM_SCHEME),
        }
    }

    /// Reads what was appended; `Some((first filtered position changed, reset))`.
    fn poll(&mut self, streams_moved: bool) -> Option<(u32, bool)> {
        match &mut self.input {
            Input::Lines => None,
            Input::File { path, offset } => {
                let Ok(len) = std::fs::metadata(&*path).map(|m| m.len()) else {
                    self.missing = true;
                    return None;
                };
                self.missing = false;
                if len == *offset {
                    return None;
                }
                let mut file = File::open(&*path).ok()?;
                let reset = len < *offset;
                if reset {
                    let profile = self.doc.profile().to_owned();
                    self.doc.reset(&profile).ok()?;
                    *offset = 0;
                }
                let (end, from) = read_into(&mut self.doc, &mut file, *offset).ok()?;
                *offset = end;
                Some((if reset { 0 } else { from }, reset))
            }
            Input::Stream {
                name,
                generation,
                offset,
            } => {
                if !streams_moved {
                    return None;
                }
                let Some(read) = stream::read(name, *generation, *offset) else {
                    self.missing = true;
                    return None;
                };
                self.missing = false;
                let reset = read.generation != *generation;
                if reset {
                    let profile = self.doc.profile().to_owned();
                    self.doc.reset(&profile).ok()?;
                    *generation = read.generation;
                }
                *offset = read.len;
                if read.data.is_empty() && !reset {
                    return None;
                }
                let from = self.doc.append_bytes(&read.data);
                Some((if reset { 0 } else { from }, reset))
            }
        }
    }
}

struct Folder {
    path: PathBuf,
    pattern_text: String,
    pattern: NamePattern,
    recursive: bool,
    profile: Option<String>,
    offset_minutes: i32,
    known: HashSet<PathBuf>,
}

/// A view: its sources, merged.
pub struct LogView {
    parts: Vec<Part>,
    folders: Vec<Folder>,
    /// Merged view (several sources): `(source, position in its filtered view)`.
    merged: Option<Vec<(u16, u32)>>,
    query: LogQuery,
    /// `stream::revision` at the last poll of the streams.
    revision: u64,
    polls: u32,
}

/// Start of a file (format detection) and the document read from it.
fn read_file(path: &Path, profile: Option<&str>) -> Result<(LogDocument, u64), Error> {
    let mut file = File::open(path).map_err(|e| io_error(path, e))?;
    let mut sample = Vec::new();
    (&mut file)
        .take(64 * 1024)
        .read_to_end(&mut sample)
        .map_err(|e| io_error(path, e))?;
    let mut document = LogDocument::new(false, profile, &sample)?;
    let (offset, _) = read_into(&mut document, &mut file, 0).map_err(|e| io_error(path, e))?;
    Ok((document, offset))
}

fn file_name(path: &Path) -> String {
    path.file_name().map_or_else(
        || path.display().to_string(),
        |n| n.to_string_lossy().into_owned(),
    )
}

impl LogView {
    fn empty() -> Self {
        Self {
            parts: Vec::new(),
            folders: Vec::new(),
            merged: None,
            query: LogQuery::default(),
            revision: u64::MAX,
            polls: 0,
        }
    }

    /// A view fed with lines (an Output channel); `profile` empty or `None`: detected.
    pub fn lines(profile: Option<&str>) -> Result<Self, Error> {
        let mut view = Self::empty();
        view.push(Part {
            doc: LogDocument::lines(profile)?,
            input: Input::Lines,
            kind: LogSourceKind::Channel,
            name: String::new(),
            folder: None,
            offset_minutes: 0,
            keys: Vec::new(),
            missing: false,
        })?;
        Ok(view)
    }

    /// A view of the sources given (at least one).
    pub fn of(specs: &[LogSourceSpec]) -> Result<Self, Error> {
        let mut view = Self::empty();
        for spec in specs {
            view.add(spec)?;
        }
        if view.parts.is_empty() && view.folders.is_empty() {
            return Err(Error::new(ErrorCode::NotFound).detail("no source"));
        }
        Ok(view)
    }

    fn push(&mut self, mut part: Part) -> Result<usize, Error> {
        if self.parts.len() >= MAX_SOURCES {
            return Err(Error::new(ErrorCode::TooLarge).detail(format!("{MAX_SOURCES} sources")));
        }
        if self.query != LogQuery::default() {
            part.doc.set_query(self.query.clone(), &|| false)?;
        }
        part.rekey(0);
        self.parts.push(part);
        Ok(self.parts.len() - 1)
    }

    /// Adds a source (a folder adds its files); the whole merged view changes.
    pub fn add(&mut self, spec: &LogSourceSpec) -> Result<(), Error> {
        let profile = spec.profile.as_deref().filter(|p| !p.is_empty());
        match spec.kind {
            LogSourceKind::Channel => {
                return Err(Error::new(ErrorCode::InvalidData).detail("a channel is not added"))
            }
            LogSourceKind::File => {
                let path = PathBuf::from(&spec.path);
                if self.parts.iter().any(|p| p.path() == spec.path) {
                    return Err(Error::new(ErrorCode::AlreadyExists).subject(&spec.path));
                }
                let (doc, offset) = read_file(&path, profile)?;
                self.push(Part {
                    doc,
                    name: file_name(&path),
                    input: Input::File { path, offset },
                    kind: LogSourceKind::File,
                    folder: None,
                    offset_minutes: spec.offset_minutes,
                    keys: Vec::new(),
                    missing: false,
                })?;
            }
            LogSourceKind::Stream => {
                let name = stream::stream_name(&spec.path)
                    .unwrap_or(&spec.path)
                    .to_owned();
                if self
                    .parts
                    .iter()
                    .any(|p| matches!(&p.input, Input::Stream { name: n, .. } if *n == name))
                {
                    return Err(Error::new(ErrorCode::AlreadyExists).subject(&name));
                }
                let read = stream::read(&name, u64::MAX, 0)
                    .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(&name))?;
                let sample = &read.data[..read.data.len().min(64 * 1024)];
                let mut doc = LogDocument::new(false, profile, sample)?;
                doc.append_bytes(&read.data);
                self.push(Part {
                    doc,
                    input: Input::Stream {
                        name: name.clone(),
                        generation: read.generation,
                        offset: read.len,
                    },
                    name,
                    kind: LogSourceKind::Stream,
                    folder: None,
                    offset_minutes: spec.offset_minutes,
                    keys: Vec::new(),
                    missing: false,
                })?;
            }
            LogSourceKind::Folder => {
                let path = PathBuf::from(&spec.path);
                if !path.is_dir() {
                    return Err(Error::new(ErrorCode::NotFound).subject(&spec.path));
                }
                self.folders.push(Folder {
                    pattern: NamePattern::new(&spec.pattern),
                    pattern_text: spec.pattern.clone(),
                    path,
                    recursive: spec.recursive,
                    profile: profile.map(str::to_owned),
                    offset_minutes: spec.offset_minutes,
                    known: HashSet::new(),
                });
                self.scan_folder(self.folders.len() - 1);
            }
        }
        self.remerge();
        Ok(())
    }

    /// Reads the files of a folder not read yet; true when some were added.
    fn scan_folder(&mut self, index: usize) -> bool {
        let folder = &self.folders[index];
        let found = scan(&folder.path, &folder.pattern, folder.recursive);
        let fresh: Vec<PathBuf> = found
            .into_iter()
            .filter(|p| !folder.known.contains(p))
            .collect();
        let mut added = false;
        for path in fresh {
            let folder = &mut self.folders[index];
            folder.known.insert(path.clone());
            let (profile, offset, root) = (
                folder.profile.clone(),
                folder.offset_minutes,
                folder.path.clone(),
            );
            // An unreadable file (locked, being written by another user) is tried again at
            // the next scan.
            let Ok((doc, end)) = read_file(&path, profile.as_deref()) else {
                self.folders[index].known.remove(&path);
                continue;
            };
            let name = path
                .strip_prefix(&root)
                .map_or_else(|_| file_name(&path), |p| p.display().to_string());
            if self
                .push(Part {
                    doc,
                    name,
                    input: Input::File { path, offset: end },
                    kind: LogSourceKind::File,
                    folder: Some(index),
                    offset_minutes: offset,
                    keys: Vec::new(),
                    missing: false,
                })
                .is_err()
            {
                break;
            }
            added = true;
        }
        added
    }

    pub fn len(&self) -> usize {
        self.parts.len()
    }

    pub fn is_empty(&self) -> bool {
        self.parts.is_empty()
    }

    /// The view has sources that the engine follows (files, folders, streams).
    pub fn followed(&self) -> bool {
        !self.folders.is_empty() || self.parts.iter().any(|p| !matches!(p.input, Input::Lines))
    }

    pub fn total(&self) -> u32 {
        self.parts.iter().map(|p| p.doc.total()).sum()
    }

    pub fn matched(&self) -> u32 {
        match &self.merged {
            Some(merged) => merged.len() as u32,
            None => self.parts.first().map_or(0, |p| p.doc.matched()),
        }
    }

    pub fn profile(&self) -> &str {
        self.parts.first().map_or("raw", |p| p.doc.profile())
    }

    pub fn info(&self, id: &str) -> LogInfo {
        let mut info = match self.parts.first() {
            Some(part) => part.doc.info(id),
            None => LogInfo {
                id: id.to_owned(),
                profile: "raw".into(),
                detected: true,
                total: 0,
                matched: 0,
                lines: 0,
                sources: 0,
            },
        };
        info.total = self.total();
        info.matched = self.matched();
        info.lines = self.parts.iter().map(|p| p.doc.line_count()).sum();
        info.sources = self.parts.len() as u32;
        info
    }

    pub fn update(&self, id: &str, from: u32, reset: bool) -> LogUpdate {
        LogUpdate {
            id: id.to_owned(),
            total: self.total(),
            matched: self.matched(),
            from,
            reset,
            profile: self.profile().to_owned(),
            sources: self.parts.len() as u32,
        }
    }

    /// Merges every source again (several sources), or drops the merged view (one).
    fn remerge(&mut self) {
        if self.parts.len() > 1 {
            self.merged = Some(Vec::new());
            self.merge_from(i64::MIN);
        } else {
            self.merged = None;
        }
    }

    /// Merges again the events from `key` on; returns the first merged position that changed.
    fn merge_from(&mut self, key: i64) -> u32 {
        let Some(mut merged) = self.merged.take() else {
            return 0;
        };
        let parts = &self.parts;
        let cut = merged.partition_point(|&(p, j)| parts[p as usize].key_at(j) < key);
        merged.truncate(cut);
        let mut heads: Vec<u32> = parts
            .iter()
            .map(|p| {
                let kept = p.doc.kept();
                kept.partition_point(|&i| p.keys[i as usize] < key) as u32
            })
            .collect();
        let mut heap: BinaryHeap<Reverse<(i64, u16, u32)>> = BinaryHeap::new();
        for (p, part) in parts.iter().enumerate() {
            let j = heads[p];
            if (j as usize) < part.doc.kept().len() {
                heap.push(Reverse((part.key_at(j), p as u16, j)));
            }
        }
        merged.reserve(
            parts
                .iter()
                .zip(&heads)
                .map(|(p, &h)| p.doc.kept().len() - h as usize)
                .sum(),
        );
        while let Some(Reverse((_, p, j))) = heap.pop() {
            merged.push((p, j));
            let part = &parts[p as usize];
            heads[p as usize] = j + 1;
            if ((j + 1) as usize) < part.doc.kept().len() {
                heap.push(Reverse((part.key_at(j + 1), p, j + 1)));
            }
        }
        self.merged = Some(merged);
        cut as u32
    }

    /// After new data in the sources `changed` (`(source, first filtered position, reset)`):
    /// keys and merged view; returns the update's `(from, reset)`.
    fn changed(&mut self, changed: &[(usize, u32, bool)]) -> Option<(u32, bool)> {
        if changed.is_empty() {
            return None;
        }
        let mut key = i64::MAX;
        for &(p, _, _) in changed {
            let part = &mut self.parts[p];
            let first = part.doc.changed();
            key = key.min(part.key_before(first));
            part.rekey(first);
        }
        if self.merged.is_some() {
            Some((self.merge_from(key), false))
        } else {
            let (_, from, reset) = changed[0];
            Some((from, reset))
        }
    }

    /// Lines of the view's channel (its first source).
    pub fn append_lines(&mut self, lines: &[String]) -> Result<(u32, bool), Error> {
        let part = self
            .parts
            .iter()
            .position(|p| matches!(p.input, Input::Lines))
            .ok_or_else(|| Error::new(ErrorCode::InvalidData).detail("no channel"))?;
        let (from, reset) = self.parts[part].doc.append_lines(lines)?;
        Ok(self
            .changed(&[(part, from, reset)])
            .unwrap_or((from, reset)))
    }

    /// Reads what arrived in the followed sources; `None` when nothing changed.
    pub fn poll(&mut self) -> Option<(u32, bool)> {
        self.polls = self.polls.wrapping_add(1);
        let mut added = false;
        if self.polls.is_multiple_of(FOLDER_EVERY) {
            for folder in 0..self.folders.len() {
                added |= self.scan_folder(folder);
            }
        }
        let revision = stream::revision();
        let moved = revision != self.revision;
        self.revision = revision;
        let changed: Vec<(usize, u32, bool)> = self
            .parts
            .par_iter_mut()
            .enumerate()
            .filter_map(|(i, p)| p.poll(moved).map(|(from, reset)| (i, from, reset)))
            .collect();
        if added {
            for &(p, _, _) in &changed {
                let first = self.parts[p].doc.changed();
                self.parts[p].rekey(first);
            }
            self.remerge();
            return Some((0, false));
        }
        self.changed(&changed)
    }

    /// Applies filters to every source; `cancelled` is checked between blocks.
    pub fn set_query(
        &mut self,
        query: LogQuery,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(), Error> {
        for part in &mut self.parts {
            part.doc.set_query(query.clone(), cancelled)?;
        }
        self.query = query;
        self.remerge();
        Ok(())
    }

    /// Source and position in it of a merged position.
    fn at(&self, position: usize) -> Option<(usize, u32)> {
        match &self.merged {
            Some(merged) => merged.get(position).map(|&(p, j)| (p as usize, j)),
            None => (position < self.matched() as usize).then_some((0, position as u32)),
        }
    }

    fn row(&self, p: usize, j: u32) -> LogRow {
        let part = &self.parts[p];
        let index = part.doc.kept()[j as usize];
        let mut row = part.doc.row(index);
        if self.parts.len() > 1 {
            row.source = Some(p as u16);
        }
        let offset = part.offset_ms();
        if offset != 0 {
            row.ts = row.ts.map(|t| t.saturating_add(offset));
        }
        row
    }

    /// Rows of the merged view from `start`.
    pub fn rows(&self, start: u32, count: u32) -> Vec<LogRow> {
        let start = start as usize;
        let end = (start + (count as usize).min(MAX_ROWS)).min(self.matched() as usize);
        (start..end)
            .filter_map(|position| self.at(position))
            .map(|(p, j)| self.row(p, j))
            .collect()
    }

    /// Position in the filtered view of an event (`None`: not kept by the filters).
    pub fn locate(&self, source: usize, index: u32) -> Option<u32> {
        let part = self.parts.get(source)?;
        let j = part.doc.kept().binary_search(&index).ok()? as u32;
        match &self.merged {
            None => Some(j),
            Some(merged) => {
                let wanted = (part.key_at(j), source as u16, j);
                merged
                    .binary_search_by(|&(p, k)| {
                        (self.parts[p as usize].key_at(k), p, k).cmp(&wanted)
                    })
                    .ok()
                    .map(|pos| pos as u32)
            }
        }
    }

    /// Levels and categories of every source, every event counted.
    pub fn facets(&self) -> LogFacets {
        if self.parts.len() == 1 {
            return self.parts[0].doc.facets();
        }
        let mut levels = [0u32; 7];
        let mut categories: HashMap<&str, u32> = HashMap::new();
        for part in &self.parts {
            for (total, count) in levels.iter_mut().zip(part.doc.level_counts()) {
                *total += count;
            }
            for (name, count) in part.doc.category_counts() {
                *categories.entry(name).or_default() += count;
            }
        }
        let names = ["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL", ""];
        let levels = names
            .iter()
            .zip(levels)
            .map(|(name, count)| LogCount {
                name: (*name).to_owned(),
                count,
            })
            .collect();
        let mut categories: Vec<LogCount> = categories
            .into_iter()
            .map(|(name, count)| LogCount {
                name: name.to_owned(),
                count,
            })
            .collect();
        categories.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.cmp(&b.name)));
        categories.truncate(MAX_CATEGORIES);
        LogFacets { levels, categories }
    }

    pub fn sources(&self) -> LogSources {
        let sources = self
            .parts
            .iter()
            .enumerate()
            .map(|(i, p)| {
                let offset = p.offset_ms();
                let entries = p.doc.entries();
                let ts = |e: Option<&bestiaire_logparse::Entry>| {
                    e.and_then(|e| e.ts).map(|t| t.saturating_add(offset))
                };
                LogSourceInfo {
                    index: i as u16,
                    kind: p.kind,
                    name: p.name.clone(),
                    path: p.path(),
                    folder: p.folder.map(|f| f as u16),
                    profile: p.doc.profile().to_owned(),
                    detected: p.doc.detected(),
                    events: p.doc.total(),
                    offset_minutes: p.offset_minutes,
                    missing: p.missing,
                    first: ts(entries.iter().find(|e| e.ts.is_some())),
                    last: ts(entries.iter().rev().find(|e| e.ts.is_some())),
                }
            })
            .collect();
        let folders = self
            .folders
            .iter()
            .enumerate()
            .map(|(i, f)| LogFolderInfo {
                index: i as u16,
                path: f.path.display().to_string(),
                pattern: f.pattern_text.clone(),
                recursive: f.recursive,
                offset_minutes: f.offset_minutes,
                files: self.parts.iter().filter(|p| p.folder == Some(i)).count() as u32,
            })
            .collect();
        LogSources { sources, folders }
    }

    /// Clock offset of a source (minutes); the merged view is computed again.
    pub fn set_offset(&mut self, source: usize, minutes: i32) -> Result<(), Error> {
        let part = self
            .parts
            .get_mut(source)
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(source.to_string()))?;
        part.offset_minutes = minutes;
        part.rekey(0);
        self.remerge();
        Ok(())
    }

    /// Clock offset of a folder and of all its files.
    pub fn set_folder_offset(&mut self, folder: usize, minutes: i32) -> Result<(), Error> {
        let entry = self
            .folders
            .get_mut(folder)
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(folder.to_string()))?;
        entry.offset_minutes = minutes;
        for part in self.parts.iter_mut().filter(|p| p.folder == Some(folder)) {
            part.offset_minutes = minutes;
            part.rekey(0);
        }
        self.remerge();
        Ok(())
    }

    /// Removes a source (not the last one).
    pub fn remove(&mut self, source: usize) -> Result<(), Error> {
        if source >= self.parts.len() || self.parts.len() == 1 {
            return Err(Error::new(ErrorCode::InvalidData).subject(source.to_string()));
        }
        let part = self.parts.remove(source);
        if let (Some(folder), Input::File { path, .. }) = (part.folder, &part.input) {
            // Not read again by the next scan.
            self.folders[folder].known.insert(path.clone());
        }
        self.remerge();
        Ok(())
    }

    /// Stops following a folder and removes its files (not when they are the only sources).
    pub fn remove_folder(&mut self, folder: usize) -> Result<(), Error> {
        if folder >= self.folders.len() {
            return Err(Error::new(ErrorCode::NotFound).subject(folder.to_string()));
        }
        if self.parts.iter().all(|p| p.folder == Some(folder)) && self.folders.len() == 1 {
            return Err(Error::new(ErrorCode::InvalidData).subject(folder.to_string()));
        }
        self.folders.remove(folder);
        self.parts.retain(|p| p.folder != Some(folder));
        for part in &mut self.parts {
            if let Some(f) = part.folder.as_mut().filter(|f| **f > folder) {
                *f -= 1;
            }
        }
        self.remerge();
        Ok(())
    }

    /// The trace of an event: the events of its trace id (or other correlation id) in every
    /// source; `None` when it has none.
    pub fn trace(&self, source: usize, index: u32) -> Option<LogTrace> {
        let trace_id = self
            .parts
            .get(source)?
            .doc
            .correlation_of(index as usize)?
            .to_owned();
        let mut trace = LogTrace {
            trace_id: trace_id.clone(),
            spans: Vec::new(),
            logs: Vec::new(),
            truncated: false,
        };
        let mut count = 0;
        for (p, part) in self.parts.iter().enumerate() {
            let doc = &part.doc;
            let col = |name: &str| doc.column_index(name);
            let [span_id, parent, duration, service, kind, operation, status, name] = [
                "spanId",
                "parentSpanId",
                "duration",
                "service",
                "kind",
                "operation",
                "status",
                "name",
            ]
            .map(col);
            let offset = part.offset_ms();
            for i in doc.correlated(&trace_id) {
                if count >= MAX_TRACE_EVENTS {
                    trace.truncated = true;
                    break;
                }
                count += 1;
                let entry = &doc.entries()[i as usize];
                let text = |c: Option<usize>| {
                    c.map_or(String::new(), |c| entry.field(c).trim().to_owned())
                };
                let ts = entry.ts.map(|t| t.saturating_add(offset));
                let span = text(span_id);
                let ms = text(duration).parse::<f64>().ok();
                let position = self.locate(p, i);
                let level = doc.level_of(i as usize).map(str::to_owned);
                match (ts, ms) {
                    (Some(start), Some(duration)) if !span.is_empty() => {
                        let row = doc.row(i);
                        let attributes = row
                            .properties
                            .into_iter()
                            .filter(|a| !SPAN_FIELDS.contains(&a.name.as_str()))
                            .take(MAX_SPAN_ATTRIBUTES)
                            .collect();
                        let message = doc.message_of(i as usize).trim();
                        trace.spans.push(TraceSpan {
                            source: p as u16,
                            index: i,
                            position,
                            span_id: span,
                            parent_span_id: text(parent),
                            name: if message.is_empty() {
                                text(name)
                            } else {
                                message.chars().take(500).collect()
                            },
                            service: text(service),
                            kind: text(kind),
                            operation: text(operation),
                            status: text(status),
                            level,
                            start,
                            duration,
                            attributes,
                        });
                    }
                    _ => trace.logs.push(TraceLog {
                        source: p as u16,
                        index: i,
                        position,
                        span_id: span,
                        ts,
                        level,
                        message: doc.message_of(i as usize).chars().take(300).collect(),
                    }),
                }
            }
        }
        trace.spans.sort_by(|a, b| {
            a.start
                .cmp(&b.start)
                .then(b.duration.total_cmp(&a.duration))
        });
        trace.logs.sort_by_key(|l| l.ts);
        Some(trace)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn clef(ts: &str, message: &str) -> String {
        format!("{{\"@t\":\"{ts}\",\"@mt\":\"{message}\"}}\n")
    }

    fn messages(view: &LogView) -> Vec<String> {
        view.rows(0, 1000).into_iter().map(|r| r.message).collect()
    }

    fn file(kind: LogSourceKind, path: &Path) -> LogSourceSpec {
        LogSourceSpec {
            kind,
            path: path.display().to_string(),
            pattern: String::new(),
            recursive: false,
            profile: None,
            offset_minutes: 0,
        }
    }

    #[test]
    fn merges_sources_by_time_with_offsets() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (dir.path().join("a.clef"), dir.path().join("b.clef"));
        std::fs::write(
            &a,
            clef("2026-11-03T09:00:00Z", "a1") + &clef("2026-11-03T09:00:02Z", "a2"),
        )
        .unwrap();
        std::fs::write(
            &b,
            clef("2026-11-03T09:00:01Z", "b1") + &clef("2026-11-03T09:00:03Z", "b2"),
        )
        .unwrap();
        let mut view =
            LogView::of(&[file(LogSourceKind::File, &a), file(LogSourceKind::File, &b)]).unwrap();
        assert_eq!(messages(&view), ["a1", "b1", "a2", "b2"]);
        assert_eq!(view.rows(1, 1)[0].source, Some(1));
        assert_eq!(view.locate(0, 1), Some(2));

        // b's clock is two minutes late: shifted by -2 min… it comes first.
        view.set_offset(1, -2).unwrap();
        assert_eq!(messages(&view), ["b1", "b2", "a1", "a2"]);
        assert_eq!(view.sources().sources[1].offset_minutes, -2);
        view.set_offset(1, 0).unwrap();

        // Live: appended events are merged from the last unchanged key only.
        let mut out = std::fs::OpenOptions::new().append(true).open(&a).unwrap();
        out.write_all(clef("2026-11-03T09:00:04Z", "a3").as_bytes())
            .unwrap();
        drop(out);
        let (from, reset) = view.poll().unwrap();
        assert!(!reset);
        assert_eq!(from, 2, "a2 and after");
        assert_eq!(messages(&view), ["a1", "b1", "a2", "b2", "a3"]);
        assert_eq!(view.poll(), None);

        // Filters apply to every source.
        view.set_query(
            LogQuery {
                text: "b2".into(),
                ..Default::default()
            },
            &|| false,
        )
        .unwrap();
        assert_eq!(messages(&view), ["b2"]);
        assert_eq!(view.locate(0, 0), None);
        view.remove(0).unwrap();
        assert_eq!(messages(&view), ["b2"]);
    }

    #[test]
    fn follows_a_folder_and_a_stream() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("one.log"),
            clef("2026-11-03T09:00:00Z", "one"),
        )
        .unwrap();
        std::fs::write(dir.path().join("skip.txt"), "x\n").unwrap();
        let name = "test-view-stream";
        stream::append(
            name,
            bestiaire_logparse::FormatKind::Json,
            "http",
            "127.0.0.1",
            clef("2026-11-03T09:00:01Z", "net").as_bytes(),
            1,
        );
        let mut folder = file(LogSourceKind::Folder, dir.path());
        folder.pattern = "*.log".into();
        let mut view = LogView::of(&[
            folder,
            LogSourceSpec {
                kind: LogSourceKind::Stream,
                path: format!("stream://{name}"),
                pattern: String::new(),
                recursive: false,
                profile: None,
                offset_minutes: 0,
            },
        ])
        .unwrap();
        assert_eq!(messages(&view), ["one", "net"]);
        assert_eq!(view.sources().folders[0].files, 1);

        stream::append(
            name,
            bestiaire_logparse::FormatKind::Json,
            "http",
            "127.0.0.1",
            clef("2026-11-03T09:00:05Z", "net2").as_bytes(),
            1,
        );
        std::fs::write(
            dir.path().join("two.log"),
            clef("2026-11-03T09:00:03Z", "two"),
        )
        .unwrap();
        let mut seen = false;
        for _ in 0..FOLDER_EVERY {
            seen |= view.poll().is_some();
        }
        assert!(seen);
        assert_eq!(messages(&view), ["one", "net", "two", "net2"]);
        assert_eq!(view.sources().folders[0].files, 2);
        stream::remove(name);
        view.poll();
        assert!(view.sources().sources.iter().any(|s| s.missing));
    }

    #[test]
    fn builds_a_trace_from_spans_and_logs() {
        let name = "test-view-otel";
        let lines = [
            r#"{"timestamp":1792395662000,"level":"INFO","message":"GET /orders","type":"span","service":"shop","name":"GET /orders","kind":"server","operation":"http","duration":42.5,"status":"","traceId":"t1","spanId":"s1"}"#,
            r#"{"timestamp":1792395662010,"level":"INFO","message":"SELECT 1","type":"span","service":"shop","name":"query","kind":"client","operation":"db","duration":3.25,"status":"","traceId":"t1","spanId":"s2","parentSpanId":"s1","db.system":"mssql"}"#,
            r#"{"timestamp":1792395662012,"level":"WARN","message":"Slow order","traceId":"t1","spanId":"s1"}"#,
            r#"{"timestamp":1792395663000,"level":"INFO","message":"other","traceId":"t2","spanId":"x"}"#,
        ];
        let mut data = String::new();
        for line in lines {
            data.push_str(line);
            data.push('\n');
        }
        stream::append(
            name,
            bestiaire_logparse::FormatKind::Json,
            "otlp",
            "127.0.0.1",
            data.as_bytes(),
            4,
        );
        let view = LogView::of(&[LogSourceSpec {
            kind: LogSourceKind::Stream,
            path: name.into(),
            pattern: String::new(),
            recursive: false,
            profile: Some("json".into()),
            offset_minutes: 0,
        }])
        .unwrap();
        let trace = view.trace(0, 1).unwrap();
        assert_eq!(trace.trace_id, "t1");
        assert_eq!(trace.spans.len(), 2);
        assert_eq!(trace.spans[0].span_id, "s1");
        assert_eq!(trace.spans[1].parent_span_id, "s1");
        assert_eq!(trace.spans[1].operation, "db");
        assert_eq!(trace.spans[1].name, "SELECT 1");
        assert!(trace.spans[1]
            .attributes
            .iter()
            .any(|a| a.name == "db.system"));
        assert_eq!(trace.logs.len(), 1);
        assert_eq!(trace.logs[0].level.as_deref(), Some("WARN"));
        assert_eq!(trace.logs[0].position, Some(2));
        stream::remove(name);
    }
}
