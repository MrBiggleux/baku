//! AI chat panel (issue #58): Tauri commands over the Bestiaire kit's AI layer
//! (`bestiaire-ai`, docs/AI.md). Everything about providers is the kit's: the catalogue, the
//! streams (text and tool calls), retries, cancellation, GitHub Copilot CLI and the keys in the
//! system keychain (service `Baku`, entries `ai:<provider>`). Baku keeps only what is its own:
//! the workstation policy (`BAKU_AI`), and these thin commands; the conversation, the context,
//! the tools and the prompts live in the UI (`src/lib/ai/`, `src/store/aiChat.ts`).
//!
//! The service is built on first use, never at start-up (three HTTP clients). Keys never go
//! back to the UI: it only learns which providers have one (`ai_key_status`).

use std::collections::HashSet;
use std::sync::{Arc, Mutex, OnceLock};

use bestiaire_ai::copilot::{self, CopilotStatus, DeviceCode};
use bestiaire_ai::{
    Ai, AiClient, AppIdentity, Error, ErrorCode, KeyStatus, Policy, Provider, Reply, Request,
    StreamEvent, Target,
};
use bestiaire_secrets::{KeyringStore, SecretStore};
use serde::Serialize;
use tauri::ipc::Channel;

/// Variable of the workstation policy: `off` (or `0`, `false`, `no`, `disabled`) turns AI off,
/// `local` only allows the local model. It wins over the settings.
pub const POLICY_VARIABLE: &str = "BAKU_AI";

/// Keychain service of Baku (the plugins' entries are `plugin:<id>:…`, the AI keys `ai:<id>`).
const SERVICE: &str = "Baku";

type Result<T, E = Error> = std::result::Result<T, E>;

/// An event of the stream of the request `op_id`, for the UI (`AiStreamChunk` of
/// `@bestiaire/ai`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStreamChunk {
    pub op_id: String,
    pub event: StreamEvent,
}

/// The AI service of the application, built on first use, and the requests that run.
#[derive(Default)]
pub struct AiState {
    ai: OnceLock<Arc<Ai>>,
    /// Requests streaming now, stopped when Baku exits (`stop_all`).
    running: Mutex<HashSet<String>>,
}

impl AiState {
    /// A state around a given service (tests: a mock server, a keychain in memory).
    #[cfg(test)]
    fn with(ai: Ai) -> Self {
        let state = Self::default();
        let _ = state.ai.set(Arc::new(ai));
        state
    }

    fn get(&self) -> Result<Arc<Ai>> {
        if let Some(ai) = self.ai.get() {
            return Ok(ai.clone());
        }
        let client = AiClient::new(AppIdentity::new("Baku", baku_core::VERSION))?;
        let secrets: Arc<dyn SecretStore> = Arc::new(KeyringStore::new(SERVICE));
        let ai = Ai::new(client, secrets).with_policy(Policy::from_env(POLICY_VARIABLE));
        Ok(self.ai.get_or_init(|| Arc::new(ai)).clone())
    }

