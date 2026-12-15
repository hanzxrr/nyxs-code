//! Loads a cookie profile in WebView2 before its first tab needs it.
//!
//! Making a tab's webview runs a message loop of its own on the main thread until WebView2 has
//! the controller (wry's `create_controller`), and the app's event loop waits all that time. The
//! first webview of a profile is the slow one: WebView2 reads the profile from the disk, and with
//! the disk or the CPU busy that took 1-1.8 s (reports of `open-browser-page`). Asking WebView2
//! for a hidden controller of that profile without waiting for it loads the profile while the
//! tab still waits for its server, so the tab's own webview finds it ready.

use tauri::AppHandle;

use super::profiles::profile_key;

/// Loads the profile a tab is about to open a page with. Nothing to do on macOS and Linux, whose
/// webviews are made without such a wait.
#[tauri::command]
pub async fn preview_warm(app: AppHandle, profile: Option<String>) -> Result<(), String> {
    let profile = profile_key(profile);
    #[cfg(windows)]
    imp::warm(&app, profile).await;
    #[cfg(not(windows))]
    let _ = (app, profile);
    Ok(())
}

/// A tab of `profile` has its webview now, which keeps the profile loaded.
pub(super) fn opened(app: &AppHandle, profile: &str) {
    #[cfg(windows)]
    imp::release(app, profile, None);
    #[cfg(not(windows))]
    let _ = (app, profile);
}

#[cfg(windows)]
mod imp {
    use std::cell::RefCell;
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Mutex;
    use std::time::Duration;

    use tauri::{AppHandle, Manager};
    use webview2_com::CreateCoreWebView2ControllerCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Controller, ICoreWebView2Environment10, ICoreWebView2_2,
    };
    use windows::Win32::Foundation::HWND;
    use windows_core::{Interface, HSTRING};

    use super::super::pages::with_pages;
    use super::super::profiles::{app_web_dir, profiles_dir, PRIVATE};

    /// How long a loaded profile waits for its tab: a server that never came up shouldn't keep
    /// it in memory.
    const UNUSED: Duration = Duration::from_secs(120);

    /// The profiles asked for and not let go yet, each with the number of its turn, so a timer of
    /// an earlier turn never lets go of a later one.
    static ASKED: Mutex<Option<HashMap<String, u64>>> = Mutex::new(None);
    static TURN: AtomicU64 = AtomicU64::new(0);

    thread_local! {
        /// The hidden controllers, on the main thread that made them (WebView2 is single-threaded).
        static WARM: RefCell<HashMap<String, ICoreWebView2Controller>> = RefCell::new(HashMap::new());
    }

    fn asked<R>(f: impl FnOnce(&mut HashMap<String, u64>) -> R) -> R {
        f(ASKED
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get_or_insert_with(HashMap::new))
    }

    pub(super) async fn warm(app: &AppHandle, profile: String) {
        if profile == PRIVATE || with_pages(|pages| pages.values().any(|p| p.profile == profile)) {
            return;
        }
        let turn = TURN.fetch_add(1, Ordering::Relaxed) + 1;
        let first = asked(|a| {
            if a.contains_key(&profile) {
                return false;
            }
            a.insert(profile.clone(), turn);
            true
        });
        if !first {
            return;
        }
        // A profile still in its old folder moves first, as `with_profile` does; that copies
        // files, so never on the main thread.
        let (Ok(dir), Ok(web)) = (profiles_dir(app), app_web_dir(app)) else {
            asked(|a| a.remove(&profile));
            return;
        };
        let dir = dir.join(&profile);
        let id = crate::browser_profiles::profile_id(&profile);
        let moved = tauri::async_runtime::spawn_blocking(move || {
            crate::browser_profiles::migrate(&dir, &web, &id)
        })
        .await;
        if !matches!(moved, Ok(Ok(()))) {
            asked(|a| a.remove(&profile));
            return;
        }
        let Some(main) = app.get_webview("main") else {
            asked(|a| a.remove(&profile));
            return;
        };
        // The name Tauri gives a profile identifier (tauri-runtime-wry's `profile_name`).
        let name: String = id.iter().map(|b| format!("{b:02x}")).collect();
        let key = profile.clone();
        let _ = main.with_webview(move |pw| {
            if let Err(e) = unsafe { start(&pw.controller(), &name, key.clone()) } {
                log::warn!("couldn't load the browser profile ahead: {e}");
                asked(|a| a.remove(&key));
            }
        });
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(UNUSED);
            release(&app, &profile, Some(turn));
        });
    }

    /// Asks WebView2 for a hidden controller of the profile, without waiting for it.
    unsafe fn start(
        main: &ICoreWebView2Controller,
        name: &str,
        profile: String,
    ) -> windows_core::Result<()> {
        let mut parent = HWND::default();
        main.ParentWindow(&mut parent)?;
        let env = main
            .CoreWebView2()?
            .cast::<ICoreWebView2_2>()?
            .Environment()?
            .cast::<ICoreWebView2Environment10>()?;
        let options = env.CreateCoreWebView2ControllerOptions()?;
        options.SetProfileName(&HSTRING::from(name))?;
        let handler = CreateCoreWebView2ControllerCompletedHandler::create(Box::new(
            move |result, controller| {
                match (result, controller) {
                    (Ok(()), Some(controller)) => {
                        let _ = controller.SetIsVisible(false);
                        // Let go of already, by a tab that came first or by the timer.
                        if asked(|a| a.contains_key(&profile)) {
                            WARM.with(|w| w.borrow_mut().insert(profile, controller));
                        } else {
                            let _ = controller.Close();
                        }
                    }
                    (result, _) => {
                        log::warn!("couldn't load the browser profile ahead: {result:?}");
                        asked(|a| a.remove(&profile));
                    }
                }
                Ok(())
            },
        ));
        env.CreateCoreWebView2ControllerWithOptions(parent, &options, &handler)
    }

    /// Closes the profile's hidden controller; with `turn`, only if it is still that turn's.
    pub(super) fn release(app: &AppHandle, profile: &str, turn: Option<u64>) {
        let gone = asked(|a| match (a.get(profile), turn) {
            (None, _) => false,
            (Some(t), Some(turn)) if *t != turn => false,
            _ => a.remove(profile).is_some(),
        });
        if !gone {
            return;
        }
        let profile = profile.to_string();
        let _ = app.run_on_main_thread(move || {
            if let Some(controller) = WARM.with(|w| w.borrow_mut().remove(&profile)) {
                let _ = unsafe { controller.Close() };
            }
        });
    }
}
