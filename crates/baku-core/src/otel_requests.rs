//! Requests of an application traced by OpenTelemetry's automatic instrumentation (ADR 0012,
//! the profiler's "Requests" view for .NET Framework, where EventPipe does not exist): Baku
//! starts the application with the instrumentation's CLR profiler ([`instrumentation_env`]),
//! which exports its spans and logs over OTLP to Baku's loopback reception
//! (`logs_ingest::Ingest::trace_port`); the kit turns them into JSON lines of the stream
//! `otel-<service>`, and [`Requests`] assembles them into the requests the view shows (the shape
//! of the diagnostics host's, `Requests.cs`):
//!
//! - a request is a `server` span; its calls are the spans below it (by `parentSpanId`, in the
//!   same trace): `db` spans are its SQL (the outermost of nested ones: EF Core's span holds the
//!   ADO.NET one of the same command), `client` HTTP spans its outgoing calls;
//! - an exception recorded on any of them is one of its exceptions (unhandled on the request
//!   itself), and the logs of their spans are its logs.
//!
//! Spans end before their parent and are exported in that order, so a request is assembled
//! when its own span arrives. Checked against a real application run under the instrumentation
//! (`tests/otel_requests.rs`).

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::Path;

use serde_json::{json, Value};

/// CLSID of the instrumentation's CLR profiler.
pub const PROFILER_CLSID: &str = "{918728DD-259F-4A6A-AC2B-B85E1B658318}";

/// Name of the tool in `tools.json`.
pub const TOOL: &str = "otel-dotnet-auto";

/// Spans and logs kept to assemble requests (the oldest forgotten beyond).
const MAX_EVENTS: usize = 20_000;

/// Calls kept per request, by kind (as the diagnostics host keeps).
const MAX_PER_KIND: usize = 300;

/// The environment of a program traced by the instrumentation (`home`: its folder), exporting
/// to `http://127.0.0.1:<port>` as `service`; its own logs go to `logs`. Both runtimes are set:
/// the .NET Framework's profiler (`COR_*`, Windows) and .NET's (`CORECLR_*` and the startup
/// hook), as the instrumentation's `instrument.sh` does.
pub fn instrumentation_env(
    home: &Path,
    port: u16,
    service: &str,
    logs: &Path,
) -> Vec<(String, String)> {
    let path = |relative: &str| home.join(relative).display().to_string();
    let mut env = vec![
        (
            "OTEL_DOTNET_AUTO_HOME".to_owned(),
            home.display().to_string(),
        ),
        ("OTEL_SERVICE_NAME".to_owned(), service.to_owned()),
        (
            "OTEL_EXPORTER_OTLP_ENDPOINT".to_owned(),
            format!("http://127.0.0.1:{port}"),
        ),
        (
            "OTEL_EXPORTER_OTLP_PROTOCOL".to_owned(),
            "http/protobuf".to_owned(),
        ),
        ("OTEL_METRICS_EXPORTER".to_owned(), "none".to_owned()),
        // Spans and logs within half a second of their end (5 s by default).
        ("OTEL_BSP_SCHEDULE_DELAY".to_owned(), "500".to_owned()),
        ("OTEL_BLRP_SCHEDULE_DELAY".to_owned(), "500".to_owned()),
        // SqlClient of the .NET Framework gives the text of plain commands only so.
        (
            "OTEL_DOTNET_AUTO_SQLCLIENT_NETFX_ILREWRITE_ENABLED".to_owned(),
            "true".to_owned(),
        ),
        (
            "OTEL_DOTNET_AUTO_LOGS_INCLUDE_FORMATTED_MESSAGE".to_owned(),
            "true".to_owned(),
        ),
        (
            "OTEL_DOTNET_AUTO_LOG_DIRECTORY".to_owned(),
            logs.display().to_string(),
        ),
        ("CORECLR_ENABLE_PROFILING".to_owned(), "1".to_owned()),
        ("CORECLR_PROFILER".to_owned(), PROFILER_CLSID.to_owned()),
        (
            "DOTNET_STARTUP_HOOKS".to_owned(),
            path("net/OpenTelemetry.AutoInstrumentation.StartupHook.dll"),
        ),
    ];
    if cfg!(windows) {
        let native = "OpenTelemetry.AutoInstrumentation.Native.dll";
        let x64 = path(&format!("win-x64/{native}"));
        let x86 = path(&format!("win-x86/{native}"));
        env.extend([
            ("COR_ENABLE_PROFILING".to_owned(), "1".to_owned()),
            ("COR_PROFILER".to_owned(), PROFILER_CLSID.to_owned()),
            ("COR_PROFILER_PATH_64".to_owned(), x64.clone()),
            ("COR_PROFILER_PATH_32".to_owned(), x86.clone()),
            ("CORECLR_PROFILER_PATH_64".to_owned(), x64),
            ("CORECLR_PROFILER_PATH_32".to_owned(), x86),
        ]);
    } else {
        let (folder, suffix) = match (std::env::consts::OS, std::env::consts::ARCH) {
            ("macos", "aarch64") => ("osx-arm64", "dylib"),
            ("macos", _) => ("osx-x64", "dylib"),
            (_, "aarch64") => ("linux-arm64", "so"),
            _ => ("linux-x64", "so"),
        };
        env.push((
            "CORECLR_PROFILER_PATH".to_owned(),
            path(&format!(
                "{folder}/OpenTelemetry.AutoInstrumentation.Native.{suffix}"
            )),
        ));
    }
    env
}

