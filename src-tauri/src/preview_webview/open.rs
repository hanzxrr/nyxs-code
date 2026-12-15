//! Opening a tab's website in a webview of its own.

use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl};

use super::address::{report_nav, watch_address};
use super::agent::AGENT_JS;
use super::layers::{dim_of, shadows_of, DIM_JS, SHADOWS_JS};
use super::lifecycle::{claim, place};
use super::page_messages::{watch_keys, watch_messages};
use super::pages::{find, tab_lock, with_pages, Page, SEQ};
use super::profiles::{enable_password_manager, profile_key, with_profile, PRIVATE};
use super::scheme::apply_scheme;

const LABEL: &str = "preview-ext";

/// The address a popup navigates to when its page calls `window.close()`: WebKit asks the view's
/// UI delegate to close the window, and nothing there closes the app's, so the popup's guard
/// closes it instead (see `POPUP_CLOSE_JS` and `open_popup`).
#[cfg(any(target_os = "macos", test))]
const POPUP_CLOSE_URL: &str = "nyxs-popup://close";

/// Runs in every page of a tab, and so in every popup it opens (they share the tab's
/// configuration): a window the page didn't open has nowhere to close to, as in a browser, so
/// only a popup replaces `window.close`.
const POPUP_CLOSE_JS: &str = r#"if (window.opener) {
  window.close = function () { location.replace("nyxs-popup://close"); };
}"#;

