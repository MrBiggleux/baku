//! Retargeting of a solution (issue #36): the `project/frameworks` and `project/retarget`
//! methods of the workspace host (`dotnet/Baku.WorkspaceHost/Retarget.cs`, shapes mirrored by
//! `src/lib/retarget/types.ts`). The host finds where each framework is defined and writes the
//! changes all or nothing (package updates and `packages.config` included); the packages are
//! checked against the new frameworks by `nuget/frameworkCheck` (the NuGet manager's calls).

use std::path::Path;
use std::time::Duration;

use serde_json::{json, Value};

use crate::{Error, ErrorCode};

/// Where the frameworks of projects are defined.
pub const FRAMEWORKS: &str = "project/frameworks";
/// Writes the new frameworks.
pub const RETARGET: &str = "project/retarget";

/// Keys of a retargeting request that reach the host (anything else is dropped).
const REQUEST_KEYS: [&str; 3] = ["changes", "packageUpdates", "globalJsonVersion"];

/// A few seconds per project, more for a large solution.
pub fn frameworks_timeout(projects: usize) -> Duration {
    Duration::from_secs(60 + 2 * projects as u64)
}

/// Package updates may download `packages.config` packages.
pub const RETARGET_TIMEOUT: Duration = Duration::from_secs(600);

/// Parameters of `project/frameworks`: paths relative to the workspace root.
pub fn frameworks_params(projects: &[String], solution: Option<&Path>) -> Value {
    json!({ "projects": projects, "solutionPath": solution })
}

/// Parameters of `project/retarget` from the UI's request (`changes`, `packageUpdates`,
/// `globalJsonVersion`); `invalid-data` without a change.
pub fn retarget_params(request: &Value, solution: Option<&Path>) -> Result<Value, Error> {
    let has_changes = request
        .get("changes")
        .and_then(Value::as_array)
        .is_some_and(|c| !c.is_empty());
    if !has_changes {
        return Err(Error::new(ErrorCode::InvalidData).detail("no change"));
    }
    let mut params = json!({ "solutionPath": solution });
    for key in REQUEST_KEYS {
        if let Some(value) = request.get(key).filter(|v| !v.is_null()) {
            params[key] = value.clone();
        }
    }
    Ok(params)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_the_parameters_of_the_host() {
        let solution = Path::new("/w/Shop.sln");
        assert_eq!(
            frameworks_params(&["src/Api/Api.csproj".into()], Some(solution)),
            json!({ "projects": ["src/Api/Api.csproj"], "solutionPath": "/w/Shop.sln" })
        );
        assert!(frameworks_timeout(100) > frameworks_timeout(1));

        let request = json!({
            "changes": [{ "path": "src/Api/Api.csproj", "frameworks": ["net10.0"] }],
            "packageUpdates": [{ "project": "src/Api/Api.csproj", "id": "Serilog", "version": "4.3.1" }],
            "globalJsonVersion": null,
            "unexpected": true,
        });
        let params = retarget_params(&request, None).unwrap();
        assert_eq!(params["changes"], request["changes"]);
        assert_eq!(params["packageUpdates"], request["packageUpdates"]);
        assert!(params.get("globalJsonVersion").is_none());
        assert!(params.get("unexpected").is_none());
        assert!(params["solutionPath"].is_null());

        assert!(retarget_params(&json!({ "changes": [] }), None).is_err());
        assert!(retarget_params(&json!({}), None).is_err());
    }
}
