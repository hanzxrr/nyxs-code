//! An open page's life after that: moved, hidden, reloaded, kept through a reload of the app, closed.

use std::collections::HashSet;
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager};

#[cfg(windows)]
use super::layers::clip_window;
use super::pages::{find, tab_lock, with_pages};

/// `page_width`: the width the page is laid out at while its window, cut at `width`, follows the
/// panel's edge (Windows: `previewDrag.ts`).
#[tauri::command]
pub async fn preview_set_bounds(
    app: AppHandle,
    tab: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    page_width: Option<f64>,
) -> Result<(), String> {
    // Never while a picture of the page is being taken: WebView2 kept drawing the page at its
    // old size after a resize that landed meanwhile (a panel drag let go quickly).
    let lock = tab_lock(&tab);
    let _turn = lock.lock().await;
    if let Some(wv) = find(&app, &tab) {
        #[cfg(windows)]
        match page_width {
            Some(page_width) => place_clipped(&wv, x, y, width, height, page_width)?,
            None => place(&wv, x, y, width, height)?,
        }
        #[cfg(not(windows))]
        {
            let _ = page_width;
            place(&wv, x, y, width, height)?;
        }
        // Only answer once the main thread got here: the panel sends the next bounds after this
        // reply (previewWebview.ts), so a fast drag can't pile up moves the page then replays late.
        let (done, mut applied) = tauri::async_runtime::channel::<()>(1);
        app.run_on_main_thread(move || {
            let _ = done.try_send(());
        })
        .map_err(|e| e.to_string())?;
        let _ = applied.recv().await;
    }
    Ok(())
}

/// Moves and sizes the page in one step. Separate set_position and set_size calls leave it for a
/// moment with the new position and the old size, sticking out of its box.
pub(super) fn place(
    wv: &tauri::Webview,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let rect = |height: f64| tauri::Rect {
        position: LogicalPosition::new(x, y).into(),
        size: LogicalSize::new(width, height).into(),
    };
    if take_pictured(wv.label()) && height > 1.0 {
        wv.set_bounds(rect(height - 1.0))
            .map_err(|e| e.to_string())?;
    }
    wv.set_bounds(rect(height)).map_err(|e| e.to_string())
}

/// Moves the page's window and cuts it at `width`, with the page itself laid out at `page_width`.
/// Moving and cutting the window is cheap; a new page size isn't: WebView2 draws the app and its
/// pages in one GPU process, and a page resized on every frame of a panel drag held up the app's
/// own frames: the panel's edge moved 74 times a second instead of 156.
#[cfg(windows)]
fn place_clipped(
    wv: &tauri::Webview,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    page_width: f64,
) -> Result<(), String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};
    let scale = wv.window().scale_factor().map_err(|e| e.to_string())?;
    let px = move |v: f64| (v * scale).round() as i32;
    wv.with_webview(move |pw| unsafe {
        let controller = pw.controller();
        // WebView2 runs inside a child window of wry's: that one moves and cuts, the page inside
        // keeps its own size.
        let mut hwnd = Default::default();
        if controller.ParentWindow(&mut hwnd).is_err() {
            return;
        }
        SetWindowPos(
            hwnd.0 as _,
            std::ptr::null_mut(),
            px(x),
            px(y),
            px(width),
            px(height),
            SWP_NOACTIVATE | SWP_NOZORDER,
        );
        let mut now = Default::default();
        let _ = controller.Bounds(&mut now);
        let (w, h) = (px(page_width), px(height));
        if (now.right - now.left, now.bottom - now.top) != (w, h) {
            now.left = 0;
            now.top = 0;
            now.right = w;
            now.bottom = h;
            let _ = controller.SetBounds(now);
        }
    })
    .map_err(|e| e.to_string())
}

/// Pages pictured since they were last placed. WebView2 kept drawing a page pictured with
/// CapturePreview at its old size after the next resize (a panel drag let go right after its
/// snapshot): cut by its box, or beside an empty strip. Placed first a pixel shorter, the page
/// is laid out again at its new size.
static PICTURED: Mutex<Option<HashSet<String>>> = Mutex::new(None);

/// Only WebView2's pictures need it (`capture_rgba`).
#[cfg(windows)]
pub(super) fn mark_pictured(label: &str) {
    PICTURED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_with(HashSet::new)
        .insert(label.to_string());
}

fn take_pictured(label: &str) -> bool {
    PICTURED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_mut()
        .is_some_and(|set| set.remove(label))
}

/// Puts a tab's page in the background: hidden, but still loaded (with less memory, and
/// suspended after a while: `preview_memory.rs`).
#[tauri::command]
pub async fn preview_hide(app: AppHandle, tab: String) -> Result<(), String> {
    if let Some(wv) = find(&app, &tab) {
        wv.hide().map_err(|e| e.to_string())?;
        crate::preview_memory::hidden(&wv);
    }
    Ok(())
}