/// Numbers the popups' labels, so each one has a window of its own.
#[cfg(target_os = "macos")]
static POPUP_SEQ: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// What a browser tab says it is on macOS. WKWebView's own user agent has no `Version/… Safari/…`
/// part, and Google's sites take it for an outdated browser: YouTube Music answered "Tu navegador
/// está obsoleto" without its player, so music never searched or played on a Mac. It is Safari's
/// engine, so it says it's Safari (whose macOS version is frozen at 10_15_7 in its user agent).
#[cfg(target_os = "macos")]
const MAC_SAFARI_UA: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn preview_open(
    app: AppHandle,
    tab: String,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    profile: Option<String>,
    hidden: Option<bool>,
    nav: Option<u64>,
    focus: Option<bool>,
) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|e| e.to_string())?;
    let profile = profile_key(profile);
    let nav = nav.unwrap_or(0);
    // A page the agent of a chat in the background opens: it loads out of sight, so it never
    // shows over the chat the user is looking at.
    let hidden = hidden.unwrap_or(false);
    // A new webview takes the keyboard by default: the app's page gets `blur` and what the user
    // is typing stops reaching it. A page nobody looks at (hidden, or the music player's, placed
    // off the window) must leave it where it is.
    let focus = focus.unwrap_or(!hidden);
    claim(&tab);
    // A call that waited finds the page the one before it made, and only moves it.
    let lock = tab_lock(&tab);
    let _turn = lock.lock().await;

    if let Some(wv) = find(&app, &tab) {
        let (same_profile, same_url) = with_pages(|pages| {
            pages
                .get(&tab)
                .map(|p| (p.profile == profile, p.url == url))
                .unwrap_or((false, false))
        });
        if same_profile {
            // Showing the tab again keeps wherever the user browsed to; only a new address
            // navigates. The page's own navigations keep `url` current, so the tab following
            // them never makes it load again.
            if !same_url {
                wv.navigate(parsed).map_err(|e| e.to_string())?;
            }
            with_pages(|pages| {
                if let Some(p) = pages.get_mut(&tab) {
                    p.url = url.clone();
                    p.nav = nav;
                }
            });
            if hidden {
                crate::preview_memory::opened_hidden(&wv);
                return Ok(());
            }
            place(&wv, x, y, width, height)?;
            crate::preview_memory::shown(&wv);
            wv.show().map_err(|e| e.to_string())?;
            return Ok(());
        }
        // The cookie setting changed: start over with the other profile.
        let _ = wv.close();
        with_pages(|pages| pages.remove(&tab));
    }

    let window = app
        .get_window("main")
        .ok_or_else(|| "no main window".to_string())?;
    let label = {
        let mut seq = SEQ.lock().unwrap_or_else(|e| e.into_inner());
        *seq += 1;
        format!("{LABEL}-{}", *seq)
    };
    // Every document starts with the agent's bridge, so console output is kept from the first
    // line and the agent can drive the site. It runs as the app's own script, outside the
    // site's CSP, and gives the site no way to reach Nyxs.
    // It starts blank and navigates once the color scheme is set: sites like Google pick light
    // or dark on the server from the first request, which would otherwise carry the window's.
    let blank = Url::parse("about:blank").map_err(|e| e.to_string())?;
    let music = tab == crate::music::MUSIC_TAB;
    let mut builder = WebviewBuilder::new(&label, WebviewUrl::External(blank))
        .focused(focus)
        // Where the DevTools protocol follows the page's requests, the bridge leaves the
        // page's fetch and XMLHttpRequest alone (see preview_cdp.rs).
        .initialization_script(format!(
            "window.__nyxsDoc = Math.random().toString(36).slice(2);
window.__nyxsNative = {};
{AGENT_JS}
{POPUP_CLOSE_JS}",
            crate::preview_cdp::AVAILABLE
        ))
        // Websites, and the user's own address bar, stay off the app's protocols: Tauri would
        // treat a page there as the app itself (see `nav_guard`).
        .on_navigation(|url| {
            let ok = crate::nav_guard::site_may_open(url);
            if !ok {
                log::warn!(
                    "blocked a browser tab from navigating to {}",
                    log_origin(url.as_str())
                );
            }
            ok
        })
        .on_new_window({
            use tauri::Emitter;
            let app = app.clone();
            let tab = tab.clone();
            move |url, features| match new_window_choice(&url, features.size().is_some()) {
                NewWindow::Popup => open_popup(&app, &url, features),
                NewWindow::NewTab => {
                    // The browser's view opens it in a tab of its own (PreviewView).
                    let _ = app.emit(
                        "preview-new-tab",
                        serde_json::json!({ "tab": tab, "url": url.as_str() }),
                    );
                    tauri::webview::NewWindowResponse::Deny
                }
                NewWindow::Refuse => {
                    log::warn!(
                        "blocked a browser tab from opening a window on {}",
                        log_origin(url.as_str())
                    );
                    tauri::webview::NewWindowResponse::Deny
                }
            }
        })
        // A page that loads while a dialog is open (reloaded for the theme, or navigating on its
        // own) would come up bright beside the dimmed app.
        .on_page_load(move |wv, payload| {
            // The music page loads once; loading again means its song went with the old document.
            if music {
                let at = log_origin(payload.url().as_str());
                match payload.event() {
                    tauri::webview::PageLoadEvent::Started => {
                        log::info!("[music] its page starts loading {at}")
                    }
                    tauri::webview::PageLoadEvent::Finished => {
                        log::info!("[music] its page loaded {at}")
                    }
                }
            }
            if payload.event() != tauri::webview::PageLoadEvent::Finished {
                // The old document's requests won't finish now.
                crate::preview_cdp::with_net(wv.label(), |net| net.new_document());
                return;
            }
            let alpha = dim_of(wv.label());
            if alpha > 0.0 {
                let _ = wv.eval(format!("{DIM_JS}({alpha});"));
            }
            let shadows = shadows_of(wv.label());
            if !shadows.is_empty() {
                let _ = wv.eval(format!("{SHADOWS_JS}({shadows});"));
            }
            // A link, a form or a redirect took the page somewhere: the tab's address follows.
            report_nav(&wv);
        });
    if profile == PRIVATE {
        builder = builder.incognito(true);
    } else {
        builder = with_profile(&app, builder, &profile)?;
    }
    #[cfg(target_os = "macos")]
    {
        builder = builder.user_agent(MAC_SAFARI_UA);
    }
    log::info!(
        "preview_open: creating child webview ({profile}) for {} at ({x},{y}) {width}x{height}",
        log_origin(&url)
    );
    // Off the window while it is hidden, so it doesn't flash before hide() takes effect.
    let position = if hidden {
        LogicalPosition::new(-(width + 100.0), -(height + 100.0))
    } else {
        LogicalPosition::new(x, y)
    };
    let opening = crate::stall_watch::doing("open-browser-page");
    let wv = window
        .add_child(builder, position, LogicalSize::new(width, height))
        .map_err(|e| {
            log::error!("preview_open add_child failed: {e}");
            e.to_string()
        })?;
    drop(opening);
    if profile != PRIVATE {
        super::warm::opened(&app, &profile);
    }
    if hidden {
        let _ = wv.hide();
        crate::preview_memory::opened_hidden(&wv);
    }
    // Both go through the event loop in order, so the scheme is in place before the request.
    apply_scheme(&wv);
    // A private tab keeps nothing, passwords included.
    if profile != PRIVATE {
        enable_password_manager(&wv);
    }
    watch_address(&wv);
    watch_keys(&wv);
    watch_messages(&wv);
    #[cfg(target_os = "macos")]
    if let Some(main) = app.get_webview("main") {
        use tauri::Emitter;
        let app = app.clone();
        let page = wv.clone();
        let _ = main.with_webview(move |main| {
            let main = main.inner() as usize;
            let _ = page.with_webview(move |page| unsafe {
                super::mac_holes::watch_pointer(
                    main as *mut _,
                    page.inner(),
                    Box::new(move || {
                        let _ = app.emit_to("main", "preview-pointer", ());
                    }),
                );
            });
        });
    }
    #[cfg(windows)]
    {
        crate::preview_cdp::watch_network(&wv);
        crate::stall_watch::watch_page_process(
            &wv,
            if music {
                "the music page"
            } else {
                "a browser tab"
            },
        );
        crate::preview_tools::watch(&wv);
        crate::preview_frames::watch(&wv);
    }
    wv.navigate(parsed).map_err(|e| e.to_string())?;
    with_pages(|pages| {
        pages.insert(
            tab,
            Page {
                label,
                profile,
                url,
                nav,
                dim: 0.0,
                shadows: String::new(),
                key: None,
            },
        )
    });
    Ok(())
}

