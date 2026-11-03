//! Debug Adapter Protocol client over a pair of byte streams (the adapter's stdin / stdout).
//!
//! DAP frames its messages like LSP (`Content-Length` headers: `dotnet::rpc::{read_frame,
//! write_frame}`), but has its own shapes instead of JSON-RPC:
//! - request `{ seq, type: "request", command, arguments }`;
//! - response `{ seq, type: "response", request_seq, success, command, message?, body? }`;
//! - event `{ seq, type: "event", event, body? }`.
//!
//! A reader thread routes each response to the caller waiting for its `request_seq`, sends the
//! events to a channel (read by the session's event pump, never on the reader thread: handling
//! an event may need a request, whose answer the reader thread must be free to deliver), and
//! answers the adapter's own requests: `startDebugging` (js-debug's child sessions) through the
//! [`ReverseHandler`] of the session, the others (`runInTerminal`) with a failure, since Baku
//! never asks for them. A request that times out or is cancelled by the caller is forgotten, and
//! cancelled on the adapter when it supports `cancel`.

use std::collections::HashMap;
use std::io::{self, BufReader, Read, Write};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::dotnet::rpc::{read_frame, write_frame};

/// Failure of a request.
#[derive(Debug, Clone, PartialEq)]
pub enum DapError {
    /// The connection is closed (the adapter exited).
    Closed,
    /// No answer in time.
    Timeout,
    /// Cancelled by the caller.
    Cancelled,
    /// `success: false`: the adapter's message (`body.error.format` when it gives one).
    Failed { command: String, message: String },
    /// The request could not be written.
    Io(String),
}

impl std::fmt::Display for DapError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DapError::Closed => write!(f, "connection closed"),
            DapError::Timeout => write!(f, "timeout"),
            DapError::Cancelled => write!(f, "cancelled"),
            DapError::Failed { command, message } => write!(f, "{command}: {message}"),
            DapError::Io(e) => write!(f, "{e}"),
        }
    }
}

/// An event of the adapter (`stopped`, `output`…), with its body (`null` when absent).
#[derive(Debug, Clone, PartialEq)]
pub struct DapEvent {
    pub event: String,
    pub body: Value,
}

/// Answers a reverse request of the adapter (`command`, `arguments`): `Some(body)` accepts it,
/// `None` refuses it. Called on the reader thread: it must not wait for the adapter (it hands
/// the work to another thread and answers at once).
pub type ReverseHandler = Box<dyn Fn(&str, &Value) -> Option<Value> + Send>;

type Outcome = Result<Value, DapError>;
type Pending = Arc<Mutex<HashMap<i64, mpsc::Sender<Outcome>>>>;
type Writer = Arc<Mutex<Box<dyn Write + Send>>>;

pub struct DapClient {
    writer: Writer,
    pending: Pending,
    next_seq: AtomicI64,
    closed: Arc<AtomicBool>,
    /// The adapter supports the `cancel` request (`supportsCancelRequest`).
    cancellable: AtomicBool,
}

/// A request sent, whose answer has not been read yet.
pub struct PendingRequest {
    seq: i64,
    receiver: mpsc::Receiver<Outcome>,
}

/// Text of a failed response: `body.error.format` (with its `{variables}` filled), else
/// `message`, else the command.
fn failure_message(message: &Value) -> String {
    let error = message.pointer("/body/error");
    if let Some(format) = error.and_then(|e| e.get("format")).and_then(Value::as_str) {
        let mut text = format.to_owned();
        if let Some(Value::Object(variables)) = error.and_then(|e| e.get("variables")) {
            for (name, value) in variables {
                let value = value
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or(value.to_string());
                text = text.replace(&format!("{{{name}}}"), &value);
            }
        }
        return text;
    }
    message
        .get("message")
        .and_then(Value::as_str)
        .filter(|m| !m.is_empty())
        .or_else(|| message.get("command").and_then(Value::as_str))
        .unwrap_or("failed")
        .to_owned()
}

impl DapClient {
    /// Starts the reader thread on `input`; requests are written to `output`. Returns the client
    /// and the channel of the adapter's events (closed when the adapter goes away).
    pub fn new(
        output: Box<dyn Write + Send>,
        input: Box<dyn Read + Send>,
        thread_name: &str,
    ) -> (Self, mpsc::Receiver<DapEvent>) {
        Self::with_reverse(output, input, thread_name, None)
    }