/// The stream the kit fills with a service's spans and logs.
pub fn stream_of(service: &str) -> String {
    bestiaire_logingest::stream::sanitize_name(&format!("otel-{service}"))
}

/// The requests of a service, assembled from its stream as it grows.
pub struct Requests {
    stream: String,
    generation: u64,
    offset: usize,
    /// Bytes of an unfinished line.
    partial: Vec<u8>,
    events: VecDeque<Value>,
    done: HashSet<String>,
    next: u64,
}

impl Requests {
    pub fn new(service: &str) -> Self {
        Self {
            stream: stream_of(service),
            generation: 0,
            offset: 0,
            partial: Vec::new(),
            events: VecDeque::new(),
            done: HashSet::new(),
            next: 1,
        }
    }

    /// The requests finished since the last call (each with its `seq`).
    pub fn poll(&mut self) -> Vec<Value> {
        if let Some(read) =
            bestiaire_logingest::stream::read(&self.stream, self.generation, self.offset)
        {
            if read.generation != self.generation {
                self.partial.clear();
            }
            self.generation = read.generation;
            self.offset = read.len;
            self.feed(&read.data);
        }
        assemble(&self.events, &mut self.done, &mut self.next)
    }

    /// Adds JSON lines (a last line without its end kept for the next data).
    pub fn feed(&mut self, data: &[u8]) {
        self.partial.extend_from_slice(data);
        let complete = match self.partial.iter().rposition(|b| *b == b'\n') {
            Some(end) => self.partial.drain(..=end).collect::<Vec<u8>>(),
            None => return,
        };
        for line in complete.split(|b| *b == b'\n') {
            if let Ok(value) = serde_json::from_slice::<Value>(line) {
                self.events.push_back(value);
            }
        }
        while self.events.len() > MAX_EVENTS {
            self.events.pop_front();
        }
    }
}

fn text<'a>(event: &'a Value, keys: &[&str]) -> Option<&'a str> {
    keys.iter()
        .find_map(|key| event.get(*key).and_then(Value::as_str))
        .filter(|t| !t.is_empty())
}

fn number(event: &Value, keys: &[&str]) -> Option<f64> {
    keys.iter().find_map(|key| {
        let value = event.get(*key)?;
        value
            .as_f64()
            .or_else(|| value.as_str().and_then(|s| s.parse().ok()))
    })
}

/// `System.FormatException: message` (or a stack trace, its first line) → type, message.
fn exception_of(text: &str) -> (String, String) {
    let first = text.lines().next().unwrap_or_default().trim();
    match first.split_once(": ") {
        Some((kind, message)) if !kind.contains(' ') => (kind.to_owned(), message.to_owned()),
        _ => (String::new(), first.to_owned()),
    }
}

