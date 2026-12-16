//! The native webview of each browser tab: which tab has which page, and where it is.

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::{AppHandle, Manager};

/// The native webview that shows external sites in one browser tab, the cookie profile it was
/// built with and the address the tab last asked for. A different profile needs a new webview,
/// so each one gets a fresh label.
pub(super) struct Page {
    pub(super) label: String,
    pub(super) profile: String,
    /// Where the page is: the address the tab asked for, then wherever the site took it.
    pub(super) url: String,
    /// The tab's number for its latest navigation (see `preview_open`), sent back with every
    /// report so the tab can drop one about a page it already left.
    pub(super) nav: u64,
    /// How dark the page is drawn under one of the app's dialogs (0 when none is open). The
    /// layer lives in the document, so every new one gets it again.
    pub(super) dim: f64,
    /// The shadows the page draws around its holes (see `shadows_arg`), "" when it has none.
    /// They live in the document too.
    pub(super) shadows: String,
    /// The last key pressed with Ctrl in the page, as WebView2 itself saw it: the app shortcut
    /// the page reports is this key.
    #[cfg_attr(not(windows), allow(dead_code))]
    pub(super) key: Option<super::page_messages::RealKey>,
}

/// One webview per tab, so a tab in the background keeps its page alive like a real browser.
static PAGES: Mutex<Option<HashMap<String, Page>>> = Mutex::new(None);

pub(super) static SEQ: Mutex<u32> = Mutex::new(0);

type TabLock = std::sync::Arc<tauri::async_runtime::Mutex<()>>;

/// Opening and closing a tab take turns. A webview takes a while to make (a profile's first move
/// into the app's WebView2 took 37 s), and the panel asks again with new bounds meanwhile: each
/// of those calls found no page yet and made another webview, left showing over the app.
/// Moves and pictures of the page take turns too (`preview_set_bounds`, `capture_rgba`).
static TAB_LOCKS: Mutex<Option<HashMap<String, TabLock>>> = Mutex::new(None);

pub(super) fn tab_lock(tab: &str) -> TabLock {
    TAB_LOCKS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_with(HashMap::new)
        .entry(tab.to_string())
        .or_default()
        .clone()
}

pub(super) fn with_pages<R>(f: impl FnOnce(&mut HashMap<String, Page>) -> R) -> R {
    f(PAGES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_with(HashMap::new))
}

pub(super) fn page_webviews(app: &AppHandle) -> Vec<tauri::Webview> {
    let labels: Vec<String> = with_pages(|pages| pages.values().map(|p| p.label.clone()).collect());
    labels.iter().filter_map(|l| app.get_webview(l)).collect()
}

pub(crate) fn find(app: &AppHandle, tab: &str) -> Option<tauri::Webview> {
    let label = with_pages(|pages| pages.get(tab).map(|p| p.label.clone()))?;
    app.get_webview(&label)
}
