//! Cookie profiles: the data each one keeps, the webview that holds imported cookies, and saved
//! passwords.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl};

use super::pages::SEQ;

/// "private" keeps nothing; any other key is a folder of its own under the app data dir,
/// apart from the app's own storage so clearing it never touches Nyxs' settings.
pub(super) const PRIVATE: &str = "private";

pub(super) fn profile_key(profile: Option<String>) -> String {
    let raw = profile.unwrap_or_else(|| "shared".into());
    let key: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .take(64)
        .collect();
    if key.is_empty() {
        "shared".into()
    } else {
        key
    }
}

pub(super) fn profiles_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("browser"))
}

/// The WebView2 data folder of the app's own windows, which the browser's profiles live in too.
#[cfg(windows)]
pub(super) fn app_web_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("EBWebView"))
}

/// Gives a webview the cookie profile `profile` (never "private"). On Windows it's a named
/// profile in the app's own WebView2 folder, so every tab shares the app's browser processes
/// instead of starting another browser per profile (see browser_profiles.rs); a profile still in
/// its old folder moves there first. Elsewhere it's a data folder of its own.
pub(super) fn with_profile(
    app: &AppHandle,
    builder: WebviewBuilder<tauri::Wry>,
    profile: &str,
) -> Result<WebviewBuilder<tauri::Wry>, String> {
    let dir = profiles_dir(app)?.join(profile);
    #[cfg(windows)]
    {
        let id = crate::browser_profiles::profile_id(profile);
        match crate::browser_profiles::migrate(&dir, &app_web_dir(app)?, &id) {
            Ok(()) => return Ok(builder.profile_identifier(id)),
            // Its old folder is open in another Nyxs, or couldn't be read: used where it is this
            // time, nothing lost, and the move is tried again next time.
            Err(e) => log::warn!("browser profile not moved yet: {e}"),
        }
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(builder.data_directory(dir))
}

/// The hidden webview of each cookie profile that imported cookies go into (cookie_import.rs).
/// It stays open until Nyxs quits: the profile's browser process lives with it, so imported
/// session cookies last exactly until then, whether or not a tab uses the profile.
static KEEPERS: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

pub(crate) fn cookie_keeper(
    app: &AppHandle,
    profile: Option<String>,
) -> Result<tauri::Webview, String> {
    let profile = profile_key(profile);
    if profile == PRIVATE {
        return Err("private".into());
    }
    let mut keepers = KEEPERS.lock().unwrap_or_else(|e| e.into_inner());
    let keepers = keepers.get_or_insert_with(HashMap::new);
    if let Some(wv) = keepers
        .get(&profile)
        .and_then(|label| app.get_webview(label))
    {
        return Ok(wv);
    }
    let window = app
        .get_window("main")
        .ok_or_else(|| "no main window".to_string())?;
    let label = {
        let mut seq = SEQ.lock().unwrap_or_else(|e| e.into_inner());
        *seq += 1;
        format!("preview-cookies-{}", *seq)
    };
    let blank = Url::parse("about:blank").map_err(|e| e.to_string())?;
    let builder = with_profile(
        app,
        WebviewBuilder::new(&label, WebviewUrl::External(blank)),
        &profile,
    )?;
    let _job = crate::stall_watch::doing("open-cookie-page");
    let wv = window
        .add_child(
            builder,
            LogicalPosition::new(-10_000.0, -10_000.0),
            LogicalSize::new(1.0, 1.0),
        )
        .map_err(|e| e.to_string())?;
    let _ = wv.hide();
    keepers.insert(profile, label);
    Ok(wv)
}

/// The keepers open now, as (profile, label); clearing browsing data empties and closes them.
pub(super) fn take_cookie_keepers() -> Vec<(String, String)> {
    KEEPERS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_mut()
        .map(|k| k.drain().collect())
        .unwrap_or_default()
}

/// Lets WebView2 offer to save the passwords typed into sites and fill them in next time, as
/// Edge does; it ships with that off. They're kept encrypted in the tab's profile folder, so
/// each cookie profile has its own. WKWebView and WebKitGTK have no password manager of their
/// own.
pub(super) fn enable_password_manager(wv: &tauri::Webview) {
    #[cfg(windows)]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings4;
        use windows_core::Interface;
        let _ = wv.with_webview(|pw| unsafe {
            let Ok(core) = pw.controller().CoreWebView2() else {
                return;
            };
            let Ok(settings) = core
                .Settings()
                .and_then(|s| s.cast::<ICoreWebView2Settings4>())
            else {
                return;
            };
            let _ = settings.SetIsPasswordAutosaveEnabled(true);
            let _ = settings.SetIsGeneralAutofillEnabled(true);
        });
    }
    #[cfg(not(windows))]
    let _ = wv;
}