/// `Microsoft.Extensions.Logging` levels: 0 trace … 5 critical.
fn level_of(level: &str) -> u8 {
    match level.to_ascii_uppercase().as_str() {
        "TRACE" | "VERBOSE" => 0,
        "DEBUG" => 1,
        "WARN" | "WARNING" => 3,
        "ERROR" => 4,
        "FATAL" | "CRITICAL" => 5,
        _ => 2,
    }
}

fn is_span(event: &Value) -> bool {
    event.get("type").and_then(Value::as_str) == Some("span")
}

fn push<T>(list: &mut Vec<T>, dropped: &mut usize, item: T) {
    if list.len() < MAX_PER_KIND {
        list.push(item);
    } else {
        *dropped += 1;
    }
}

/// The requests of `events` not yet in `done`, numbered from `next`.
pub fn assemble(
    events: &VecDeque<Value>,
    done: &mut HashSet<String>,
    next: &mut u64,
) -> Vec<Value> {
    // Spans by id, and the children of each span.
    let mut spans: HashMap<&str, &Value> = HashMap::new();
    let mut children: HashMap<&str, Vec<&str>> = HashMap::new();
    let mut logs: HashMap<&str, Vec<&Value>> = HashMap::new();
    for event in events {
        if is_span(event) {
            if let Some(id) = text(event, &["spanId"]) {
                spans.insert(id, event);
                if let Some(parent) = text(event, &["parentSpanId"]) {
                    children.entry(parent).or_default().push(id);
                }
            }
        } else if let Some(span) = text(event, &["spanId"]) {
            logs.entry(span).or_default().push(event);
        }
    }
    let mut out = Vec::new();
    for event in events {
        if !is_span(event) || event.get("kind").and_then(Value::as_str) != Some("server") {
            continue;
        }
        let Some(id) = text(event, &["spanId"]) else {
            continue;
        };
        if done.contains(id) {
            continue;
        }
        done.insert(id.to_owned());
        out.push(request_of(event, &spans, &children, &logs, *next));
        *next += 1;
    }
    out
}

