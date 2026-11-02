//! JSON-RPC 2.0 client with LSP-style framing (`Content-Length` headers), over any pair of
//! byte streams (the host's stdin / stdout). Requests may be sent from several threads at once:
//! a reader thread routes each response to the caller waiting for its id. A request that times
//! out is cancelled on the server (`$/cancelRequest`).
//!
//! Threads rather than async: the client lives in `baku-core` (no runtime), each call comes from
//! a blocking task of the Tauri layer, and a host has at most a few requests in flight.

use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};

/// Largest accepted message (64 MiB).
const MAX_LENGTH: usize = 64 * 1024 * 1024;

/// Writes one framed message.
pub fn write_frame(out: &mut impl Write, body: &[u8]) -> io::Result<()> {
    write!(out, "Content-Length: {}\r\n\r\n", body.len())?;
    out.write_all(body)?;
    out.flush()
}

/// Reads one framed message; `None` at the end of the stream.
pub fn read_frame(input: &mut impl BufRead) -> io::Result<Option<Vec<u8>>> {
    let invalid = |m: String| io::Error::new(io::ErrorKind::InvalidData, m);
    let mut length = None;
    let mut line = String::new();
    loop {
        line.clear();
        if input.read_line(&mut line)? == 0 {
            return match length {
                None => Ok(None),
                Some(_) => Err(invalid("end of stream inside the headers".into())),
            };
        }
        let header = line.trim_end_matches(['\r', '\n']);
        if header.is_empty() {
            if length.is_none() {
                continue;
            }
            break;
        }
        let (name, value) = header
            .split_once(':')
            .ok_or_else(|| invalid(format!("malformed header: {header}")))?;
        if name.trim().eq_ignore_ascii_case("content-length") {
            let value: usize = value
                .trim()
                .parse()
                .map_err(|_| invalid(format!("invalid Content-Length: {header}")))?;
            if value > MAX_LENGTH {
                return Err(invalid(format!("message too large: {value} bytes")));
            }
            length = Some(value);
        }
    }
    let mut body = vec![0; length.unwrap_or_default()];
    input.read_exact(&mut body)?;
    Ok(Some(body))
}

/// Failure of a request.
#[derive(Debug, Clone, PartialEq)]
pub enum RpcError {
    /// The connection is closed (the host exited).
    Closed,
    /// No answer in time; the request was cancelled on the server.
    Timeout,
    /// Error object returned by the server.
    Remote {
        code: i64,
        message: String,
        data: Option<Value>,
    },
    /// The request could not be written.
    Io(String),
}

impl std::fmt::Display for RpcError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            RpcError::Closed => write!(f, "connection closed"),
            RpcError::Timeout => write!(f, "timeout"),
            RpcError::Remote { code, message, .. } => write!(f, "{message} ({code})"),
            RpcError::Io(e) => write!(f, "{e}"),
        }
    }
}

/// Error code of a cancelled request (LSP).
pub const REQUEST_CANCELLED: i64 = -32800;
/// Error code of the host when MSBuild could not be located.
pub const MSBUILD_UNAVAILABLE: i64 = -32001;

type Pending = Arc<Mutex<HashMap<u64, mpsc::Sender<Result<Value, RpcError>>>>>;

pub struct RpcClient {
    writer: Mutex<Box<dyn Write + Send>>,
    pending: Pending,
    next_id: AtomicU64,
    closed: Arc<AtomicBool>,
}

