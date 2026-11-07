//! Windows Workflow Foundation 3 migration assistant (ADR 0020): the workflow model of a
//! project read statically by `dotnet/Baku.Wf3` (decisions W2 to W4). The detection of WF3
//! projects at load is in [`crate::dotnet::wf3`]; this module runs the reader and checks its
//! output. Mirrored in `src/lib/wf3/types.ts` (camelCase, enums in kebab-case).

pub mod model;
pub mod reader;

pub use model::*;
pub use reader::{convert, hosts, read, CONVERT_TIMEOUT, READER_DLL, READ_TIMEOUT};