    /// Same, the adapter's reverse requests answered by `reverse` (refused without it).
    pub fn with_reverse(
        output: Box<dyn Write + Send>,
        input: Box<dyn Read + Send>,
        thread_name: &str,
        reverse: Option<ReverseHandler>,
    ) -> (Self, mpsc::Receiver<DapEvent>) {
        let pending: Pending = Arc::default();
        let closed = Arc::new(AtomicBool::new(false));
        let writer: Writer = Arc::new(Mutex::new(output));
        let (events, receiver) = mpsc::channel();
        let (thread_pending, thread_closed, thread_writer) =
            (pending.clone(), closed.clone(), writer.clone());
        std::thread::Builder::new()
            .name(thread_name.into())
            .spawn(move || {
                let mut input = BufReader::new(input);
                let mut seq = 1_000_000_000i64;
                // Any read error ends the connection: the framing cannot be trusted any more.
                while let Ok(Some(body)) = read_frame(&mut input) {
                    let Ok(message) = serde_json::from_slice::<Value>(&body) else {
                        continue;
                    };
                    match message.get("type").and_then(Value::as_str) {
                        Some("response") => {
                            let Some(id) = message.get("request_seq").and_then(Value::as_i64)
                            else {
                                continue;
                            };
                            let outcome =
                                if message.get("success").and_then(Value::as_bool) == Some(true) {
                                    Ok(message.get("body").cloned().unwrap_or(Value::Null))
                                } else {
                                    Err(DapError::Failed {
                                        command: message
                                            .get("command")
                                            .and_then(Value::as_str)
                                            .unwrap_or_default()
                                            .to_owned(),
                                        message: failure_message(&message),
                                    })
                                };
                            let waiting =
                                thread_pending.lock().ok().and_then(|mut p| p.remove(&id));
                            if let Some(sender) = waiting {
                                let _ = sender.send(outcome);
                            }
                        }
                        Some("event") => {
                            let event = DapEvent {
                                event: message
                                    .get("event")
                                    .and_then(Value::as_str)
                                    .unwrap_or_default()
                                    .to_owned(),
                                body: message.get("body").cloned().unwrap_or(Value::Null),
                            };
                            // Nobody listens any more: the session ended, keep draining.
                            let _ = events.send(event);
                        }
                        Some("request") => {
                            // Reverse requests: `startDebugging` when the session handles it,
                            // never `runInTerminal` (Baku does not ask for it).
                            seq += 1;
                            let command = message
                                .get("command")
                                .and_then(Value::as_str)
                                .unwrap_or_default();
                            let arguments = message.get("arguments").unwrap_or(&Value::Null);
                            let body = reverse.as_ref().and_then(|h| h(command, arguments));
                            let mut answer = json!({
                                "seq": seq,
                                "type": "response",
                                "request_seq": message.get("seq").cloned().unwrap_or(Value::Null),
                                "command": command,
                                "success": body.is_some(),
                            });
                            match body {
                                Some(body) => answer["body"] = body,
                                None => answer["message"] = json!("not supported by Baku"),
                            }
                            if let (Ok(body), Ok(mut writer)) =
                                (serde_json::to_vec(&answer), thread_writer.lock())
                            {
                                let _ = write_frame(&mut *writer, &body);
                            }
                        }
                        _ => {}
                    }
                }
                thread_closed.store(true, Ordering::SeqCst);
                // Dropping the senders wakes every caller with `Closed`.
                if let Ok(mut pending) = thread_pending.lock() {
                    pending.clear();
                }
            })
            .expect("cannot start the DAP reader thread");
        (
            Self {
                writer,
                pending,
                next_seq: AtomicI64::new(1),
                closed,
                cancellable: AtomicBool::new(false),
            },
            receiver,
        )
    }

    pub fn is_closed(&self) -> bool {
        self.closed.load(Ordering::SeqCst)
    }

    /// The adapter supports `cancel` (from its capabilities).
    pub fn set_cancellable(&self, cancellable: bool) {
        self.cancellable.store(cancellable, Ordering::SeqCst);
    }

    fn write(&self, message: &Value) -> Result<(), DapError> {
        let body = serde_json::to_vec(message).map_err(|e| DapError::Io(e.to_string()))?;
        let mut writer = self.writer.lock().map_err(|_| DapError::Closed)?;
        write_frame(&mut *writer, &body).map_err(|e| {
            if self.is_closed() || e.kind() == io::ErrorKind::BrokenPipe {
                DapError::Closed
            } else {
                DapError::Io(e.to_string())
            }
        })
    }

    /// Sends a request without waiting for its answer (`launch`, answered after
    /// `configurationDone` by some adapters).
    pub fn send(&self, command: &str, arguments: Value) -> Result<PendingRequest, DapError> {
        let seq = self.next_seq.fetch_add(1, Ordering::SeqCst);
        let (sender, receiver) = mpsc::channel();
        self.pending
            .lock()
            .map_err(|_| DapError::Closed)?
            .insert(seq, sender);
        // Checked after registering: the reader thread may have ended just before.
        let result = if self.is_closed() {
            Err(DapError::Closed)
        } else {
            self.write(&json!({
                "seq": seq,
                "type": "request",
                "command": command,
                "arguments": arguments,
            }))
        };
        if let Err(e) = result {
            self.forget(seq);
            return Err(e);
        }
        Ok(PendingRequest { seq, receiver })
    }

