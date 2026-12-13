//! Nyxs always opens in a window of the same size (tauri.conf.json's), in the middle of the
//! display it was last on, however it was left: maximized, full screen or resized. Opening it is
//! starting it, and also bringing it back from the tray, where closing it only hides it.
//!
//! The window-state plugin still saves where the window is, but doesn't put it back there: it
//! only tells which display it was on, so the relaunch after an update doesn't jump to another.

use tauri::{AppHandle, Manager, Monitor, PhysicalPosition, PhysicalSize, Runtime, Window};
use tauri_plugin_window_state::AppHandleExt;

use crate::MAIN_LABEL;

/// The most of a display's work area the window takes, where its own size doesn't fit.
const MAX_SHARE: f64 = 0.9;

/// A maximized window is saved a few pixels outside its display's corner (more with a larger
/// scale); this far in, it is inside.
const PAST_THE_EDGE: f64 = 100.0;

/// Where a window of `size` (logical px) goes in a display's work area (physical px): position
/// and size, in physical px.
fn start_rect(
    size: (f64, f64),
    work: (i32, i32, u32, u32),
    scale: f64,
) -> ((i32, i32), (u32, u32)) {
    let (x, y, w, h) = work;
    let fit =
        |wanted: f64, room: u32| (wanted * scale).min(f64::from(room) * MAX_SHARE).round() as u32;
    let (width, height) = (fit(size.0, w), fit(size.1, h));
    (
        (x + ((w - width) / 2) as i32, y + ((h - height) / 2) as i32),
        (width, height),
    )
}

/// A point inside the main window as the plugin saved it, to know which display it was on.
fn last_spot(saved: &str) -> Option<(f64, f64)> {
    let all: serde_json::Value = serde_json::from_str(saved).ok()?;
    let w = all.get(MAIN_LABEL)?;
    let n = |key: &str| w.get(key)?.as_f64();
    let (x, y) = (n("x")?, n("y")?);
    if w.get("maximized")?.as_bool()? {
        // Its saved size is the one it had before it was maximized.
        return Some((x + PAST_THE_EDGE, y + PAST_THE_EDGE));
    }
    Some((x + n("width")? / 2.0, y + n("height")? / 2.0))
}

/// Puts the window on `display`, or on the one it is on.
fn place<R: Runtime>(w: &Window<R>, display: Option<Monitor>) {
    let Some(display) = display.or_else(|| w.current_monitor().ok().flatten()) else {
        return;
    };
    let windows = &w.config().app.windows;
    let Some(conf) = windows.iter().find(|c| c.label == MAIN_LABEL) else {
        return;
    };
    let work = display.work_area();
    let ((x, y), (width, height)) = start_rect(
        (conf.width, conf.height),
        (
            work.position.x,
            work.position.y,
            work.size.width,
            work.size.height,
        ),
        display.scale_factor(),
    );
    if w.is_fullscreen().unwrap_or(false) {
        let _ = w.set_fullscreen(false);
    }
    if w.is_maximized().unwrap_or(false) {
        let _ = w.unmaximize();
    }
    // The position first: on a display with another scale, arriving there resizes the window.
    let _ = w.set_position(PhysicalPosition::new(x, y));
    let _ = w.set_size(PhysicalSize::new(width, height));
}

/// Places the window when Nyxs starts. A test run keeps its own off the screen, and a headless
/// one hidden.
pub fn open<R: Runtime>(app: &AppHandle<R>) {
    if crate::test_data_dir::active() || crate::headless::is_headless() {
        return;
    }
    let Some(w) = app.get_window(MAIN_LABEL) else {
        return;
    };
    // The strips along the edges that resize a window without a frame: Tauri doesn't add them to
    // one that can hold several webviews until something sets this. The window-state plugin did in
    // passing, while it put the window back as it was.
    #[cfg(windows)]
    let _ = w.set_resizable(true);
    let saved = app
        .path()
        .app_config_dir()
        .ok()
        .and_then(|dir| std::fs::read_to_string(dir.join(app.filename())).ok());
    let last = saved
        .as_deref()
        .and_then(last_spot)
        .and_then(|(x, y)| w.monitor_from_point(x, y).ok().flatten());
    place(&w, last);
    let _ = w.set_focus();
}

/// Places the window again, still hidden, before it comes back from the tray.
pub fn reopen<R: Runtime>(w: &Window<R>) {
    place(w, None);
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: (f64, f64) = (1408.0, 1054.0);

    #[test]
    fn opens_at_its_size_in_the_middle_of_the_display() {
        // 2560×1440 with the taskbar at the bottom.
        assert_eq!(
            start_rect(SIZE, (0, 0, 2560, 1392), 1.0),
            ((576, 169), (1408, 1054))
        );
        // The same on a display to the left of the primary one.
        assert_eq!(
            start_rect(SIZE, (-2560, 0, 2560, 1392), 1.0),
            ((-1984, 169), (1408, 1054))
        );
        // At 150% it takes as many logical pixels.
        assert_eq!(
            start_rect(SIZE, (0, 0, 3840, 2088), 1.5),
            ((864, 253), (2112, 1581))
        );
    }

    #[test]
    fn leaves_room_around_it_on_a_display_it_does_not_fit_in() {
        // 1920×1080: its width fits, its height doesn't.
        assert_eq!(
            start_rect(SIZE, (0, 0, 1920, 1032), 1.0),
            ((256, 51), (1408, 929))
        );
        // A 1366×768 laptop.
        assert_eq!(
            start_rect(SIZE, (0, 0, 1366, 720), 1.0),
            ((68, 36), (1229, 648))
        );
    }

    #[test]
    fn finds_the_display_it_was_last_on() {
        let saved = |x: i32, y: i32, maximized: bool| {
            format!(
                r#"{{"main":{{"width":1120,"height":1408,"x":{x},"y":{y},"prev_x":-281,"prev_y":29,"maximized":{maximized},"visible":true,"decorated":false,"fullscreen":false}}}}"#
            )
        };
        // Maximized on the second display: its corner, not the middle of its old size.
        assert_eq!(last_spot(&saved(2552, -8, true)), Some((2652.0, 92.0)));
        assert_eq!(last_spot(&saved(100, 40, false)), Some((660.0, 744.0)));
        assert_eq!(last_spot("{}"), None);
        assert_eq!(last_spot("not json"), None);
    }

    /// The macOS file repeats the window (Tauri replaces the list, it doesn't merge it).
    #[test]
    fn both_configurations_open_the_same_window() {
        let main = |conf: &str| {
            let conf: serde_json::Value = serde_json::from_str(conf).unwrap();
            let w = conf["app"]["windows"][0].clone();
            (
                w["width"].as_f64(),
                w["height"].as_f64(),
                w["maximized"].as_bool(),
                w["center"].as_bool(),
            )
        };
        let windows = main(include_str!("../tauri.conf.json"));
        assert_eq!(
            windows,
            (Some(SIZE.0), Some(SIZE.1), Some(false), Some(true))
        );
        assert_eq!(main(include_str!("../tauri.macos.conf.json")), windows);
    }
}