    fn running(&self) -> std::sync::MutexGuard<'_, HashSet<String>> {
        self.running.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Baku exits: every request is cancelled (the kit then stops a Copilot CLI it started, with
    /// its process tree) and a Copilot sign-in waiting for its code is given up.
    pub fn stop_all(&self) {
        if let Some(ai) = self.ai.get() {
            for op_id in self.running().drain() {
                ai.cancel(&op_id);
            }
        }
        copilot::cancel_login();
    }
}

/// Runs keychain or process work off the async runtime's threads.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/// Streams `request` to `target` as the request `op_id`, each event sent to `emit`.
async fn stream(
    ai: &Ai,
    op_id: &str,
    target: &Target,
    request: &Request,
    mut emit: impl FnMut(AiStreamChunk) + Send,
) -> Result<Reply> {
    ai.stream(op_id, target, request, move |event| {
        emit(AiStreamChunk {
            op_id: op_id.to_string(),
            event: event.clone(),
        })
    })
    .await
}

/// The workstation policy (`BAKU_AI`): AI off, or the local model only.
#[tauri::command]
pub fn ai_policy() -> Policy {
    Policy::from_env(POLICY_VARIABLE)
}

/// Providers with a key in the keychain (never the keys themselves).
#[tauri::command]
pub async fn ai_key_status(state: tauri::State<'_, AiState>) -> Result<KeyStatus> {
    let ai = state.get()?;
    blocking(move || ai.key_status()).await
}

/// Saves the key of a provider in the keychain (empty or `null`: removes it).
#[tauri::command]
pub async fn ai_set_key(
    state: tauri::State<'_, AiState>,
    provider: Provider,
    key: Option<String>,
) -> Result<()> {
    let ai = state.get()?;
    blocking(move || ai.set_key(provider, key.as_deref())).await
}

/// Checks the typed key (`key`), or else the saved one: Claude, OpenAI, Gemini.
#[tauri::command]
pub async fn ai_check(
    state: tauri::State<'_, AiState>,
    provider: Provider,
    key: Option<String>,
) -> Result<()> {
    state.get()?.check(provider, key).await
}

/// Models offered by a service, a local server or a compatible endpoint (a connection test).
#[tauri::command]
pub async fn ai_models(
    state: tauri::State<'_, AiState>,
    target: Target,
    key: Option<String>,
) -> Result<Vec<String>> {
    state.get()?.models(&target, key).await
}

/// One turn of the conversation: text and tool calls stream through `on_event`; the answer is
/// the whole reply (or its beginning when cancelled by `ai_cancel`).
#[tauri::command]
pub async fn ai_stream(
    state: tauri::State<'_, AiState>,
    op_id: String,
    target: Target,
    request: Request,
    on_event: Channel<AiStreamChunk>,
) -> Result<Reply> {
    let ai = state.get()?;
    state.running().insert(op_id.clone());
    let reply = stream(&ai, &op_id, &target, &request, |chunk| {
        let _ = on_event.send(chunk);
    })
    .await;
    state.running().remove(&op_id);
    reply
}

/// Stops the request `op_id` (the text received is kept).
#[tauri::command]
pub fn ai_cancel(state: tauri::State<'_, AiState>, op_id: String) {
    if let Some(ai) = state.ai.get() {
        ai.cancel(&op_id);
    }
}

/// GitHub Copilot CLI: installed or not, its version and its account (without network).
#[tauri::command]
pub async fn copilot_status() -> Result<CopilotStatus> {
    blocking(|| Ok(copilot::status())).await
}

/// Signs the Copilot CLI in with a device code (sent through `on_code`), up to 15 minutes.
#[tauri::command]
pub async fn copilot_login(on_code: Channel<DeviceCode>) -> Result<()> {
    blocking(move || {
        copilot::login(|code| {
            let _ = on_code.send(code);
        })
    })
    .await
}

#[tauri::command]
pub fn copilot_login_cancel() {
    copilot::cancel_login();
}

// The kit's mock HTTP server (it sends recorded streams in small chunks), for the tests.
// Formatted by the kit (its own `rustfmt.toml`), not here.
#[cfg(test)]
#[allow(dead_code)]
#[rustfmt::skip]
#[path = "../../vendor/bestiaire/crates/bestiaire-ai/tests/mock/mod.rs"]
mod mock;

#[cfg(test)]
mod tests {
    use std::sync::Mutex;
    use std::time::Duration;

    use bestiaire_ai::{Message, RetryPolicy, StopReason, Tool, ToolResult};
    use bestiaire_secrets::MemoryStore;
    use serde_json::json;

    use super::*;
    use crate::ai::mock;

    const TOOL: &str =
        include_str!("../../vendor/bestiaire/crates/bestiaire-ai/fixtures/anthropic/tool.sse");
    const TEXT: &str =
        include_str!("../../vendor/bestiaire/crates/bestiaire-ai/fixtures/anthropic/text.sse");

    fn service(base: &str, store: Arc<MemoryStore>) -> Ai {
        let client = AiClient::with_config(AppIdentity::new("Baku", "test"), |c| c.no_proxy())
            .unwrap()
            .with_retry(RetryPolicy::NONE)
            .with_base_url(Provider::Anthropic, format!("{base}/v1"));
        Ai::new(client, store)
    }

