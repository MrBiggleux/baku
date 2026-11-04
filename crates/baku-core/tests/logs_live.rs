//! Live refresh under load (issue #60): 10 000 lines per second written to a followed file, to
//! a network stream and to an Output channel, merged in one view, for `BAKU_LIVE_SECONDS`
//! seconds (2 by default, 10 for the measure of docs/performance.md):
//!
//! ```bash
//! BAKU_LIVE_SECONDS=10 cargo test --release -p baku-core --test logs_live -- --nocapture
//! ```
//!
//! Checks that every line arrives, that updates come in batches (one per follower tick, not one
//! per line) and that the view catches up within a second of the last write.

use std::io::Write;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::logs::{LogStore, LogUpdate, TAIL_EVERY};
use baku_core::logs_view::{LogSourceKind, LogSourceSpec};
use bestiaire_logingest::stream;
use bestiaire_logparse::FormatKind;

const PER_SECOND: usize = 10_000;
/// Writes per second (each one a batch of `PER_SECOND / TICKS` lines).
const TICKS: usize = 100;

fn line(source: &str, i: usize) -> String {
    format!(
        "{{\"@t\":\"2026-11-03T09:{:02}:{:02}.{:03}Z\",\"@l\":\"{}\",\"@mt\":\"{source} event {i}\",\"TraceId\":\"{:032x}\"}}\n",
        (i / 60_000) % 60,
        (i / 1_000) % 60,
        i % 1_000,
        if i.is_multiple_of(97) { "Error" } else { "Information" },
        i / 10
    )
}

fn spec(kind: LogSourceKind, path: String) -> LogSourceSpec {
    LogSourceSpec {
        kind,
        path,
        pattern: String::new(),
        recursive: false,
        profile: Some("json".into()),
        offset_minutes: 0,
    }
}

#[test]
fn ten_thousand_lines_per_second_stay_live() {
    let seconds: usize = std::env::var("BAKU_LIVE_SECONDS")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(2);
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("live.clef");
    let name = "test-live-stream";
    std::fs::write(&path, line("file", 0)).unwrap();
    stream::set_max_bytes(1 << 30);
    stream::append(
        name,
        FormatKind::Json,
        "http",
        "127.0.0.1",
        line("net", 0).as_bytes(),
        1,
    );

    let updates: Arc<Mutex<Vec<(Instant, LogUpdate)>>> = Arc::default();
    let sink = updates.clone();
    let store = LogStore::new(move |update| sink.lock().unwrap().push((Instant::now(), update)));
    let merged = store
        .open(
            "load",
            &[
                spec(LogSourceKind::File, path.display().to_string()),
                spec(LogSourceKind::Stream, name.into()),
            ],
        )
        .unwrap();
    let channel = store.create("load", Some("json")).unwrap();

    // Writers: the file and the stream get 10 000 lines per second each, the channel too (as
    // the Output panel sends them, one batch per write).
    let per_tick = PER_SECOND / TICKS;
    let total = seconds * PER_SECOND;
    let start = Instant::now();
    let mut file = std::fs::OpenOptions::new()
        .append(true)
        .open(&path)
        .unwrap();
    let mut append_times = Vec::new();
    for tick in 0..seconds * TICKS {
        let first = 1 + tick * per_tick;
        let mut file_text = String::new();
        let mut net_text = String::new();
        let mut lines = Vec::with_capacity(per_tick);
        for i in first..first + per_tick {
            file_text.push_str(&line("file", i));
            net_text.push_str(&line("net", i));
            lines.push(line("out", i).trim_end().to_owned());
        }
        file.write_all(file_text.as_bytes()).unwrap();
        file.flush().unwrap();
        stream::append(
            name,
            FormatKind::Json,
            "http",
            "127.0.0.1",
            net_text.as_bytes(),
            per_tick as u64,
        );
        let appended = Instant::now();
        store.append(&channel.id, &lines).unwrap();
        append_times.push(appended.elapsed());
        let due = start + Duration::from_secs_f64((tick + 1) as f64 / TICKS as f64);
        if let Some(wait) = due.checked_duration_since(Instant::now()) {
            std::thread::sleep(wait);
        }
    }
    let written = Instant::now();
    let expected = 2 * (total + 1) as u32;

    // The view catches up.
    let caught = loop {
        let info = store.info(&merged.id).unwrap();
        if info.total == expected {
            break Instant::now();
        }
        assert!(
            written.elapsed() < Duration::from_secs(10),
            "{} of {expected} events after 10 s",
            info.total
        );
        std::thread::sleep(Duration::from_millis(5));
    };
    let lag = caught - written;
    let elapsed = written - start;

    let updates = updates.lock().unwrap();
    let mine: Vec<&(Instant, LogUpdate)> =
        updates.iter().filter(|(_, u)| u.id == merged.id).collect();
    let gaps: Vec<Duration> = mine.windows(2).map(|w| w[1].0 - w[0].0).collect();
    let max_gap = gaps.iter().max().copied().unwrap_or_default();
    let per_update = expected as usize / mine.len().max(1);
    // Rows the table reads after an update: the last block of 200.
    let reading = Instant::now();
    let rows = store.rows(&merged.id, expected - 200, 200).unwrap();
    let read = reading.elapsed();
    assert_eq!(rows.len(), 200);
    let positions_ok = mine.iter().all(|(_, u)| u.from <= u.matched);
    append_times.sort();
    let p95 = append_times[append_times.len() * 95 / 100];
    assert_eq!(store.info(&channel.id).unwrap().total as usize, total);

    println!("| writing ({seconds} s at 10 000 lines/s per source) | {elapsed:.2?} |");
    println!(
        "| merged view (file + stream): {} updates, {per_update} events each on average | max gap {max_gap:.0?} |",
        mine.len()
    );
    println!("| last write → view complete | {lag:.0?} |");
    println!("| last block of 200 rows | {read:.2?} |");
    println!("| channel batch of {per_tick} lines (p95) | {p95:.2?} |");

    assert!(positions_ok);
    // Batched: about one update per follower tick, never one per line.
    let ticks = elapsed.as_millis() / TAIL_EVERY.as_millis() + 4;
    assert!(
        mine.len() as u128 <= ticks,
        "{} updates for {ticks} ticks",
        mine.len()
    );
    assert!(lag < Duration::from_secs(1), "{lag:?}");
    store.close_all();
    stream::remove(name);
}
