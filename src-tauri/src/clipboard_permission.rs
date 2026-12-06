//! The app's own page may read the clipboard (Ctrl+Shift+V pastes a picture into a design):
//! WebView2 would otherwise ask the user every time. Only the app's origin gets it; a site open in
//! the built-in browser still asks.

/// Whether a page address is the app's own (the bundled app, or the dev server in a debug build).
#[cfg_attr(not(windows), allow(dead_code))]
fn is_app_origin(uri: &str) -> bool {
    uri.starts_with("tauri://localhost")
        || uri.starts_with("http://tauri.localhost")
        || uri.starts_with("https://tauri.localhost")
        || (cfg!(debug_assertions) && uri.starts_with("http://localhost:1420"))
}

/// Lets the main window's page read the clipboard without a prompt.
#[cfg(windows)]
pub fn allow_clipboard_read(app: &tauri::AppHandle) {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ,
        COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    };
    use webview2_com::PermissionRequestedEventHandler;
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let _ = window.with_webview(|pw| unsafe {
        let Ok(core) = pw.controller().CoreWebView2() else {
            return;
        };
        let handler = PermissionRequestedEventHandler::create(Box::new(|_, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            args.PermissionKind(&mut kind)?;
            if kind != COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ {
                return Ok(());
            }
            let mut uri = windows_core::PWSTR::null();
            args.Uri(&mut uri)?;
            if is_app_origin(&webview2_com::take_pwstr(uri)) {
                args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
            }
            Ok(())
        }));
        let mut token = 0i64;
        if let Err(e) = core.add_PermissionRequested(&handler, &mut token) {
            log::warn!("clipboard permission handler not added: {e}");
        }
    });
}

#[cfg(not(windows))]
pub fn allow_clipboard_read(_app: &tauri::AppHandle) {}

#[cfg(test)]
mod tests {
    use super::is_app_origin;

    #[test]
    fn only_the_apps_own_page_reads_the_clipboard() {
        assert!(is_app_origin("tauri://localhost/index.html"));
        assert!(is_app_origin("http://tauri.localhost/"));
        assert!(!is_app_origin("https://example.com/"));
        assert!(!is_app_origin("http://localhost:8080/"));
    }
}