/// What a page's `window.open` or `target="_blank"` link gets in a browser tab. Without an
/// answer WebView2 drops it, so the click did nothing.
#[derive(Debug, PartialEq)]
enum NewWindow {
    /// A real popup, related to the page (`window.opener`), as sign-in and payment flows need:
    /// it closes itself when done.
    Popup,
    /// The address opens in a new tab of the browser, next to this one.
    NewTab,
    Refuse,
}

fn new_window_choice(url: &Url, sized: bool) -> NewWindow {
    if !crate::nav_guard::site_may_open(url) {
        return NewWindow::Refuse;
    }
    let blank = url.as_str() == "about:blank";
    // A window the page asked a size for, or one it opens empty to fill later, is the popup a
    // sign-in or payment flow needs; without features it's the new tab a link opens. WebView2
    // makes the popup's window itself on Windows, and the app makes it on macOS (see
    // `open_popup`); Linux, without `Create`, gets a tab and the page gets no window back.
    if cfg!(any(windows, target_os = "macos")) && (sized || blank) {
        return NewWindow::Popup;
    }
    if blank {
        NewWindow::Refuse
    } else {
        NewWindow::NewTab
    }
}

/// Opens the window a page asked for with `window.open`: a real popup, related to the page
/// (`window.opener`), which sign-in and payment flows use to talk back to it and close
/// themselves.
fn open_popup<R: tauri::Runtime>(
    app: &AppHandle<R>,
    url: &Url,
    features: tauri::webview::NewWindowFeatures,
) -> tauri::webview::NewWindowResponse<R> {
    // WebView2 makes it: a window of its own, with none of the app's scripts or protocols in it.
    #[cfg(windows)]
    {
        let _ = (app, url, features);
        tauri::webview::NewWindowResponse::Allow
    }
    // Elsewhere the app makes it, so that it passes the same guard as the tab it came from.
    #[cfg(target_os = "macos")]
    {
        let n = POPUP_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let label = format!("preview-popup-{n}");
        // The opener's own webview configuration, as WebKit demands of the webview it gets
        // back: the popup shares the tab's cookies and data store, and stays private with it.
        let closing = app.clone();
        let guard_label = label.clone();
        // It starts blank because WebKit itself loads the address in the webview it gets back:
        // loading it here too would spend a sign-in's one-time address twice.
        let Ok(blank) = Url::parse("about:blank") else {
            return tauri::webview::NewWindowResponse::Deny;
        };
        let builder = tauri::WebviewWindowBuilder::new(app, &label, WebviewUrl::External(blank))
            .window_features(features)
            .title(url.host_str().unwrap_or("Nyxs"))
            .user_agent(MAC_SAFARI_UA)
            .on_document_title_changed(|window, title| {
                let _ = window.set_title(&title);
            })
            .on_navigation(move |url| {
                if is_popup_close(url) {
                    // Close it off this callback: taking the window away here would pull its
                    // webview out from under WebKit, which is asking this very question.
                    if let Some(window) = closing.get_webview_window(&guard_label) {
                        std::thread::spawn(move || {
                            let _ = window.close();
                        });
                    }
                    return false;
                }
                crate::nav_guard::site_may_open(url)
            });
        match builder.build() {
            Ok(window) => {
                log::info!(
                    "preview_open: opened a page's window for {}",
                    log_origin(url.as_str())
                );
                tauri::webview::NewWindowResponse::Create { window }
            }
            Err(e) => {
                log::error!("preview_open: couldn't open a page's window: {e}");
                tauri::webview::NewWindowResponse::Deny
            }
        }
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (app, url, features);
        tauri::webview::NewWindowResponse::Deny
    }
}

