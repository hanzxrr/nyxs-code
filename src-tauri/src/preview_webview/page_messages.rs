//! What a page tells the app: a press on the dimmed page, and the app shortcuts typed in it.

#[cfg(any(windows, test))]
use std::time::Duration;
use std::time::Instant;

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

/// A key pressed with Ctrl in a page, as Windows saw it before the page got it.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(not(windows), allow(dead_code))]
pub(super) struct RealKey {
    /// Its virtual-key code.
    vk: u32,
    shift: bool,
    /// Alt, or AltGr (which is Ctrl+Alt): no app shortcut then.
    alt: bool,
    /// What it types on the keyboard layout without Shift (`/` for VK_OEM_2 on a US layout),
    /// for the keys that aren't letters, digits or Tab.
    ch: Option<char>,
    at: Instant,
}

/// The shortcut to do for a page's report of one, or None: the key the user really pressed, a
/// moment ago, as Windows saw it. The report only says the page's handlers left the key alone;
/// what it says the key was counts for nothing, so a site can't turn a real Ctrl+C into
/// Ctrl+Shift+D. Its keyCode must still be the pressed key's, so a report about another key does
/// nothing. A script can post any message, but not press keys, so a site can't work the app's
/// shortcuts on its own.
#[cfg(any(windows, test))]
fn real_key(seen: Option<RealKey>, report: &PageKey, now: Instant) -> Option<PageKey> {
    let k = seen.filter(|k| {
        report.ctrl_key
            && !k.alt
            && k.vk == report.key_code
            && now.duration_since(k.at) <= KEY_WINDOW
    })?;
    Some(page_key(&k))
}

/// The key as a page's `keydown` would give it (`key`, `code`, `keyCode`), built from what
/// Windows saw.
#[cfg(any(windows, test))]
fn page_key(k: &RealKey) -> PageKey {
    let (key, code) = match k.vk {
        0x09 => ("Tab".to_string(), "Tab".to_string()),
        0x30..=0x39 => {
            let c = char::from(k.vk as u8);
            (c.to_string(), format!("Digit{c}"))
        }
        0x41..=0x5A => {
            let c = char::from(k.vk as u8);
            let typed = if k.shift { c } else { c.to_ascii_lowercase() };
            (typed.to_string(), format!("Key{c}"))
        }
        vk => (
            k.ch.map(String::from).unwrap_or_default(),
            oem_code(vk).to_string(),
        ),
    };
    PageKey {
        key,
        code,
        key_code: k.vk,
        shift_key: k.shift,
        ctrl_key: true,
        meta_key: false,
    }
}

/// The `code` of the punctuation keys, by where they are on a US keyboard, as browsers name them.
#[cfg(any(windows, test))]
fn oem_code(vk: u32) -> &'static str {
    match vk {
        0xBA => "Semicolon",
        0xBB => "Equal",
        0xBC => "Comma",
        0xBD => "Minus",
        0xBE => "Period",
        0xBF => "Slash",
        0xC0 => "Backquote",
        0xDB => "BracketLeft",
        0xDC => "Backslash",
        0xDD => "BracketRight",
        0xDE => "Quote",
        _ => "",
    }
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
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
            GetAsyncKeyState, MapVirtualKeyW, MAPVK_VK_TO_CHAR, VK_CONTROL, VK_MENU, VK_SHIFT,
        };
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
                    let held = |k: u16| GetAsyncKeyState(k as i32) < 0;
                    // A dead key has its top bit set; its character is the rest.
                    let ch = MapVirtualKeyW(vk, MAPVK_VK_TO_CHAR) & 0x7FFF_FFFF;
                    let key = RealKey {
                        vk,
                        shift: held(VK_SHIFT),
                        alt: held(VK_MENU),
                        ch: char::from_u32(ch).filter(|c| !c.is_control()),
                        at: Instant::now(),
                    };
                    with_pages(|pages| {
                        if let Some(p) = pages.values_mut().find(|p| p.label == label) {
                            p.key = Some(key);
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
/// there: the key the user pressed (`real_key`), not the one the page names.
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
                    let found = with_pages(|pages| {
                        let (tab, page) = pages.iter_mut().find(|(_, p)| p.label == label)?;
                        match &message {
                            PageMessage::Backdrop => (page.dim > 0.0).then(|| (tab.clone(), None)),
                            // Taken, so one press is one shortcut.
                            PageMessage::Key(report) => real_key(page.key.take(), report, now)
                                .map(|key| (tab.clone(), Some(key))),
                        }
                    });
                    let _ = match found {
                        None => return Ok(()),
                        Some((tab, None)) => app.emit("preview-backdrop", tab),
                        Some((tab, Some(key))) => {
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

    fn pressed(vk: u32, shift: bool, at: Instant) -> Option<RealKey> {
        Some(RealKey {
            vk,
            shift,
            alt: false,
            ch: None,
            at,
        })
    }

    #[test]
    fn a_shortcut_counts_only_right_after_the_user_pressed_it() {
        let now = Instant::now();
        let key = ctrl_shift_s();
        assert_eq!(
            real_key(pressed(0x53, true, now), &key, now),
            Some(key.clone())
        );
        // A script's message with no key pressed, or after another key, or long after.
        assert_eq!(real_key(None, &key, now), None);
        assert_eq!(real_key(pressed(0x4a, true, now), &key, now), None);
        assert_eq!(
            real_key(pressed(0x53, true, now), &key, now + KEY_WINDOW * 2),
            None
        );
        // Without Ctrl it is no app shortcut, nor with Alt (AltGr included).
        let plain = PageKey {
            ctrl_key: false,
            ..key.clone()
        };
        assert_eq!(real_key(pressed(0x53, true, now), &plain, now), None);
        let alt = pressed(0x53, true, now).map(|k| RealKey { alt: true, ..k });
        assert_eq!(real_key(alt, &key, now), None);
    }

    #[test]
    fn the_shortcut_is_the_key_pressed_not_the_one_the_page_names() {
        let now = Instant::now();
        // The user pressed Ctrl+C; the page says it was Ctrl+Shift+D (the diff panel).
        let lie = PageKey {
            key: "D".into(),
            code: "KeyD".into(),
            key_code: 0x43,
            shift_key: true,
            ctrl_key: true,
            meta_key: false,
        };
        let done = real_key(pressed(0x43, false, now), &lie, now).unwrap();
        assert_eq!(
            (done.key.as_str(), done.code.as_str(), done.shift_key),
            ("c", "KeyC", false)
        );
        // Punctuation takes the layout's character and its US position's code.
        let slash = RealKey {
            ch: Some('/'),
            ..pressed(0xBF, false, now).unwrap()
        };
        let k = page_key(&slash);
        assert_eq!((k.key.as_str(), k.code.as_str()), ("/", "Slash"));
        let bracket = page_key(&pressed(0xDB, true, now).unwrap());
        assert_eq!(
            (bracket.code.as_str(), bracket.shift_key),
            ("BracketLeft", true)
        );
    }
}