impl RpcClient {
    /// Starts the reader thread on `input`; requests are written to `output`.
    pub fn new(output: Box<dyn Write + Send>, input: Box<dyn Read + Send>) -> Self {
        let pending: Pending = Arc::default();
        let closed = Arc::new(AtomicBool::new(false));
        let (thread_pending, thread_closed) = (pending.clone(), closed.clone());
        std::thread::Builder::new()
            .name("dotnet-host-rpc".into())
            .spawn(move || {
                let mut input = BufReader::new(input);
                // Any read error ends the connection: the framing cannot be trusted any more.
                while let Ok(Some(body)) = read_frame(&mut input) {
                    let Ok(message) = serde_json::from_slice::<Value>(&body) else {
                        continue;
                    };
                    // Notifications and requests from the host are not used (yet).
                    let Some(id) = message.get("id").and_then(Value::as_u64) else {
                        continue;
                    };
                    let outcome = match message.get("error") {
                        Some(error) => Err(RpcError::Remote {
                            code: error.get("code").and_then(Value::as_i64).unwrap_or(0),
                            message: error
                                .get("message")
                                .and_then(Value::as_str)
                                .unwrap_or_default()
                                .to_owned(),
                            data: error.get("data").cloned(),
                        }),
                        None => Ok(message.get("result").cloned().unwrap_or(Value::Null)),
                    };
                    let waiting = thread_pending.lock().ok().and_then(|mut p| p.remove(&id));
                    if let Some(sender) = waiting {
                        let _ = sender.send(outcome);
                    }
                }
                thread_closed.store(true, Ordering::SeqCst);
                // Dropping the senders wakes every caller with `Closed`.
                if let Ok(mut pending) = thread_pending.lock() {
                    pending.clear();
                }
            })
            .expect("cannot start the RPC reader thread");
        Self {
            writer: Mutex::new(output),
            pending,
            next_id: AtomicU64::new(1),
            closed,
        }
    }

    pub fn is_closed(&self) -> bool {
        self.closed.load(Ordering::SeqCst)
    }

    fn send(&self, message: &Value) -> Result<(), RpcError> {
        let body = serde_json::to_vec(message).map_err(|e| RpcError::Io(e.to_string()))?;
        let mut writer = self.writer.lock().map_err(|_| RpcError::Closed)?;
        write_frame(&mut *writer, &body).map_err(|e| {
            if self.is_closed() || e.kind() == io::ErrorKind::BrokenPipe {
                RpcError::Closed
            } else {
                RpcError::Io(e.to_string())
            }
        })
    }

    /// Sends a notification (no answer).
    pub fn notify(&self, method: &str, params: Value) -> Result<(), RpcError> {
        self.send(&json!({ "jsonrpc": "2.0", "method": method, "params": params }))
    }