/// Whether a navigation is a popup's page asking to be closed (see `POPUP_CLOSE_JS`).
#[cfg(any(target_os = "macos", test))]
fn is_popup_close(url: &Url) -> bool {
    url.as_str() == POPUP_CLOSE_URL
}

/// A tab's address as the log keeps it: its origin alone. The path, query and fragment can
/// carry sign-in codes, magic links or what the user looked at; support doesn't need them.
fn log_origin(url: &str) -> String {
    match Url::parse(url) {
        Ok(u) if u.has_host() => u.origin().ascii_serialization(),
        Ok(u) => format!("{}:", u.scheme()),
        Err(_) => "(not an address)".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_window_opens_where_it_can_work() {
        let url = |s: &str| Url::parse(s).unwrap();
        // A `target="_blank"` link or a bare `window.open(url)`: a new tab.
        assert_eq!(
            new_window_choice(&url("https://example.com/terms"), false),
            NewWindow::NewTab
        );
        // A sign-in or payment popup needs `window.opener`: a real popup where it's safe.
        let popup = new_window_choice(&url("https://accounts.google.com/o/oauth2"), true);
        let blank = new_window_choice(&url("about:blank"), false);
        if cfg!(any(windows, target_os = "macos")) {
            assert_eq!((popup, blank), (NewWindow::Popup, NewWindow::Popup));
        } else {
            assert_eq!((popup, blank), (NewWindow::NewTab, NewWindow::Refuse));
        }
        // Never the app's own protocols.
        assert_eq!(
            new_window_choice(&url("tauri://localhost/"), true),
            NewWindow::Refuse
        );
    }

    #[test]
    fn only_its_own_address_closes_a_popup() {
        let url = |s: &str| Url::parse(s).unwrap();
        assert!(is_popup_close(&url(POPUP_CLOSE_URL)));
        assert!(POPUP_CLOSE_JS.contains(POPUP_CLOSE_URL));
        assert!(!is_popup_close(&url("https://accounts.google.com/close")));
        assert!(!is_popup_close(&url("about:blank")));
    }

    #[test]
    fn logs_a_tabs_origin_only() {
        assert_eq!(
            log_origin("https://login.example.com:8443/magic?token=abc#x"),
            "https://login.example.com:8443"
        );
        assert_eq!(log_origin("file:///C:/Users/ana/page.html"), "file:");
        assert_eq!(log_origin("data:text/html,<b>secret</b>"), "data:");
        assert_eq!(log_origin("not a url"), "(not an address)");
    }
}
