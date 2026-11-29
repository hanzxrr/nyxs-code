//! How long the start-up takes, by stages. The backend notes when the process started and when
//! the app's setup finished; the interface adds its own stages (mounted, sidebar painted, ready
//! to type, `src/lib/perfWatch.ts`) and writes the `[startup]` line to the log.

use std::sync::OnceLock;
use std::time::{Duration, Instant};

static STARTED: OnceLock<Instant> = OnceLock::new();
static SETUP: OnceLock<Duration> = OnceLock::new();

fn started() -> Instant {
    *STARTED.get_or_init(Instant::now)
}

/// The first thing `run` does: start-up times count from here.
pub fn process_started() {
    started();
}

/// The end of the app's setup (plugins, log, paths, windows).
pub fn setup_done() {
    let took = started().elapsed();
    if SETUP.set(took).is_ok() {
        log::info!(
            "[startup] setup done {} ms after the process started",
            took.as_millis()
        );
    }
}

/// When the setup finished and how long the process has been running, both in ms, so the
/// interface can place its own stages on the same clock.
#[tauri::command]
pub fn nyxs_startup_marks() -> serde_json::Value {
    serde_json::json!({
        "sinceStartMs": started().elapsed().as_secs_f64() * 1000.0,
        "setupMs": SETUP.get().map_or(0.0, |d| d.as_secs_f64() * 1000.0),
    })
}
