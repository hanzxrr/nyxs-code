//! Clearing what the built-in browser kept, saved passwords and autofill aside.

#[cfg(windows)]
use std::time::Duration;

#[cfg(windows)]
use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, Manager};
#[cfg(windows)]
use tauri::{LogicalPosition, LogicalSize, Url, WebviewUrl};

use super::pages::with_pages;
#[cfg(windows)]
use super::pages::SEQ;
#[cfg(windows)]
use super::profiles::app_web_dir;
use super::profiles::{profiles_dir, take_cookie_keepers};

/// What clearing a profile's folder leaves, under its WebView2 data: the saved passwords
/// (`Login Data`), autofill (`Web Data`), and `Local State`, which holds the key the passwords
/// are encrypted with. Clearing browsing data is about cookies, history and caches.
const KEPT_ON_CLEAR: &[&str] = &[
    "EBWebView/Local State",
    "EBWebView/Default/Login Data",
    "EBWebView/Default/Login Data-journal",
    "EBWebView/Default/Login Data For Account",
    "EBWebView/Default/Login Data For Account-journal",
    "EBWebView/Default/Web Data",
    "EBWebView/Default/Web Data-journal",
];

/// Empties a profile folder no tab is using, except what `KEPT_ON_CLEAR` names.
fn clear_profile_folder(dir: &std::path::Path) {
    fn walk(dir: &std::path::Path, rel: &str) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let path = if rel.is_empty() {
                name
            } else {
                format!("{rel}/{name}")
            };
            if KEPT_ON_CLEAR.contains(&path.as_str()) {
                continue;
            }
            let holds_kept = KEPT_ON_CLEAR
                .iter()
                .any(|k| k.starts_with(&format!("{path}/")));
            if holds_kept {
                walk(&entry.path(), &path);
            } else if entry.file_type().is_ok_and(|t| t.is_dir()) {
                let _ = std::fs::remove_dir_all(entry.path());
            } else {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    walk(dir, "");
}

/// Clears an open tab's browsing data but its saved passwords and autofill, as
/// `clear_profile_folder` does for a closed profile. Only WebView2 saves passwords (see
/// `enable_password_manager`); elsewhere everything is cleared.
#[cfg(windows)]
fn clear_open_profile(wv: &tauri::Webview) -> Result<(), String> {
    use webview2_com::ClearBrowsingDataCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Profile2, ICoreWebView2_13, COREWEBVIEW2_BROWSING_DATA_KINDS,
        COREWEBVIEW2_BROWSING_DATA_KINDS_ALL_PROFILE,
        COREWEBVIEW2_BROWSING_DATA_KINDS_GENERAL_AUTOFILL,
        COREWEBVIEW2_BROWSING_DATA_KINDS_PASSWORD_AUTOSAVE,
    };
    use windows_core::Interface;
    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    wv.with_webview(move |pw| unsafe {
        let kinds = COREWEBVIEW2_BROWSING_DATA_KINDS(
            COREWEBVIEW2_BROWSING_DATA_KINDS_ALL_PROFILE.0
                & !(COREWEBVIEW2_BROWSING_DATA_KINDS_PASSWORD_AUTOSAVE.0
                    | COREWEBVIEW2_BROWSING_DATA_KINDS_GENERAL_AUTOFILL.0),
        );
        let done = tx.clone();
        let handler = ClearBrowsingDataCompletedHandler::create(Box::new(move |result| {
            let _ = done.send(result.map_err(|e| e.to_string()));
            Ok(())
        }));
        let started = pw
            .controller()
            .CoreWebView2()
            .and_then(|c| c.cast::<ICoreWebView2_13>())
            .and_then(|c| c.Profile())
            .and_then(|p| p.cast::<ICoreWebView2Profile2>())
            .and_then(|p| p.ClearBrowsingData(kinds, &handler));
        if let Err(e) = started {
            let _ = tx.send(Err(e.to_string()));
        }
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(30))
        .map_err(|_| "Clearing the browsing data didn't finish".to_string())?
}

/// Clears a named profile no tab has open, through a hidden webview made on it for that.
#[cfg(windows)]
fn clear_idle_profile(app: &AppHandle, id: [u8; 16]) -> Result<(), String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "no main window".to_string())?;
    let label = {
        let mut seq = SEQ.lock().unwrap_or_else(|e| e.into_inner());
        *seq += 1;
        format!("preview-clear-{}", *seq)
    };
    let blank = Url::parse("about:blank").map_err(|e| e.to_string())?;
    let builder = WebviewBuilder::new(&label, WebviewUrl::External(blank))
        .profile_identifier(id)
        .focused(false);
    let _job = crate::stall_watch::doing("clear-browsing-data");
    let wv = window
        .add_child(
            builder,
            LogicalPosition::new(-10_000.0, -10_000.0),
            LogicalSize::new(1.0, 1.0),
        )
        .map_err(|e| e.to_string())?;
    let _ = wv.hide();
    let cleared = clear_open_profile(&wv);
    let _ = wv.close();
    cleared
}