fn request_of(
    root: &Value,
    spans: &HashMap<&str, &Value>,
    children: &HashMap<&str, Vec<&str>>,
    logs: &HashMap<&str, Vec<&Value>>,
    seq: u64,
) -> Value {
    let start = number(root, &["timestamp"]).unwrap_or(0.0);
    let offset = |event: &Value| (number(event, &["timestamp"]).unwrap_or(start) - start).max(0.0);
    let duration = |event: &Value| number(event, &["duration"]).unwrap_or(0.0);
    let (mut sql, mut http, mut exceptions, mut entries) =
        (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut dropped = 0usize;
    // Depth first from the request; `in_db`: below a database span already counted.
    let root_id = text(root, &["spanId"]).unwrap_or_default();
    let mut stack: Vec<(&str, bool)> = vec![(root_id, false)];
    while let Some((id, in_db)) = stack.pop() {
        let Some(span) = spans.get(id) else {
            continue;
        };
        let is_root = id == root_id;
        let operation = span.get("operation").and_then(Value::as_str).unwrap_or("");
        let kind = span.get("kind").and_then(Value::as_str).unwrap_or("");
        let failed = span.get("status").and_then(Value::as_str) == Some("error");
        let db = !is_root && operation == "db";
        if db && !in_db {
            let scope = text(span, &["logger"]).unwrap_or("");
            let error = failed.then(|| {
                // The status message as the provider wrote it (`ORA-00942: …`), else the
                // exception's message.
                text(span, &["statusMessage"])
                    .map(str::to_owned)
                    .or_else(|| text(span, &["exception"]).map(|t| exception_of(t).1))
                    .unwrap_or_default()
            });
            push(
                &mut sql,
                &mut dropped,
                json!({
                    "text": text(span, &["db.query.text", "db.statement", "message"]).unwrap_or(""),
                    "duration": duration(span),
                    "offset": offset(span),
                    "rows": Value::Null,
                    "source": if scope.contains("EntityFramework") { "ef" } else { "ado" },
                    "error": error,
                }),
            );
        } else if !is_root && kind == "client" && operation == "http" {
            push(
                &mut http,
                &mut dropped,
                json!({
                    "method": text(span, &["http.request.method", "http.method"]).unwrap_or(""),
                    "uri": text(span, &["url.full", "http.url"]).unwrap_or(""),
                    "status": number(span, &["http.response.status_code", "http.status_code"])
                        .map(|s| (s as u32).to_string())
                        .or_else(|| failed.then(|| "Faulted".to_owned())),
                    "duration": duration(span),
                    "offset": offset(span),
                }),
            );
        }
        if let Some(exception) = text(span, &["exception"]) {
            let (kind, message) = exception_of(exception);
            push(
                &mut exceptions,
                &mut dropped,
                json!({ "type": kind, "message": message, "offset": offset(span), "unhandled": is_root }),
            );
        }
        for log in logs.get(id).into_iter().flatten() {
            push(
                &mut entries,
                &mut dropped,
                json!({
                    "level": level_of(text(log, &["level"]).unwrap_or("INFO")),
                    "category": text(log, &["logger"]).unwrap_or(""),
                    "message": text(log, &["message", "messageTemplate"]).unwrap_or(""),
                    "offset": offset(log),
                }),
            );
            if let Some(exception) = text(log, &["exception"]) {
                let (kind, message) = exception_of(exception);
                push(
                    &mut exceptions,
                    &mut dropped,
                    json!({ "type": kind, "message": message, "offset": offset(log), "unhandled": false }),
                );
            }
        }
        for child in children.get(id).into_iter().flatten() {
            stack.push((child, in_db || db));
        }
    }
    let by_offset = |list: &mut Vec<Value>| {
        list.sort_by(|a, b| {
            let at = |v: &Value| v["offset"].as_f64().unwrap_or(0.0);
            at(a).total_cmp(&at(b))
        });
    };
    for list in [&mut sql, &mut http, &mut exceptions, &mut entries] {
        by_offset(list);
    }
    let path = text(root, &["url.path", "http.target", "http.route"])
        .map(str::to_owned)
        .unwrap_or_else(|| text(root, &["name"]).unwrap_or("").to_owned());
    let query = text(root, &["url.query"])
        .map(|q| {
            if q.starts_with('?') {
                q.to_owned()
            } else {
                format!("?{q}")
            }
        })
        .unwrap_or_default();
    json!({
        "seq": seq,
        "method": text(root, &["http.request.method", "http.method"]).unwrap_or(""),
        "path": path,
        "query": query,
        "status": number(root, &["http.response.status_code", "http.status_code"]).map(|s| s as u32),
        "start": start as i64,
        "duration": duration(root),
        "traceId": text(root, &["traceId"]),
        "sql": sql,
        "http": http,
        "exceptions": exceptions,
        "logs": entries,
        "dropped": dropped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn span(id: &str, parent: Option<&str>, fields: Value) -> Value {
        let mut span = json!({ "type": "span", "traceId": "t1", "spanId": id, "status": "" });
        if let Some(parent) = parent {
            span["parentSpanId"] = json!(parent);
        }
        for (key, value) in fields.as_object().unwrap() {
            span[key] = value.clone();
        }
        span
    }

    #[test]
    fn assembles_a_request_from_its_spans_and_logs() {
        let lines = [
            // EF Core's span holds the ADO.NET one of the same command: one SQL call.
            span(
                "ef1",
                Some("srv"),
                json!({ "kind": "client", "operation": "db", "logger": "OpenTelemetry.Instrumentation.EntityFrameworkCore", "db.statement": "SELECT * FROM Orders", "timestamp": 1003, "duration": 2.5 }),
            ),
            span(
                "ado1",
                Some("ef1"),
                json!({ "kind": "client", "operation": "db", "logger": "OpenTelemetry.AutoInstrumentation.AdoNet", "db.query.text": "SELECT * FROM Orders", "timestamp": 1003, "duration": 2.0 }),
            ),
            span(
                "ado2",
                Some("srv"),
                json!({ "kind": "client", "operation": "db", "logger": "OpenTelemetry.AutoInstrumentation.AdoNet", "db.query.text": "SELECT COUNT(*) FROM Lines", "timestamp": 1001, "duration": 0.5, "status": "error", "statusMessage": "ORA-00942: table or view does not exist" }),
            ),
            span(
                "out",
                Some("srv"),
                json!({ "kind": "client", "operation": "http", "http.request.method": "GET", "url.full": "http://pay/api", "http.response.status_code": 200, "timestamp": 1006, "duration": 30.0 }),
            ),
            json!({ "type": "log", "level": "WARN", "logger": "Shop.Orders", "message": "Slow coupon", "spanId": "srv", "traceId": "t1", "timestamp": 1005 }),
            span(
                "srv",
                None,
                json!({ "kind": "server", "operation": "http", "http.request.method": "GET", "url.path": "/orders", "url.query": "page=2", "http.response.status_code": 500, "timestamp": 1000, "duration": 42.0, "exception": "System.InvalidOperationException: boom\n   at Shop.Orders.Get()" }),
            ),
        ];
        let mut requests = Requests::new("shop");
        let mut data = Vec::new();
        for line in &lines {
            data.extend(serde_json::to_vec(line).unwrap());
            data.push(b'\n');
        }
        // Fed in two pieces, cut inside a line.
        requests.feed(&data[..50]);
        requests.feed(&data[50..]);
        let found = assemble(&requests.events, &mut requests.done, &mut requests.next);
        assert_eq!(found.len(), 1);
        let request = &found[0];
        assert_eq!(request["seq"], 1);
        assert_eq!(request["method"], "GET");
        assert_eq!(request["path"], "/orders");
        assert_eq!(request["query"], "?page=2");
        assert_eq!(request["status"], 500);
        let sql = request["sql"].as_array().unwrap();
        assert_eq!(sql.len(), 2, "{sql:?}");
        assert_eq!(sql[0]["text"], "SELECT COUNT(*) FROM Lines");
        assert_eq!(sql[0]["source"], "ado");
        assert_eq!(sql[0]["error"], "ORA-00942: table or view does not exist");
        assert_eq!(sql[1]["source"], "ef");
        assert_eq!(sql[1]["offset"], 3.0);
        assert_eq!(request["http"][0]["status"], "200");
        assert_eq!(
            request["exceptions"][0]["type"],
            "System.InvalidOperationException"
        );
        assert_eq!(request["exceptions"][0]["unhandled"], true);
        assert_eq!(request["logs"][0]["level"], 3);
        // Assembled once.
        assert!(assemble(&requests.events, &mut requests.done, &mut requests.next).is_empty());
    }

    #[test]
    fn sets_the_environment_of_both_runtimes() {
        let env: HashMap<String, String> =
            instrumentation_env(Path::new("/otel"), 4319, "Shop.Web", Path::new("/logs"))
                .into_iter()
                .collect();
        assert_eq!(env["OTEL_EXPORTER_OTLP_ENDPOINT"], "http://127.0.0.1:4319");
        assert_eq!(env["OTEL_SERVICE_NAME"], "Shop.Web");
        assert_eq!(env["CORECLR_PROFILER"], PROFILER_CLSID);
        assert!(env["DOTNET_STARTUP_HOOKS"]
            .ends_with("OpenTelemetry.AutoInstrumentation.StartupHook.dll"));
        if cfg!(windows) {
            assert_eq!(env["COR_ENABLE_PROFILING"], "1");
            assert!(env["COR_PROFILER_PATH_64"].contains("win-x64"));
        } else {
            assert!(
                env["CORECLR_PROFILER_PATH"].contains("OpenTelemetry.AutoInstrumentation.Native.")
            );
            assert!(!env.contains_key("COR_PROFILER"));
        }
        assert_eq!(
            stream_of("Shop Web"),
            bestiaire_logingest::stream::sanitize_name("otel-Shop Web")
        );
    }
}
