//! The icon in the system tray (the menu bar on macOS). While it is on, closing the window only
//! hides it (the app decides that, `desktopIntegration.ts`) and Nyxs keeps running there:
//! clicking the icon brings the window back, its menu opens or quits Nyxs. The app sends the
//! switch and the menu's labels, in the user's language, with `tray_set`.

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime};

const TRAY_ID: &str = "nyxs-tray";
const MAIN_LABEL: &str = "main";

/// Brings the main window to the front, also from the tray. `get_window`, not
/// `get_webview_window`: the latter is `None` while the built-in browser's child webview is open
/// in it.
pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_window(MAIN_LABEL) {
        // Hidden is how closing it leaves it: showing it again is opening Nyxs.
        if !w.is_visible().unwrap_or(true) {
            crate::start_window::reopen(&w);
        }
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn build_menu<R: Runtime>(
    app: &AppHandle<R>,
    open_label: &str,
    quit_label: &str,
) -> tauri::Result<Menu<R>> {
    let open = MenuItem::with_id(app, "tray-open", open_label, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "tray-quit", quit_label, true, None::<&str>)?;
    Menu::with_items(app, &[&open, &quit])
}

/// Shows or removes the tray icon. A test run (NYXS_DATA_DIR) and a headless one have none.
#[tauri::command]
pub fn tray_set<R: Runtime>(
    app: AppHandle<R>,
    enabled: bool,
    open_label: String,
    quit_label: String,
) -> Result<(), String> {
    if crate::test_data_dir::active() || crate::headless::is_headless() {
        return Ok(());
    }
    if !enabled {
        let _ = app.remove_tray_by_id(TRAY_ID);
        return Ok(());
    }
    let menu = build_menu(&app, &open_label, &quit_label).map_err(|e| e.to_string())?;
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        // Already there: only the labels may have changed (the app's language).
        return tray.set_menu(Some(menu)).map_err(|e| e.to_string());
    }
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Nyxs")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-open" => show_main(app),
            "tray-quit" => {
                // Quitting goes through the window, which asks first when sessions are working.
                show_main(app);
                let _ = app.emit_to(MAIN_LABEL, "tray:quit", ());
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(&app).map(|_| ()).map_err(|e| e.to_string())
}