#[cfg(not(windows))]
fn clear_open_profile(wv: &tauri::Webview) -> Result<(), String> {
    wv.clear_all_browsing_data().map_err(|e| e.to_string())
}

/// Clears what the built-in browser kept for external sites, open tabs and profile folders not
/// in use alike. Saved passwords and autofill stay.
#[tauri::command]
pub async fn preview_clear_data(app: AppHandle) -> Result<(), String> {
    let (labels, mut active): (Vec<String>, Vec<String>) = with_pages(|pages| {
        pages
            .values()
            .map(|p| (p.label.clone(), p.profile.clone()))
            .unzip()
    });
    for label in labels {
        if let Some(wv) = app.get_webview(&label) {
            clear_open_profile(&wv)?;
        }
    }
    // A profile with imported cookies holds its folder open through its keeper: cleared through
    // it like an open tab's, then the keeper goes (imported session cookies with it).
    for (profile, label) in take_cookie_keepers() {
        if let Some(wv) = app.get_webview(&label) {
            clear_open_profile(&wv)?;
            let _ = wv.close();
        }
        active.push(profile);
    }
    // A profile no tab has open lives in the app's own WebView2, whose browser is running: it's
    // opened out of sight for a moment and cleared through WebView2, never deleted under it.
    #[cfg(windows)]
    {
        let open: Vec<[u8; 16]> = active
            .iter()
            .map(|p| crate::browser_profiles::profile_id(p))
            .collect();
        for id in crate::browser_profiles::profile_ids_in(&app_web_dir(&app)?) {
            if !open.contains(&id) {
                clear_idle_profile(&app, id)?;
            }
        }
    }
    let dir = profiles_dir(&app)?;
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if active.contains(&name) {
                continue;
            }
            clear_profile_folder(&entry.path());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clearing_a_closed_profile_keeps_its_saved_passwords() {
        let dir = std::env::temp_dir().join(format!("nyxs-clear-profile-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let web = dir.join("EBWebView");
        std::fs::create_dir_all(web.join("Default/Local Storage/leveldb")).unwrap();
        std::fs::create_dir_all(web.join("Default/Cache")).unwrap();
        for f in [
            "Local State",
            "Default/Login Data",
            "Default/Login Data-journal",
            "Default/Login Data For Account",
            "Default/Web Data",
            "Default/Cookies",
            "Default/History",
            "Default/Local Storage/leveldb/000003.log",
            "Default/Cache/data_0",
        ] {
            std::fs::write(web.join(f), "x").unwrap();
        }
        clear_profile_folder(&dir);
        let left = |f: &str| web.join(f).exists();
        let kept = [
            "Local State",
            "Default/Login Data",
            "Default/Login Data-journal",
            "Default/Login Data For Account",
            "Default/Web Data",
        ];
        let gone = [
            "Default/Cookies",
            "Default/History",
            "Default/Local Storage",
            "Default/Cache",
        ];
        let result = (kept.map(left), gone.map(left));
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(result, ([true; 5], [false; 4]));
    }
}