#[tauri::command]
pub async fn preview_reload(app: AppHandle, tab: String) -> Result<(), String> {
    if let Some(wv) = find(&app, &tab) {
        wv.eval("location.reload()").map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Tabs whose page is waiting, hidden, for the reloaded app to pick it up again.
static UNCLAIMED: Mutex<Option<std::collections::HashSet<String>>> = Mutex::new(None);

const CLAIM_WINDOW: Duration = Duration::from_secs(45);

static RELOADS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

pub(super) fn claim(tab: &str) {
    if let Some(set) = UNCLAIMED.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        set.remove(tab);
    }
}

fn hides_on_reload(tab: &str) -> bool {
    tab != crate::music::MUSIC_TAB
}

/// The app's page is reloading. Each tab's website is hidden rather than closed, so the
/// reloaded app shows it again exactly as it was (scroll, forms, where it was browsed to);
/// pages no tab claims within a short while are closed, as nothing could move or close them.
/// The music player's page is left as it is, so the song doesn't stop: it sits off the window.
pub fn hide_all_for_reload(app: &AppHandle) {
    let tabs: Vec<(String, String)> = with_pages(|pages| {
        pages
            .iter()
            .map(|(tab, p)| (tab.clone(), p.label.clone()))
            .collect()
    });
    if tabs.is_empty() {
        return;
    }
    for (_, label) in tabs.iter().filter(|(tab, _)| hides_on_reload(tab)) {
        if let Some(wv) = app.get_webview(label) {
            let _ = wv.hide();
            // A menu that was open when the page went away leaves its hole behind.
            #[cfg(windows)]
            let _ = wv.with_webview(|pw| unsafe {
                let mut hwnd = Default::default();
                if pw.controller().ParentWindow(&mut hwnd).is_ok() {
                    clip_window(hwnd.0 as _, &[], 1.0);
                }
            });
            #[cfg(target_os = "macos")]
            let _ = wv.with_webview(|pw| unsafe {
                super::mac_holes::cut(pw.inner(), &[], false);
            });
        }
    }
    let waiting: Vec<&str> = tabs.iter().map(|(tab, _)| tab.as_str()).collect();
    log::info!(
        "[reload] the app's page is reloading; its tabs wait for it: {}",
        waiting.join(", ")
    );
    *UNCLAIMED.lock().unwrap_or_else(|e| e.into_inner()) =
        Some(tabs.iter().map(|(tab, _)| tab.clone()).collect());
    let generation = RELOADS.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(CLAIM_WINDOW);
        // Another reload since then started its own wait.
        if RELOADS.load(std::sync::atomic::Ordering::SeqCst) != generation {
            return;
        }
        let left = UNCLAIMED
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
            .unwrap_or_default();
        if !left.is_empty() {
            let names: Vec<&str> = left.iter().map(String::as_str).collect();
            log::info!(
                "[reload] closed the tabs no view took back: {}",
                names.join(", ")
            );
        }
        for tab in left {
            if let Some(wv) = find(&app, &tab) {
                let _ = wv.close();
            }
            with_pages(|pages| pages.remove(&tab));
        }
    });
}

/// Tabs the reloaded app restored: their pages stay open even if not shown yet.
#[tauri::command]
pub fn preview_claim(tabs: Vec<String>) {
    for tab in tabs {
        claim(&tab);
    }
}

#[tauri::command]
pub async fn preview_close(app: AppHandle, tab: String) -> Result<(), String> {
    // After an opening still under way: closed before it, its page would show up afterwards.
    let lock = tab_lock(&tab);
    let _turn = lock.lock().await;
    if let Some(wv) = find(&app, &tab) {
        log::info!("closed the tab {tab}");
        crate::preview_cdp::forget(wv.label());
        crate::preview_devtools::forget(wv.label());
        #[cfg(windows)]
        crate::preview_frames::forget(&app, wv.label());
        crate::preview_frames::forget_places(wv.label());
        crate::preview_memory::forget(wv.label());
        take_pictured(wv.label());
        let _job = crate::stall_watch::doing("close-browser-page");
        wv.close().map_err(|e| e.to_string())?;
    }
    with_pages(|pages| pages.remove(&tab));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_reload_hides_the_websites_but_not_the_music() {
        assert!(!hides_on_reload("music-youtube"));
        assert!(hides_on_reload("tab-1"));
    }

    #[cfg(windows)]
    #[test]
    fn a_pictured_page_is_refitted_once_on_its_next_placement() {
        assert!(!take_pictured("preview-test-a"));
        mark_pictured("preview-test-a");
        mark_pictured("preview-test-a");
        assert!(!take_pictured("preview-test-b"));
        assert!(take_pictured("preview-test-a"));
        assert!(!take_pictured("preview-test-a"));
    }
}
