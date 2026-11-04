//! Performance of the structured logs (issue #57). Generates a log file of N events (default
//! 1 000 000) in a temporary folder, in the console JSON format of ASP.NET Core (scopes with a
//! `TraceId`, one exception every 500 events) or in Serilog's console format (`--serilog`: text
//! with multi-line exceptions), or reads the file given, then times: opening (read, detection,
//! decoding, facts of each event), filters (level, category, text, request), clearing them, and
//! reading rows as the virtualised table does while scrolling (blocks of 200).
//!
//! ```bash
//! cargo run --release -p baku-core --example logs                    # 1 000 000 JSON events
//! cargo run --release -p baku-core --example logs -- 1000000 --serilog
//! cargo run --release -p baku-core --example logs -- path/to/app.log
//! ```

use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use baku_core::logs::{LogQuery, LogStore};

const CATEGORIES: [&str; 6] = [
    "Microsoft.AspNetCore.Hosting.Diagnostics",
    "Microsoft.AspNetCore.Routing.EndpointMiddleware",
    "Microsoft.EntityFrameworkCore.Database.Command",
    "Contoso.Shop.Api.Controllers.OrdersController",
    "Contoso.Shop.Api.Services.PaymentService",
    "System.Net.Http.HttpClient.Default.LogicalHandler",
];

fn generate(path: &Path, count: usize, serilog: bool) -> u64 {
    let mut out = BufWriter::new(std::fs::File::create(path).unwrap());
    for i in 0..count {
        let category = CATEGORIES[i % CATEGORIES.len()];
        let trace = format!("{:032x}", i / 8);
        let failed = i % 500 == 499;
        let (level, mel) = match (failed, i % 50) {
            (true, _) => ("ERR", "Error"),
            (_, 7) => ("WRN", "Warning"),
            (_, 3) => ("DBG", "Debug"),
            _ => ("INF", "Information"),
        };
        let message = if failed {
            format!("Order {i} could not be paid")
        } else {
            format!(
                "Request {i} handled in {} ms for customer {}",
                i % 997,
                i % 13
            )
        };
        if serilog {
            let seconds = i / 100;
            writeln!(
                out,
                "[{:02}:{:02}:{:02} {level}] {category}: {message} (TraceId: {trace})",
                (seconds / 3600) % 24,
                (seconds / 60) % 60,
                seconds % 60
            )
            .unwrap();
            if failed {
                writeln!(out, "System.InvalidOperationException: Payment refused").unwrap();
                writeln!(out, "   at Contoso.Shop.Api.Services.PaymentService.Pay(Order order) in /src/Contoso.Shop.Api/Services/PaymentService.cs:line 42").unwrap();
                writeln!(out, "   at Contoso.Shop.Api.Controllers.OrdersController.Create(CreateOrderRequest request) in /src/Contoso.Shop.Api/Controllers/OrdersController.cs:line 31").unwrap();
            }
        } else {
            let exception = if failed {
                r#","Exception":"System.InvalidOperationException: Payment refused\n   at Contoso.Shop.Api.Services.PaymentService.Pay(Order order) in /src/Contoso.Shop.Api/Services/PaymentService.cs:line 42""#
            } else {
                ""
            };
            writeln!(
                out,
                r#"{{"Timestamp":"2026-11-03 09:{:02}:{:02}.{:03}","EventId":{},"LogLevel":"{mel}","Category":"{category}","Message":"{message}"{exception},"State":{{"Message":"{message}","OrderId":{i}}},"Scopes":[{{"Message":"SpanId:{:016x}, TraceId:{trace}","SpanId":"{:016x}","TraceId":"{trace}"}},{{"Message":"RequestPath:/api/orders RequestId:0HN{:08X}","RequestId":"0HN{:08X}","RequestPath":"/api/orders"}}]}}"#,
                (i / 60_000) % 60,
                (i / 1_000) % 60,
                i % 1_000,
                i % 30,
                i,
                i,
                i / 8,
                i / 8
            )
            .unwrap();
        }
    }
    out.flush().unwrap();
    std::fs::metadata(path).unwrap().len()
}

