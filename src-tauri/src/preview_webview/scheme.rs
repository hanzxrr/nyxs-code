//! Light or dark, as the browser's pages and the app's own see it.

use std::sync::Mutex;

use tauri::{AppHandle, Manager};

use super::layers::{dim_of, DIM_JS};
use super::pages::{page_webviews, with_pages};

/// What pages in the browser see as `prefers-color-scheme`: "light" or "dark" from the app's
/// theme, or None to follow the system.
static SCHEME: Mutex<Option<String>> = Mutex::new(None);

/// Tauri only passes a theme to open webviews when Windows' own theme changes, so the app's
/// switch is set on the WebView2 profile directly, which repaints the page without a reload.
pub(super) fn apply_scheme(wv: &tauri::Webview) {
    #[cfg(windows)]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_13, COREWEBVIEW2_PREFERRED_COLOR_SCHEME_AUTO,
            COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK, COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT,
        };
        use windows_core::Interface;
        let scheme = match SCHEME.lock().unwrap_or_else(|e| e.into_inner()).as_deref() {
            Some("dark") => COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK,
            Some("light") => COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT,
            _ => COREWEBVIEW2_PREFERRED_COLOR_SCHEME_AUTO,
        };
        let _ = wv.with_webview(move |pw| unsafe {
            let Ok(core) = pw.controller().CoreWebView2() else {
                return;
            };
            let Ok(core) = core.cast::<ICoreWebView2_13>() else {
                return;
            };
            if let Ok(profile) = core.Profile() {
                let _ = profile.SetPreferredColorScheme(scheme);
            }
        });
    }
    #[cfg(not(windows))]
    let _ = wv;
}

/// Run in each open page after the scheme changes. Many sites (YouTube, Google) pick light or
/// dark only when they load, often on the server, so they never repaint on their own: when the
/// page's background still shows the old scheme a moment later, it's reloaded. Not while a video
/// or sound plays or a form holds typed text, so the switch never costs the user anything; such a
/// page picks the new scheme up on its next load.
const RESCHEME_JS: &str = r#"(() => {
  if (!/^https?:$/.test(location.protocol)) return;
  window.__nyxsRescheme = (window.__nyxsRescheme || 0) + 1;
  const run = window.__nyxsRescheme;
  setTimeout(() => {
    if (run !== window.__nyxsRescheme) return;
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    const lum = (el) => {
      if (!el) return null;
      const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
      if (!m || (m.length > 3 && Number(m[3]) === 0)) return null;
      return (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / 255;
    };
    const l = lum(document.body) ?? lum(document.documentElement) ?? 1;
    if ((l < 0.5) === dark) return;
    const playing = [...document.querySelectorAll("video, audio")].some((m) => !m.paused && !m.ended);
    const typed = [...document.querySelectorAll("textarea, input:not([type=hidden]):not([type=search])")]
      .some((e) => e.value !== e.defaultValue) ||
      [...document.querySelectorAll("[contenteditable=true]")].some((e) => e.textContent.trim());
    if (!playing && !typed) location.reload();
  }, 1500);
})()"#;

/// Whether a tab's page may be reloaded to take a new scheme. Nyxs' own pages (the music player's
/// and the voice call's) sit off the window where nobody sees their colors, and a reload throws
/// away the engine running in them: the song stops or the call drops. RESCHEME_JS can't tell, as
/// their sound comes from an `<audio>` that isn't in the document.
fn reloads_for_scheme(tab: &str) -> bool {
    tab != crate::music::MUSIC_TAB && tab != crate::claude_voice_live::VOICE_TAB
}

#[tauri::command]
pub fn preview_set_theme(app: AppHandle, mode: Option<String>, reload: Option<bool>) {
    // Settings can keep pages that don't repaint from being reloaded.
    let reload = reload.unwrap_or(true);
    let changed = {
        let mut current = SCHEME.lock().unwrap_or_else(|e| e.into_inner());
        let changed = *current != mode;
        *current = mode.clone();
        changed
    };
    // Elsewhere the webviews follow the window's own theme; None leaves it to the system.
    #[cfg(not(windows))]
    if let Some(window) = app.get_window("main") {
        let theme = match mode.as_deref() {
            Some("dark") => Some(tauri::Theme::Dark),
            Some("light") => Some(tauri::Theme::Light),
            _ => None,
        };
        let _ = window.set_theme(theme);
    }
    let pages: Vec<(String, String)> = with_pages(|pages| {
        pages
            .iter()
            .map(|(tab, p)| (tab.clone(), p.label.clone()))
            .collect()
    });
    for (tab, label) in pages {
        let Some(wv) = app.get_webview(&label) else {
            continue;
        };
        apply_scheme(&wv);
        if changed {
            if reload && reloads_for_scheme(&tab) {
                let _ = wv.eval(RESCHEME_JS);
            }
            // The dim darkens the scrollbar from the colors it measured: measure again once a
            // page that repaints by itself has taken the new scheme.
            let alpha = dim_of(wv.label());
            if alpha > 0.0 {
                let _ = wv.eval(format!(
                    "setTimeout(function () {{ var f = {DIM_JS}; f(0); f({alpha}); }}, 400);"
                ));
            }
        }
    }
    apply_to_app(&app);
}

/// Local pages (the project's dev server) show in an iframe of the app's own webview, so they
/// take its scheme: it gets the app's too. On "auto" that's the system's again, so the app's
/// own matchMedia keeps noticing when Windows switches.
fn apply_to_app(app: &AppHandle) {
    if let Some(main) = app.get_webview("main") {
        apply_scheme(&main);
    }
}

/// Windows announces theme changes (the system's mode, the accent color, sometimes unlocking
/// the session) and Tauri answers by giving every webview the system's theme, which would
/// overwrite the app's. Setting it again right after keeps the app's.
pub fn reapply_scheme(app: &AppHandle) {
    for wv in page_webviews(app) {
        apply_scheme(&wv);
    }
    apply_to_app(app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_theme_change_never_reloads_the_music_or_the_call() {
        assert!(!reloads_for_scheme("music-youtube"));
        assert!(!reloads_for_scheme("claude-voice"));
        assert!(reloads_for_scheme("tab-1"));
    }
}
