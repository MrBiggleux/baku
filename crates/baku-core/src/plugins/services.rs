//! Core services a plugin can call (`services.call(service, method, params)` of the API), so that
//! work Baku already does in Rust is not written again in JavaScript: reading SARIF logs today,
//! the Bestiaire kit's connectors (Jira, Confluence, GitHub, webhooks, issue #49) next.
//!
//! **Permission model.** A service is reached only if the plugin's approved permissions name it
//! (`permissions.services`), and a service that is not `public` only by a built-in plugin
//! (shipped and signed with Baku). A service acts *as the plugin*: it gets the plugin's
//! `ActivePlugin` and must check every host it reaches against its `network` permission
//! (`Permissions::check_url`), read only the plugin's own keychain entries
//! (`Permissions::check_secret`, `plugin:<id>:<name>`) and the workspace only with its
//! `workspace` permission. So a service never widens what the user approved: it only moves
//! the work into the core.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{json, Value};

use super::registry::{ActivePlugin, PluginSource};
use crate::{Error, ErrorCode};

/// What a service call knows besides its parameters.
pub struct ServiceContext<'a> {
    pub plugin: &'a ActivePlugin,
    /// Root of the workspace the call is about.
    pub root: Option<&'a Path>,
    /// Cache folder of the plugin for that workspace.
    pub cache: Option<PathBuf>,
}

pub trait PluginService: Send + Sync {
    fn name(&self) -> &'static str;
    /// Usable by third-party plugins; otherwise by built-in plugins only.
    fn public(&self) -> bool;
    /// Runs on a blocking thread of the Tauri layer.
    fn call(&self, context: &ServiceContext, method: &str, params: Value) -> Result<Value, Error>;
}

#[derive(Clone, Default)]
pub struct Services {
    services: HashMap<&'static str, Arc<dyn PluginService>>,
}

impl Services {
    /// The services of the core (`sarif`).
    pub fn with_defaults() -> Self {
        let mut services = Self::default();
        services.register(Arc::new(SarifService));
        services
    }

    pub fn register(&mut self, service: Arc<dyn PluginService>) {
        self.services.insert(service.name(), service);
    }

    /// Checks the permission, then calls the service.
    pub fn call(
        &self,
        context: &ServiceContext,
        service: &str,
        method: &str,
        params: Value,
    ) -> Result<Value, Error> {
        context.plugin.permissions.check_service(service)?;
        let found = self
            .services
            .get(service)
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(service))?;
        if !found.public() && context.plugin.source != PluginSource::Builtin {
            return Err(Error::new(ErrorCode::PluginDenied)
                .subject(service)
                .detail("services: built-in plugins only"));
        }
        found.call(context, method, params)
    }
}

/// Largest SARIF log read.
const MAX_SARIF_BYTES: u64 = 512 * 1024 * 1024;

/// `sarif.read { path, area }`: a SARIF log of the workspace (`workspace` permission) or of the
/// plugin's cache folder, as findings (`sarif::parse`).
struct SarifService;

impl PluginService for SarifService {
    fn name(&self) -> &'static str {
        "sarif"
    }

    fn public(&self) -> bool {
        true
    }

    fn call(&self, context: &ServiceContext, method: &str, params: Value) -> Result<Value, Error> {
        if method != "read" {
            return Err(Error::new(ErrorCode::NotFound).subject(format!("sarif.{method}")));
        }
        let path = params
            .get("path")
            .and_then(Value::as_str)
            .ok_or_else(|| Error::new(ErrorCode::InvalidData).subject("path"))?;
        let root = context
            .root
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject("workspace"))?;
        let file = match params.get("area").and_then(Value::as_str) {
            Some("cache") => {
                let cache = context
                    .cache
                    .as_deref()
                    .ok_or_else(|| Error::new(ErrorCode::NotFound).subject("cache"))?;
                crate::files::resolve_inside(cache, path)?
            }
            _ => {
                context.plugin.permissions.check_workspace(false)?;
                crate::files::resolve_inside(root, path)?
            }
        };
        let size = std::fs::metadata(&file)
            .map_err(|e| Error::from(e).subject(path))?
            .len();
        if size > MAX_SARIF_BYTES {
            return Err(Error::new(ErrorCode::TooLarge).subject(path));
        }
        let text = std::fs::read_to_string(&file).map_err(|e| Error::from(e).subject(path))?;
        let batch = super::sarif::parse(&text, root)?;
        Ok(json!(batch))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plugins::manifest::Manifest;
    use crate::plugins::permissions::{Permissions, WorkspaceAccess};

    fn plugin(source: PluginSource, permissions: Permissions) -> ActivePlugin {
        let text = crate::plugins::registry::tests::hello("acme.x", &[]).to_string();
        let manifest = Manifest::parse(&text, "0.1.0").unwrap();
        ActivePlugin {
            manifest,
            dir: PathBuf::from("/plugins/acme.x"),
            source,
            permissions,
            settings: Default::default(),
        }
    }

    struct Private;
    impl PluginService for Private {
        fn name(&self) -> &'static str {
            "jira"
        }
        fn public(&self) -> bool {
            false
        }
        fn call(&self, _: &ServiceContext, _: &str, _: Value) -> Result<Value, Error> {
            Ok(json!("ok"))
        }
    }

    #[test]
    fn a_service_needs_its_permission_and_private_ones_a_built_in_plugin() {
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(
            temp.path().join("out.sarif"),
            r#"{"runs":[{"tool":{"driver":{"rules":[{"id":"r"}]}},"results":[{"ruleId":"r","message":{"text":"m"}}]}]}"#,
        )
        .unwrap();
        let mut services = Services::with_defaults();
        services.register(Arc::new(Private));
        let call = |p: &ActivePlugin, service: &str, area: &str| {
            let context = ServiceContext {
                plugin: p,
                root: Some(temp.path()),
                cache: Some(temp.path().to_owned()),
            };
            services.call(
                &context,
                service,
                "read",
                json!({ "path": "out.sarif", "area": area }),
            )
        };
        let none = plugin(PluginSource::User, Permissions::default());
        assert_eq!(
            call(&none, "sarif", "cache").unwrap_err().code,
            ErrorCode::PluginDenied
        );
        let sarif = plugin(
            PluginSource::User,
            Permissions {
                services: vec!["sarif".into(), "jira".into()],
                ..Permissions::default()
            },
        );
        let batch = call(&sarif, "sarif", "cache").unwrap();
        assert_eq!(batch["findings"][0]["message"], "m");
        // Reading the workspace needs the workspace permission.
        assert_eq!(
            call(&sarif, "sarif", "workspace").unwrap_err().code,
            ErrorCode::PluginDenied
        );
        let reader = plugin(
            PluginSource::User,
            Permissions {
                services: vec!["sarif".into()],
                workspace: Some(WorkspaceAccess::Read),
                ..Permissions::default()
            },
        );
        assert!(call(&reader, "sarif", "workspace").is_ok());
        // A private service: built-in plugins only.
        assert_eq!(
            call(&sarif, "jira", "x").unwrap_err().code,
            ErrorCode::PluginDenied
        );
        let builtin = plugin(PluginSource::Builtin, sarif.permissions.clone());
        assert_eq!(call(&builtin, "jira", "x").unwrap(), json!("ok"));
    }
}
