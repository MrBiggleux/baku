//! What the services of the Bestiaire kit share (issue #52): the HTTP identity of Baku, a small
//! async runtime for the kit's clients (the services run on blocking threads of the Tauri
//! layer), cancellation of a call by its plugin, and the reading of service parameters.

use std::future::Future;
use std::sync::atomic::AtomicBool;
use std::sync::OnceLock;
use std::time::Duration;

use bestiaire_net::{AppIdentity, ClientConfig};
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::{Error, ErrorCode};

/// HTTP client settings of the kit with Baku's identity (user agent `Baku/x.y.z`).
pub fn client_config() -> ClientConfig {
    ClientConfig::new(AppIdentity::new("Baku", crate::VERSION))
}

/// The runtime of the kit's async clients: two threads, built on first use (never at start-up).
/// One runtime for the whole process, so that the HTTP connections it pools stay valid.
fn runtime() -> Result<&'static tokio::runtime::Runtime, Error> {
    static RUNTIME: OnceLock<Result<tokio::runtime::Runtime, String>> = OnceLock::new();
    RUNTIME
        .get_or_init(|| {
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .thread_name("baku-plugin-services")
                .enable_all()
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))
}

/// Resolves when `flag` is set (checked every 100 ms); never without a flag.
async fn cancelled(flag: Option<&AtomicBool>) {
    let Some(flag) = flag else {
        return std::future::pending().await;
    };
    while !flag.load(std::sync::atomic::Ordering::SeqCst) {
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

/// Runs a future of the kit from a blocking thread, until it ends or the plugin cancels it
/// (`cancelled`: the future is dropped, which stops its requests).
pub fn block_on<T>(
    cancel: Option<&AtomicBool>,
    future: impl Future<Output = Result<T, Error>>,
) -> Result<T, Error> {
    runtime()?.block_on(async {
        tokio::select! {
            result = future => result,
            () = cancelled(cancel) => Err(Error::new(ErrorCode::Cancelled)),
        }
    })
}

/// A parameter of a service call (`subject`: its name).
pub fn param<T: DeserializeOwned>(params: &Value, name: &str) -> Result<T, Error> {
    serde_json::from_value(params.get(name).cloned().unwrap_or(Value::Null)).map_err(|e| {
        Error::new(ErrorCode::InvalidData)
            .subject(name.to_owned())
            .detail(e)
    })
}

/// An optional text parameter, trimmed, `None` when empty.
pub fn text<'a>(params: &'a Value, name: &str) -> Option<&'a str> {
    params
        .get(name)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
}

/// A required text parameter.
pub fn required<'a>(params: &'a Value, name: &str) -> Result<&'a str, Error> {
    text(params, name).ok_or_else(|| Error::new(ErrorCode::InvalidData).subject(name.to_owned()))
}

/// `service.method` is not known.
pub fn unknown(service: &str, method: &str) -> Error {
    Error::new(ErrorCode::NotFound).subject(format!("{service}.{method}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::Ordering;
    use std::sync::Arc;

    #[test]
    fn runs_from_a_blocking_thread_of_another_runtime_and_can_be_cancelled() {
        // As the Tauri layer does: a service called from `spawn_blocking`.
        let host = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let flag = Arc::new(AtomicBool::new(false));
        let inner = flag.clone();
        let result = host.block_on(async move {
            tokio::task::spawn_blocking(move || {
                let quick = block_on(None, async { Ok(42) });
                let setter = inner.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(150));
                    setter.store(true, Ordering::SeqCst);
                });
                let slow = block_on(Some(&inner), async {
                    tokio::time::sleep(Duration::from_secs(30)).await;
                    Ok(0)
                });
                (quick, slow)
            })
            .await
            .unwrap()
        });
        assert_eq!(result.0.unwrap(), 42);
        assert_eq!(result.1.unwrap_err().code, ErrorCode::Cancelled);
    }
}