    fn forget(&self, seq: i64) {
        if let Ok(mut pending) = self.pending.lock() {
            pending.remove(&seq);
        }
    }

    /// Waits for the answer of a request sent with `send`, at most `timeout`, or until `cancel`
    /// is set (the request is then cancelled on the adapter when it can be).
    pub fn wait(
        &self,
        request: PendingRequest,
        timeout: Duration,
        cancel: Option<&AtomicBool>,
    ) -> Result<Value, DapError> {
        let deadline = Instant::now() + timeout;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let step = match cancel {
                Some(_) => left.min(Duration::from_millis(25)),
                None => left,
            };
            match request.receiver.recv_timeout(step) {
                Ok(outcome) => return outcome,
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    let cancelled = cancel.is_some_and(|c| c.load(Ordering::Relaxed));
                    if cancelled || Instant::now() >= deadline {
                        self.forget(request.seq);
                        if self.cancellable.load(Ordering::SeqCst) {
                            // Fire and forget: its own answer is not awaited.
                            if let Ok(cancel) =
                                self.send("cancel", json!({ "requestId": request.seq }))
                            {
                                self.forget(cancel.seq);
                            }
                        }
                        return Err(if cancelled {
                            DapError::Cancelled
                        } else {
                            DapError::Timeout
                        });
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => return Err(DapError::Closed),
            }
        }
    }

    /// Sends a request and waits for its answer (`body`, `null` when absent).
    pub fn request(
        &self,
        command: &str,
        arguments: Value,
        timeout: Duration,
    ) -> Result<Value, DapError> {
        let pending = self.send(command, arguments)?;
        self.wait(pending, timeout, None)
    }

