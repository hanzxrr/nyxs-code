//! What a page tells the app: a press on the dimmed page, and the app shortcuts typed in it.

#[cfg(any(windows, test))]
use std::time::{Duration, Instant};

#[cfg(windows)]
use tauri::Manager;

#[cfg(windows)]
use super::pages::with_pages;

/// An app shortcut typed in the page, as the agent bridge reports it (see preview_agent.js).
#[cfg(any(windows, test))]
#[derive(Clone, Debug, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PageKey {
    key: String,
    code: String,
    key_code: u32,
    #[serde(default)]
    shift_key: bool,
    #[serde(default)]
    ctrl_key: bool,
    #[serde(default)]
    meta_key: bool,
}

/// What a page can tell the app through WebView2's page messages.
#[cfg(any(windows, test))]
#[derive(Debug, PartialEq)]
enum PageMessage {
    /// A press on the dim layer (see preview_dim.js).
    Backdrop,
    /// An app shortcut the page left alone.
    Key(PageKey),
}

/// Reads a page message. Only WebView2 delivers them here, so it exists on Windows (and for its
/// test everywhere).
#[cfg(any(windows, test))]
fn page_message(json: &str) -> Option<PageMessage> {
    let v = serde_json::from_str::<serde_json::Value>(json).ok()?;
    match v.get("nyxs")?.as_str()? {
        "backdrop" => Some(PageMessage::Backdrop),
        "key" => serde_json::from_value(v).ok().map(PageMessage::Key),
        _ => None,
    }
}

/// How long after WebView2 saw a key the page's report of it still counts. The page reports it
/// once its own handlers are done with it, a moment later.
#[cfg(any(windows, test))]
const KEY_WINDOW: Duration = Duration::from_secs(1);

/// Whether the page's report of a shortcut stands for a key the user really pressed: the last
/// key WebView2 saw with Ctrl held in that page, a moment ago. A script can post any message,
/// but not press keys, so a site can't work the app's shortcuts on its own.
#[cfg(any(windows, test))]
fn real_key(seen: Option<(u32, Instant)>, key: &PageKey, now: Instant) -> bool {
    key.ctrl_key
        && seen.is_some_and(|(vk, at)| vk == key.key_code && now.duration_since(at) <= KEY_WINDOW)
}

/// Notes each key pressed with Ctrl in the page, before the page gets it, so `watch_messages`
/// can tell a real shortcut from a message a script made up.
pub(super) fn watch_keys(wv: &tauri::Webview) {
    #[cfg(windows)]
    {
        use webview2_com::AcceleratorKeyPressedEventHandler;
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            COREWEBVIEW2_KEY_EVENT_KIND, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
        };
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL};
        let label = wv.label().to_string();
        let _ = wv.with_webview(move |pw| unsafe {
            let mut token = Default::default();
            let _ = pw.controller().add_AcceleratorKeyPressed(
                &AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else { return Ok(()) };
                    let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
                    let mut vk = 0u32;
                    // The page's keys arrive from WebView2's own process, so this thread's key
                    // state doesn't have them: Ctrl is read from the keyboard itself.
                    if args.KeyEventKind(&mut kind).is_err()
                        || kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
                        || args.VirtualKey(&mut vk).is_err()
                        || GetAsyncKeyState(VK_CONTROL as i32) >= 0
                    {
                        return Ok(());
                    }
                    with_pages(|pages| {
                        if let Some(p) = pages.values_mut().find(|p| p.label == label) {
                            p.key = Some((vk, Instant::now()));
                        }
                    });
                    Ok(())
                })),
                &mut token,
            );
        });
    }
    #[cfg(not(windows))]
    let _ = wv;
}

/// What the page tells the app. A press on the dimmed page around one of the app's dialogs is a
/// press on the dialog's backdrop: the tab is told (`preview-backdrop`) and does what the
/// backdrop does, only while the page is dimmed, so a page can't reach the app when no dialog
/// is open. An app shortcut the page left alone (`preview-key`) is done by the app, as if typed
/// there, once `real_key` confirms the user pressed it.
pub(super) fn watch_messages(wv: &tauri::Webview) {
    #[cfg(windows)]
    {
        use tauri::Emitter;
        use webview2_com::WebMessageReceivedEventHandler;
        let label = wv.label().to_string();
        let app = wv.app_handle().clone();
        let _ = wv.with_webview(move |pw| unsafe {
            let Ok(core) = pw.controller().CoreWebView2() else {
                return;
            };
            let mut token = Default::default();
            let _ = core.add_WebMessageReceived(
                &WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else { return Ok(()) };
                    let mut raw = windows_core::PWSTR::null();
                    if args.WebMessageAsJson(&mut raw).is_err() {
                        return Ok(());
                    }
                    let json = webview2_com::take_pwstr(raw);
                    let Some(message) = page_message(&json) else {
                        return Ok(());
                    };
                    let now = Instant::now();
                    let tab = with_pages(|pages| {
                        let (tab, page) = pages.iter_mut().find(|(_, p)| p.label == label)?;
                        let allowed = match &message {
                            PageMessage::Backdrop => page.dim > 0.0,
                            // Taken, so one press is one shortcut.
                            PageMessage::Key(key) => real_key(page.key.take(), key, now),
                        };
                        allowed.then(|| tab.clone())
                    });
                    let Some(tab) = tab else { return Ok(()) };
                    let _ = match message {
                        PageMessage::Backdrop => app.emit("preview-backdrop", tab),
                        PageMessage::Key(key) => {
                            app.emit("preview-key", serde_json::json!({ "tab": tab, "key": key }))
                        }
                    };
                    Ok(())
                })),
                &mut token,
            );
        });
    }
    #[cfg(not(windows))]
    let _ = wv;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_dim_layers_press_counts_as_a_backdrop_press() {
        assert_eq!(
            page_message(r#"{"nyxs":"backdrop"}"#),
            Some(PageMessage::Backdrop)
        );
        for other in [
            r#"{"nyxs":"other"}"#,
            r#""backdrop""#,
            r#"{"type":"backdrop"}"#,
            r#"{"nyxs":"key","key":"s"}"#,
            "not json",
            "",
        ] {
            assert_eq!(page_message(other), None, "{other}");
        }
    }

    fn ctrl_shift_s() -> PageKey {
        PageKey {
            key: "S".into(),
            code: "KeyS".into(),
            key_code: 0x53,
            shift_key: true,
            ctrl_key: true,
            meta_key: false,
        }
    }

    #[test]
    fn reads_a_shortcut_the_page_reports() {
        assert_eq!(
            page_message(
                r#"{"nyxs":"key","key":"S","code":"KeyS","keyCode":83,"shiftKey":true,"ctrlKey":true,"metaKey":false}"#
            ),
            Some(PageMessage::Key(ctrl_shift_s()))
        );
    }

    #[test]
    fn a_shortcut_counts_only_right_after_the_user_pressed_it() {
        let now = Instant::now();
        let key = ctrl_shift_s();
        assert!(real_key(Some((0x53, now)), &key, now));
        // A script's message with no key pressed, or after another key, or long after.
        assert!(!real_key(None, &key, now));
        assert!(!real_key(Some((0x4a, now)), &key, now));
        assert!(!real_key(Some((0x53, now)), &key, now + KEY_WINDOW * 2));
        // Without Ctrl it is no app shortcut.
        let plain = PageKey {
            ctrl_key: false,
            ..key
        };
        assert!(!real_key(Some((0x53, now)), &plain, now));
    }
}