    /// Sends a request and waits for its answer at most `timeout`.
    pub fn request(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, RpcError> {
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let (sender, receiver) = mpsc::channel();
        self.pending
            .lock()
            .map_err(|_| RpcError::Closed)?
            .insert(id, sender);
        // Checked after registering: the reader thread may have ended just before.
        let forget = || {
            if let Ok(mut pending) = self.pending.lock() {
                pending.remove(&id);
            }
        };
        if self.is_closed() {
            forget();
            return Err(RpcError::Closed);
        }
        let message = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        if let Err(e) = self.send(&message) {
            forget();
            return Err(e);
        }
        match receiver.recv_timeout(timeout) {
            Ok(outcome) => outcome,
            Err(mpsc::RecvTimeoutError::Timeout) => {
                forget();
                let _ = self.notify("$/cancelRequest", json!({ "id": id }));
                Err(RpcError::Timeout)
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => Err(RpcError::Closed),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn frames_round_trip() {
        let mut buffer = Vec::new();
        write_frame(&mut buffer, br#"{"a":1}"#).unwrap();
        write_frame(&mut buffer, "{\"b\":\"é\"}".as_bytes()).unwrap();
        let mut input = Cursor::new(buffer);
        assert_eq!(read_frame(&mut input).unwrap().unwrap(), br#"{"a":1}"#);
        assert_eq!(
            read_frame(&mut input).unwrap().unwrap(),
            "{\"b\":\"é\"}".as_bytes()
        );
        assert!(read_frame(&mut input).unwrap().is_none());
    }

    #[test]
    fn rejects_bad_frames() {
        let bad = |s: &str| read_frame(&mut Cursor::new(s.as_bytes().to_vec())).is_err();
        assert!(bad("Content-Length: x\r\n\r\n"));
        assert!(bad("no colon\r\n\r\n"));
        assert!(bad("Content-Length: 10\r\n\r\n{}"));
        assert!(bad("Content-Length: 2\r\n"));
    }

    /// A fake server on in-process pipes: answers `echo`, ignores `wait`, and records
    /// cancellations.
    fn fake_server() -> (RpcClient, Arc<Mutex<Vec<Value>>>) {
        let (client_out, server_in) = pipe();
        let (server_out, client_in) = pipe();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let record = seen.clone();
        std::thread::spawn(move || {
            let mut input = BufReader::new(server_in);
            let mut output = server_out;
            while let Ok(Some(body)) = read_frame(&mut input) {
                let message: Value = serde_json::from_slice(&body).unwrap();
                record.lock().unwrap().push(message.clone());
                let reply = match message["method"].as_str() {
                    Some("echo") => {
                        json!({ "jsonrpc": "2.0", "id": message["id"], "result": message["params"] })
                    }
                    Some("fail") => {
                        json!({ "jsonrpc": "2.0", "id": message["id"], "error": { "code": -32001, "message": "no MSBuild" } })
                    }
                    _ => continue,
                };
                write_frame(&mut output, &serde_json::to_vec(&reply).unwrap()).unwrap();
            }
        });
        (
            RpcClient::new(Box::new(client_out), Box::new(client_in)),
            seen,
        )
    }

    /// Blocking in-memory pipe.
    fn pipe() -> (PipeWriter, PipeReader) {
        let (sender, receiver) = mpsc::channel();
        (
            PipeWriter(sender),
            PipeReader {
                receiver,
                buffer: Vec::new(),
            },
        )
    }
    struct PipeWriter(mpsc::Sender<Vec<u8>>);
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
    struct PipeReader {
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

    #[test]
    fn requests_get_their_own_answers_from_several_threads() {
        let (client, _) = fake_server();
        let client = Arc::new(client);
        let threads: Vec<_> = (0..8)
            .map(|i| {
                let client = client.clone();
                std::thread::spawn(move || {
                    client
                        .request("echo", json!({ "n": i }), Duration::from_secs(5))
                        .unwrap()
                })
            })
            .collect();
        for (i, thread) in threads.into_iter().enumerate() {
            assert_eq!(thread.join().unwrap(), json!({ "n": i }));
        }
    }

    #[test]
    fn returns_remote_errors_and_cancels_on_timeout() {
        let (client, seen) = fake_server();
        match client.request("fail", json!({}), Duration::from_secs(5)) {
            Err(RpcError::Remote { code, message, .. }) => {
                assert_eq!(code, MSBUILD_UNAVAILABLE);
                assert_eq!(message, "no MSBuild");
            }
            other => panic!("unexpected {other:?}"),
        }
        assert_eq!(
            client.request("wait", json!({}), Duration::from_millis(50)),
            Err(RpcError::Timeout)
        );
        // The cancellation reaches the server.
        for _ in 0..100 {
            if seen
                .lock()
                .unwrap()
                .iter()
                .any(|m| m["method"] == "$/cancelRequest")
            {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        panic!("no $/cancelRequest sent");
    }

    #[test]
    fn fails_pending_and_new_requests_when_the_server_goes_away() {
        let (client_out, _server_in) = pipe();
        let (server_out, client_in) = pipe();
        let client = RpcClient::new(Box::new(client_out), Box::new(client_in));
        drop(server_out);
        // The reader thread sees the end of the stream.
        for _ in 0..100 {
            if client.is_closed() {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(
            client.request("echo", json!({}), Duration::from_secs(5)),
            Err(RpcError::Closed)
        );
    }
}
