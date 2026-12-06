//! Claude Code as a provider. Everything public is re-exported here, so `agent::<name>` keeps
//! working, including the hidden `__cmd__*` items `#[tauri::command]` generates for
//! `generate_handler!`.

mod args;
mod install;
mod probe;
mod remote;
mod runs;
mod sandbox;
mod sink;
mod task_output;

pub use install::*;
pub(crate) use install::{locate_claude, open_terminal};
pub use probe::*;
pub(crate) use probe::{claude_access_token, with_login_refresh_held};
pub use remote::*;
pub use runs::*;
pub use sandbox::*;
pub use task_output::*;
