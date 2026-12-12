//! One Nyxs at a time: opening it again brings the window that is already open to the front, also
//! when closing it only hid it in the tray, and the new process ends. Two copies shared the same
//! data, and updating one ended the other with its turns in progress (`update_prep`).
//!
//! The running copy is found by the app's identifier, and lets go of it as soon as it starts
//! closing (`release`).

use tauri::{AppHandle, Builder, Wry};

/// Whether this process is the app the user opens. These run next to it:
/// - a development build, which has the installed app's identifier;
/// - a test run (`NYXS_DATA_DIR`), which has a data folder of its own;
/// - a headless run (`-p`, `--job`), whose prompt would be lost in the window already open.
fn applies(debug_build: bool, test_run: bool, headless: bool) -> bool {
    !debug_build && !test_run && !headless
}

/// Adds the check to the app. Call it before any other plugin: they start in the order they were
/// added, and a second copy must end before the rest open the app's files.
pub fn guard(builder: Builder<Wry>) -> Builder<Wry> {
    if !applies(
        cfg!(debug_assertions),
        crate::test_data_dir::active(),
        crate::headless::is_headless(),
    ) {
        return builder;
    }
    builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        log::info!("Nyxs was opened again: showing the window already open");
        crate::tray::show_main(app);
    }))
}

/// Stops being the running copy. Called on `RunEvent::Exit`, before the app's own cleanup: that
/// takes seconds with no window, and Nyxs opened meanwhile would hand over to a copy that is
/// closing and end too, leaving none. The plugin alone only lets go after the cleanup.
pub fn release(app: &AppHandle<Wry>) {
    tauri_plugin_single_instance::destroy(app);
}

#[cfg(test)]
mod tests {
    use super::applies;

    #[test]
    fn only_the_app_the_user_opens_is_single() {
        assert!(applies(false, false, false));
        assert!(!applies(true, false, false), "a development build");
        assert!(!applies(false, true, false), "a test run");
        assert!(!applies(false, false, true), "a headless run");
    }
}