    fn read_file() -> Tool {
        Tool {
            name: "read_file".into(),
            description: "Reads a file of the workspace".into(),
            input_schema: json!({
                "type": "object",
                "properties": { "path": { "type": "string" } },
                "required": ["path"],
            }),
        }
    }

    /// Two turns through the wrapper: a tool call, then the answer after its result; every
    /// event reaches the UI tagged with its request id, the key comes from the keychain.
    #[tokio::test]
    async fn conversation_with_a_tool_through_the_wrapper() {
        let (base, log) = mock::serve(vec![(
            "POST /v1/messages",
            vec![
                mock::Reply::sse(TOOL, 9, Duration::from_millis(1)),
                mock::Reply::sse(TEXT, 32, Duration::from_millis(1)),
            ],
        )])
        .await;
        let store = Arc::new(MemoryStore::default());
        let state = AiState::with(service(&base, store.clone()));
        let ai = state.get().unwrap();
        ai.set_key(Provider::Anthropic, Some("sk-ant-baku"))
            .unwrap();
        assert!(ai.key_status().unwrap().anthropic_key);

        let target = Target::new(Provider::Anthropic, "");
        let mut request = Request {
            system: "You help in an IDE.".into(),
            messages: vec![Message::user("What does main.rs do?")],
            tools: vec![read_file()],
            max_tokens: 1000,
            effort: Default::default(),
        };
        let chunks = Mutex::new(Vec::new());
        let reply = stream(&ai, "op-1", &target, &request, |c| {
            chunks.lock().unwrap().push(c)
        })
        .await
        .unwrap();
        assert_eq!(reply.stop, StopReason::ToolUse);
        assert_eq!(reply.tool_calls[0].name, "read_file");
        let chunks = chunks.into_inner().unwrap();
        assert!(chunks.iter().all(|c| c.op_id == "op-1"));
        assert!(chunks
            .iter()
            .any(|c| matches!(&c.event, StreamEvent::ToolCall(call) if call.name == "read_file")));
        let json = serde_json::to_value(&chunks[0]).unwrap();
        assert_eq!(json["opId"], "op-1");
        assert!(json["event"]["type"].is_string());

        request.messages.push(reply.message());
        request.messages.push(Message::tool_results([ToolResult {
            id: reply.tool_calls[0].id.clone(),
            name: "read_file".into(),
            content: "fn main() {}".into(),
            is_error: false,
        }]));
        let texts = Mutex::new(String::new());
        let reply = stream(&ai, "op-2", &target, &request, |c| {
            if let StreamEvent::Text { text } = c.event {
                texts.lock().unwrap().push_str(&text);
            }
        })
        .await
        .unwrap();
        assert_eq!(reply.stop, StopReason::End);
        assert_eq!(texts.into_inner().unwrap(), reply.text);
        state.stop_all();
        assert!(state.running().is_empty());
        let log = log.lock().unwrap();
        assert_eq!(log.len(), 2);
        assert_eq!(log[0].header("x-api-key"), Some("sk-ant-baku"));
        assert_eq!(log[0].header("user-agent"), Some("Baku/test"));
        assert_eq!(log[1].json()["messages"].as_array().unwrap().len(), 3);
    }

    #[tokio::test]
    async fn missing_key_and_policy() {
        let state = AiState::with(service("http://127.0.0.1:9", Arc::default()));
        let ai = state.get().unwrap();
        let request = Request::from(bestiaire_ai::Prompt::new("s", "u"));
        let target = Target::new(Provider::Openai, "");
        let error = stream(&ai, "op", &target, &request, |_| {})
            .await
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::AiKeyMissing);
        assert_eq!(
            serde_json::to_value(&error).unwrap(),
            json!({ "code": "aiKeyMissing", "subject": "OpenAI" })
        );
        // The policy variable is Baku's.
        let policy = Policy {
            variable: Some(POLICY_VARIABLE),
            ..Policy::parse(Some("off"))
        };
        assert_eq!(
            policy
                .check(Provider::Local)
                .unwrap_err()
                .subject
                .as_deref(),
            Some("BAKU_AI")
        );
    }
}