    /// Same, cancellable by the caller.
    pub fn request_with(
        &self,
        command: &str,
        arguments: Value,
        timeout: Duration,
        cancel: &AtomicBool,
    ) -> Result<Value, DapError> {
        let pending = self.send(command, arguments)?;
        self.wait(pending, timeout, Some(cancel))
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Blocking in-memory pipe.
    pub fn pipe() -> (PipeWriter, PipeReader) {
        let (sender, receiver) = mpsc::channel();
        (
            PipeWriter(sender),
            PipeReader {
                receiver,
                buffer: Vec::new(),
            },
        )
    }
    pub struct PipeWriter(mpsc::Sender<Vec<u8>>);
    impl Write for PipeWriter {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.0
                .send(buf.to_vec())
                .map_err(|_| io::Error::from(io::ErrorKind::BrokenPipe))?;
            Ok(buf.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    pub struct PipeReader {
        receiver: mpsc::Receiver<Vec<u8>>,
        buffer: Vec<u8>,
    }
    impl Read for PipeReader {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            if self.buffer.is_empty() {
                match self.receiver.recv() {
                    Ok(data) => self.buffer = data,
                    Err(_) => return Ok(0),
                }
            }
            let n = buf.len().min(self.buffer.len());
            buf[..n].copy_from_slice(&self.buffer[..n]);
            self.buffer.drain(..n);
            Ok(n)
        }
    }

    /// The adapter side of a pair of pipes: reads requests, writes messages.
    pub struct FakeAdapter {
        input: BufReader<PipeReader>,
        output: PipeWriter,
        seq: i64,
    }

    impl FakeAdapter {
        /// A client connected to a fake adapter.
        pub fn connect() -> (DapClient, mpsc::Receiver<DapEvent>, FakeAdapter) {
            let (client_out, adapter_in) = pipe();
            let (adapter_out, client_in) = pipe();
            let (client, events) = DapClient::new(Box::new(client_out), Box::new(client_in), "t");
            let adapter = FakeAdapter {
                input: BufReader::new(adapter_in),
                output: adapter_out,
                seq: 0,
            };
            (client, events, adapter)
        }

        /// The adapter side of pipes made by the caller.
        pub fn from_pipes(input: PipeReader, output: PipeWriter) -> FakeAdapter {
            FakeAdapter {
                input: BufReader::new(input),
                output,
                seq: 0,
            }
        }

        /// Next message of the client (`None`: the client went away).
        pub fn read(&mut self) -> Option<Value> {
            let body = read_frame(&mut self.input).ok()??;
            serde_json::from_slice(&body).ok()
        }

        pub fn write(&mut self, mut message: Value) {
            self.seq += 1;
            message["seq"] = json!(self.seq);
            write_frame(&mut self.output, &serde_json::to_vec(&message).unwrap()).unwrap();
        }

        pub fn respond(&mut self, request: &Value, body: Value) {
            self.write(json!({
                "type": "response",
                "request_seq": request["seq"],
                "command": request["command"],
                "success": true,
                "body": body,
            }));
        }

        pub fn event(&mut self, event: &str, body: Value) {
            self.write(json!({ "type": "event", "event": event, "body": body }));
        }
    }

    #[test]
    fn routes_responses_and_events() {
        let (client, events, mut adapter) = FakeAdapter::connect();
        let client = Arc::new(client);
        let caller = {
            let client = client.clone();
            std::thread::spawn(move || client.request("threads", json!({}), Duration::from_secs(5)))
        };
        let request = adapter.read().unwrap();
        assert_eq!(request["type"], "request");
        assert_eq!(request["command"], "threads");
        // An event first, then the answer.
        adapter.event("output", json!({ "category": "stdout", "output": "hi\n" }));
        adapter.respond(
            &request,
            json!({ "threads": [{ "id": 1, "name": "Main" }] }),
        );
        assert_eq!(
            caller.join().unwrap().unwrap()["threads"][0]["name"],
            "Main"
        );
        let event = events.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(event.event, "output");
        assert_eq!(event.body["output"], "hi\n");
    }

    #[test]
    fn reports_failures_with_the_adapter_message() {
        let (client, _events, mut adapter) = FakeAdapter::connect();
        let caller = std::thread::spawn(move || {
            client.request(
                "evaluate",
                json!({ "expression": "x" }),
                Duration::from_secs(5),
            )
        });
        let request = adapter.read().unwrap();
        adapter.write(json!({
            "type": "response", "request_seq": request["seq"], "command": "evaluate",
            "success": false, "message": "evaluate",
            "body": { "error": { "id": 1, "format": "'{name}' is not defined", "variables": { "name": "x" } } },
        }));
        assert_eq!(
            caller.join().unwrap(),
            Err(DapError::Failed {
                command: "evaluate".into(),
                message: "'x' is not defined".into()
            })
        );
    }

    #[test]
    fn answers_reverse_requests_and_cancels_on_timeout() {
        let (client, _events, mut adapter) = FakeAdapter::connect();
        adapter.write(json!({ "type": "request", "command": "runInTerminal", "arguments": {} }));
        let answer = adapter.read().unwrap();
        assert_eq!(answer["type"], "response");
        assert_eq!(answer["success"], false);
        assert_eq!(answer["command"], "runInTerminal");

        client.set_cancellable(true);
        assert_eq!(
            client.request("pause", json!({}), Duration::from_millis(50)),
            Err(DapError::Timeout)
        );
        let pause = adapter.read().unwrap();
        let cancel = adapter.read().unwrap();
        assert_eq!(cancel["command"], "cancel");
        assert_eq!(cancel["arguments"]["requestId"], pause["seq"]);

        let flag = AtomicBool::new(true);
        assert_eq!(
            client.request_with("next", json!({}), Duration::from_secs(5), &flag),
            Err(DapError::Cancelled)
        );
    }

    #[test]
    fn hands_reverse_requests_to_the_session() {
        let (client_out, adapter_in) = pipe();
        let (adapter_out, client_in) = pipe();
        let (seen, received) = mpsc::channel();
        let handler: ReverseHandler = Box::new(move |command, arguments| {
            (command == "startDebugging").then(|| {
                let _ = seen.send(arguments.clone());
                json!({})
            })
        });
        let (_client, _events) = DapClient::with_reverse(
            Box::new(client_out),
            Box::new(client_in),
            "t",
            Some(handler),
        );
        let mut adapter = FakeAdapter::from_pipes(adapter_in, adapter_out);
        adapter.write(json!({
            "type": "request", "command": "startDebugging",
            "arguments": { "request": "launch", "configuration": { "__pendingTargetId": "t1" } },
        }));
        let answer = adapter.read().unwrap();
        assert_eq!(answer["success"], true);
        assert_eq!(answer["command"], "startDebugging");
        let arguments = received.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(arguments["configuration"]["__pendingTargetId"], "t1");
        // Anything else is still refused.
        adapter.write(json!({ "type": "request", "command": "runInTerminal", "arguments": {} }));
        assert_eq!(adapter.read().unwrap()["success"], false);
    }

    #[test]
    fn fails_waiting_requests_when_the_adapter_goes_away() {
        let (client, events, adapter) = FakeAdapter::connect();
        let client = Arc::new(client);
        let caller = {
            let client = client.clone();
            std::thread::spawn(move || client.request("threads", json!({}), Duration::from_secs(5)))
        };
        // Give the request time to be registered, then close the adapter's output.
        std::thread::sleep(Duration::from_millis(50));
        drop(adapter);
        assert_eq!(caller.join().unwrap(), Err(DapError::Closed));
        assert!(events.recv_timeout(Duration::from_secs(5)).is_err());
        assert!(client.is_closed());
    }
}
