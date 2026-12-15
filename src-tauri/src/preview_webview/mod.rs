//! The built-in browser's tabs: a native webview per tab for external sites, drawn over the
//! app's window (local pages show in an iframe of the app instead).

mod address;
mod agent;
mod capture;
mod clear_data;
mod default_browser;
mod layers;
mod lifecycle;
#[cfg(target_os = "macos")]
mod mac_holes;
mod open;
mod page_messages;
mod pages;
mod profiles;
mod scheme;
mod warm;

pub use address::*;
pub use agent::*;
pub use capture::*;
pub use clear_data::*;
pub use default_browser::*;
pub use layers::*;
pub use lifecycle::*;
pub use open::*;
pub(crate) use pages::find;
pub(crate) use profiles::cookie_keeper;
pub use scheme::*;
pub use warm::*;