fn ms(d: Duration) -> String {
    format!("{:.1} ms", d.as_secs_f64() * 1000.0)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let serilog = args.iter().any(|a| a == "--serilog");
    let positional = args.iter().find(|a| !a.starts_with("--"));
    let temp = tempfile::tempdir().unwrap();
    let path = match positional.map(|a| (a, a.parse::<usize>())) {
        Some((path, Err(_))) => PathBuf::from(path),
        Some((_, Ok(count))) => {
            let path = temp.path().join("app.log");
            generate(&path, count, serilog);
            path
        }
        None => {
            let path = temp.path().join("app.log");
            generate(&path, 1_000_000, serilog);
            path
        }
    };
    let size = std::fs::metadata(&path).unwrap().len();
    println!("{} ({:.1} MB)", path.display(), size as f64 / 1_048_576.0);

    let store = LogStore::new(|_| {});
    let start = Instant::now();
    let info = store.open_file("bench", &path, None).unwrap();
    let open = start.elapsed();
    println!(
        "| open (read, decode, facts) | {} events, {} lines, profile {} | {} |",
        info.total,
        info.lines,
        info.profile,
        ms(open)
    );

    let facets = store.facets(&info.id).unwrap();
    let trace = store
        .rows(&info.id, info.total / 2, 1)
        .unwrap()
        .first()
        .and_then(|r| r.correlation.clone());
    let cases: Vec<(&str, LogQuery)> = vec![
        (
            "level: errors",
            LogQuery {
                levels: vec!["ERROR".into(), "FATAL".into()],
                ..Default::default()
            },
        ),
        (
            "level: warnings and errors",
            LogQuery {
                levels: vec!["WARN".into(), "ERROR".into(), "FATAL".into()],
                ..Default::default()
            },
        ),
        (
            "category prefix",
            LogQuery {
                category: "Contoso.Shop".into(),
                ..Default::default()
            },
        ),
        (
            "text, common (`customer 7`)",
            LogQuery {
                text: "customer 7".into(),
                ..Default::default()
            },
        ),
        (
            "text, rare (`Payment refused`)",
            LogQuery {
                text: "Payment refused".into(),
                ..Default::default()
            },
        ),
        (
            "text, no match",
            LogQuery {
                text: "no such text anywhere".into(),
                ..Default::default()
            },
        ),
        (
            "only this request",
            LogQuery {
                correlation: trace,
                ..Default::default()
            },
        ),
        ("no filter", LogQuery::default()),
    ];
    for (name, query) in cases {
        let mut best = Duration::MAX;
        let mut matched = 0;
        for _ in 0..3 {
            let start = Instant::now();
            matched = store.query(&info.id, query.clone()).unwrap().matched;
            best = best.min(start.elapsed());
        }
        println!("| {name} | {matched} kept | {} |", ms(best));
    }

    // Scrolling: blocks of 200 rows at positions spread over the whole view.
    let total = store.info(&info.id).unwrap().matched;
    let blocks = 500u32;
    let start = Instant::now();
    for k in 0..blocks {
        let position = (u64::from(k) * 7_919 * 200 % u64::from(total.max(1))) as u32;
        let rows = store.rows(&info.id, position, 200).unwrap();
        assert!(!rows.is_empty());
    }
    let per_block = start.elapsed() / blocks;
    println!(
        "| rows: one block of 200 (scroll) | {blocks} blocks | {} |",
        ms(per_block)
    );
    println!(
        "categories: {}, levels: {}",
        facets.categories.len(),
        facets
            .levels
            .iter()
            .map(|l| format!(
                "{}={}",
                if l.name.is_empty() { "-" } else { &l.name },
                l.count
            ))
            .collect::<Vec<_>>()
            .join(" ")
    );

    // Stream: an Output channel sends its lines in batches of 2 000 (one engine batch).
    let text = std::fs::read_to_string(&path).unwrap();
    let lines: Vec<String> = text.lines().take(200_000).map(str::to_owned).collect();
    let stream = store.create("bench", None).unwrap();
    let start = Instant::now();
    for batch in lines.chunks(2_000) {
        store.append(&stream.id, batch).unwrap();
    }
    let streamed = start.elapsed();
    println!(
        "| stream: {} lines in batches of 2 000 | {} per batch | {} |",
        lines.len(),
        ms(streamed / (lines.len() as u32 / 2_000).max(1)),
        ms(streamed)
    );
    store.close_all();
}
