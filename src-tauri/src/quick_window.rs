use tauri::{AppHandle, Emitter, Manager, Runtime, Webview, WebviewUrl, WebviewWindowBuilder};

pub const QUICK_LABEL: &str = "quick";
const MAIN_LABEL: &str = "main";

fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let _job = crate::stall_watch::doing("open-quick-window");
    // Its own page (quick.html), not the app's: only the prompt box loads.
    WebviewWindowBuilder::new(app, QUICK_LABEL, WebviewUrl::App("quick.html".into()))
        .title("Nyxs")
        .inner_size(680.0, 168.0)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        .visible(false)
        // Built hidden ahead of time: taking focus here made this invisible window the
        // foreground one, so the main window lost the keyboard. `reveal` focuses it.
        .focused(false)
        .build()?;
    Ok(())
}

/// Hides the window and asks its page for little memory until it shows again.
fn hide<R: Runtime>(w: &tauri::WebviewWindow<R>) {
    let _ = w.hide();
    crate::webview_idle::set_memory_low(w.as_ref(), true);
}

fn reveal<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window(QUICK_LABEL) {
        crate::webview_idle::set_memory_low(w.as_ref(), false);
        let _ = w.center();
        let _ = w.show();
        let _ = w.set_focus();
        let _ = AsRef::<Webview<R>>::as_ref(&w).set_focus();
        let _ = w.emit_to(QUICK_LABEL, "quick:shown", ());
    }
}

pub fn prewarm<R: Runtime>(app: &AppHandle<R>) {
    if app.get_webview_window(QUICK_LABEL).is_some() {
        return;
    }
    match build(app) {
        Ok(()) => {
            if let Some(w) = app.get_webview_window(QUICK_LABEL) {
                crate::webview_idle::set_memory_low(w.as_ref(), true);
            }
        }
        Err(err) => log::error!("couldn't create the quick window: {err}"),
    }
}

pub fn toggle<R: Runtime>(app: &AppHandle<R>) {
    match app.get_webview_window(QUICK_LABEL) {
        Some(w) if w.is_visible().unwrap_or(false) => hide(&w),
        Some(_) => reveal(app),
        None => {
            prewarm(app);
            reveal(app);
        }
    }
}

/// Builds the hidden quick window ahead of its first use. The main window asks once it's drawn,
/// so the second WebView doesn't load while the app starts. A test run (NYXS_DATA_DIR) has no
/// quick window: its shortcut isn't registered either. Async: building a window from a command
/// on the main thread can deadlock on Windows.
#[tauri::command(async)]
pub fn quick_prewarm<R: Runtime>(app: AppHandle<R>) {
    if !crate::test_data_dir::active() {
        prewarm(&app);
    }
}

#[tauri::command]
pub fn quick_hide<R: Runtime>(app: AppHandle<R>) {
    if let Some(w) = app.get_webview_window(QUICK_LABEL) {
        hide(&w);
    }
}

#[tauri::command]
pub fn quick_submit<R: Runtime>(app: AppHandle<R>, prompt: String) -> Result<(), String> {
    let prompt = prompt.trim().to_string();
    if prompt.is_empty() {
        return Ok(());
    }
    quick_hide(app.clone());
    // `get_window`, not `get_webview_window`: the latter is `None` while the built-in browser's
    // child webview is open in the main window.
    app.get_window(MAIN_LABEL)
        .ok_or_else(|| "the main window isn't available".to_string())?;
    crate::tray::show_main(&app);
    app.emit_to(MAIN_LABEL, "quick:prompt", prompt)
        .map_err(|e| e.to_string())
}

/// The shortcut that opens the quick window now (None: the user chose none, or it couldn't be
/// registered).
#[cfg(desktop)]
static CURRENT: std::sync::Mutex<Option<tauri_plugin_global_shortcut::Shortcut>> =
    std::sync::Mutex::new(None);

/// Whether the global shortcuts plugin is running (a test run doesn't start it).
#[cfg(desktop)]
static PLUGIN_READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The shortcut before the user changes it. A development build adds Alt, so it doesn't fight
/// an installed Nyxs open at the same time for Ctrl+Shift+Space (the second one to start
/// couldn't register it). The app shows the same default (`desktopSettings.ts`).
#[cfg(desktop)]
fn default_shortcut() -> tauri_plugin_global_shortcut::Shortcut {
    use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};
    let modifiers = if cfg!(debug_assertions) {
        Modifiers::CONTROL | Modifiers::SHIFT | Modifiers::ALT
    } else {
        Modifiers::CONTROL | Modifiers::SHIFT
    };
    Shortcut::new(Some(modifiers), Code::Space)
}

#[cfg(desktop)]
pub fn register_shortcut<R: Runtime>(app: &AppHandle<R>) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

    let plugin = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |app, pressed, event| {
            let current = *CURRENT.lock().unwrap_or_else(|e| e.into_inner());
            if current.as_ref() == Some(pressed) && event.state() == ShortcutState::Pressed {
                toggle(app);
            }
        })
        .build();
    if let Err(err) = app.plugin(plugin) {
        log::error!("couldn't start the global shortcuts plugin: {err}");
        return;
    }
    PLUGIN_READY.store(true, std::sync::atomic::Ordering::SeqCst);
    // The default until the app sends the user's choice (`quick_shortcut_set`).
    let shortcut = default_shortcut();
    match app.global_shortcut().register(shortcut) {
        Ok(()) => *CURRENT.lock().unwrap_or_else(|e| e.into_inner()) = Some(shortcut),
        Err(err) => log::warn!("{shortcut} is already in use by another app: {err}"),
    }
}

/// Changes the shortcut that opens the quick window: an accelerator ("Ctrl+Alt+K"), an empty
/// string for the default, or None for no shortcut. A shortcut another app holds is refused and
/// the previous one stays.
#[cfg(desktop)]
#[tauri::command]
pub fn quick_shortcut_set<R: Runtime>(
    app: AppHandle<R>,
    accelerator: Option<String>,
) -> Result<(), String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

    if !PLUGIN_READY.load(std::sync::atomic::Ordering::SeqCst) {
        return Ok(());
    }
    let wanted: Option<Shortcut> = match accelerator.as_deref().map(str::trim) {
        None => None,
        Some("") => Some(default_shortcut()),
        Some(text) => Some(
            text.parse::<Shortcut>()
                .map_err(|e| format!("\"{text}\" isn't a shortcut: {e}"))?,
        ),
    };
    let mut current = CURRENT.lock().unwrap_or_else(|e| e.into_inner());
    if *current == wanted {
        return Ok(());
    }
    let gs = app.global_shortcut();
    let old = current.take();
    if let Some(old) = old {
        let _ = gs.unregister(old);
    }
    let Some(new) = wanted else {
        return Ok(());
    };
    match gs.register(new) {
        Ok(()) => {
            *current = Some(new);
            Ok(())
        }
        Err(err) => {
            log::warn!("{new} is already in use by another app: {err}");
            if let Some(old) = old {
                if gs.register(old).is_ok() {
                    *current = Some(old);
                }
            }
            Err(format!("{new} is already in use by another app"))
        }
    }
}

#[cfg(all(test, desktop))]
mod tests {
    use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};

    #[test]
    fn accelerators_from_the_settings_parse() {
        let s: Shortcut = "Ctrl+Alt+K".parse().unwrap();
        assert_eq!(
            s,
            Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyK)
        );
        let s: Shortcut = "Ctrl+Shift+Space".parse().unwrap();
        assert_eq!(
            s,
            Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space)
        );
        assert!("Ctrl+".parse::<Shortcut>().is_err());
    }
}
