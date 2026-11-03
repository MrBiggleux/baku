//! Pure parts of a plugin's network requests (the requests themselves go through the kit's
//! `bestiaire-net` in the Tauri layer): secrets put into header values by the core, and the
//! OAuth 2.0 device authorisation grant (RFC 8628), whose tokens go straight to the keychain.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::permissions::Permissions;
use crate::{Error, ErrorCode};

/// Replaces `{secret:<name>}` in a header value by the plugin's secret (one of its
/// `permissions.secrets`, read with `get(<keychain key>)`): the worker never sees it.
pub fn fill_secrets(
    value: &str,
    plugin: &str,
    permissions: &Permissions,
    get: &dyn Fn(&str) -> Result<Option<String>, Error>,
) -> Result<String, Error> {
    let mut out = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(start) = rest.find("{secret:") {
        out.push_str(&rest[..start]);
        let after = &rest[start + "{secret:".len()..];
        let end = after.find('}').ok_or_else(|| {
            Error::new(ErrorCode::InvalidData)
                .subject("{secret:")
                .detail("unclosed")
        })?;
        let name = &after[..end];
        let key = permissions.check_secret(plugin, name)?;
        let secret = get(&key)?.ok_or_else(|| Error::new(ErrorCode::NotFound).subject(name))?;
        out.push_str(&secret);
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    Ok(out)
}

/// Answer of the device authorisation endpoint, as given to the UI (the device code stays in
/// the core).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceStart {
    pub flow_id: String,
    pub user_code: String,
    pub verification_uri: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verification_uri_complete: Option<String>,
    /// Seconds between two polls.
    pub interval: u64,
    pub expires_in: u64,
}

#[derive(Debug, Deserialize)]
struct DeviceAnswer {
    device_code: String,
    user_code: String,
    #[serde(alias = "verification_url")]
    verification_uri: String,
    verification_uri_complete: Option<String>,
    interval: Option<u64>,
    expires_in: Option<u64>,
}

/// Reads the device authorisation answer: the device code (kept by the core) and what the user
/// sees.
pub fn parse_device_start(flow_id: &str, body: &str) -> Result<(String, DeviceStart), Error> {
    let answer: DeviceAnswer = serde_json::from_str(body).map_err(|e| {
        Error::new(ErrorCode::InvalidData)
            .subject("device_code")
            .detail(e)
    })?;
    if !answer.verification_uri.starts_with("https://") {
        return Err(Error::new(ErrorCode::InvalidData)
            .subject("verification_uri")
            .detail(answer.verification_uri));
    }
    Ok((
        answer.device_code,
        DeviceStart {
            flow_id: flow_id.to_owned(),
            user_code: answer.user_code,
            verification_uri: answer.verification_uri,
            verification_uri_complete: answer
                .verification_uri_complete
                .filter(|u| u.starts_with("https://")),
            interval: answer.interval.unwrap_or(5).clamp(1, 60),
            expires_in: answer.expires_in.unwrap_or(900),
        },
    ))
}

/// State of a device flow after one poll.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum DeviceState {
    Pending,
    /// Poll less often (`interval` + 5 s).
    SlowDown,
    /// The token is in the keychain.
    Done,
    Denied,
    Expired,
}

/// Reads the token endpoint's answer to a poll: the access token when granted.
pub fn parse_device_poll(body: &str) -> Result<(DeviceState, Option<String>), Error> {
    let value: Value = serde_json::from_str(body).map_err(|e| {
        Error::new(ErrorCode::InvalidData)
            .subject("access_token")
            .detail(e)
    })?;
    if let Some(token) = value.get("access_token").and_then(Value::as_str) {
        return Ok((DeviceState::Done, Some(token.to_owned())));
    }
    let state = match value.get("error").and_then(Value::as_str) {
        Some("authorization_pending") => DeviceState::Pending,
        Some("slow_down") => DeviceState::SlowDown,
        Some("access_denied") => DeviceState::Denied,
        Some("expired_token") => DeviceState::Expired,
        other => {
            return Err(Error::new(ErrorCode::Network)
                .subject("access_token")
                .detail(other.unwrap_or("no token")))
        }
    };
    Ok((state, None))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secrets_are_filled_from_the_plugin_namespace_only() {
        let permissions = Permissions {
            secrets: vec!["token".into()],
            ..Permissions::default()
        };
        let get = |key: &str| Ok((key == "plugin:acme.x:token").then(|| "s3cr3t".to_owned()));
        assert_eq!(
            fill_secrets("Bearer {secret:token}", "acme.x", &permissions, &get).unwrap(),
            "Bearer s3cr3t"
        );
        assert_eq!(
            fill_secrets("plain", "acme.x", &permissions, &get).unwrap(),
            "plain"
        );
        assert_eq!(
            fill_secrets("{secret:other}", "acme.x", &permissions, &get)
                .unwrap_err()
                .code,
            ErrorCode::PluginDenied
        );
        assert!(fill_secrets("{secret:token", "acme.x", &permissions, &get).is_err());
        // Declared but not set.
        let empty = |_: &str| Ok(None);
        assert_eq!(
            fill_secrets("{secret:token}", "acme.x", &permissions, &empty)
                .unwrap_err()
                .code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn device_flow_answers() {
        let (code, start) = parse_device_start(
            "f1",
            r#"{"device_code":"dc","user_code":"ABCD-1234","verification_uri":"https://github.com/login/device","interval":5,"expires_in":899}"#,
        )
        .unwrap();
        assert_eq!(code, "dc");
        assert_eq!(start.user_code, "ABCD-1234");
        assert!(parse_device_start(
            "f",
            r#"{"device_code":"d","user_code":"u","verification_uri":"http://x"}"#
        )
        .is_err());
        assert_eq!(
            parse_device_poll(r#"{"error":"authorization_pending"}"#).unwrap(),
            (DeviceState::Pending, None)
        );
        assert_eq!(
            parse_device_poll(r#"{"access_token":"gho_x","token_type":"bearer"}"#).unwrap(),
            (DeviceState::Done, Some("gho_x".into()))
        );
        assert_eq!(
            parse_device_poll(r#"{"error":"access_denied"}"#).unwrap().0,
            DeviceState::Denied
        );
    }
}
