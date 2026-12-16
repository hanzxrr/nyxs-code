//! "Keep the computer awake": stops the system from going to sleep. Two reasons hold it: the
//! "Keep computer awake" switch (Settings › Desktop app and the title bar's menu; the app saves it
//! and sends it at start), and work in progress (turns or routines running, which the
//! app reports with `keep_awake_working` and lets go once it is idle). Either one keeps it on.

use std::sync::Mutex;

struct State {
    /// The title bar's switch.
    manual: bool,
    /// Turns or routines are running.
    working: bool,
    guard: Option<Guard>,
}

static STATE: Mutex<State> = Mutex::new(State {
    manual: false,
    working: false,
    guard: None,
});

/// Takes or lets go of the request so it matches the two reasons.
fn sync(state: &mut State) -> Result<(), String> {
    if !(state.manual || state.working) {
        state.guard = None;
    } else if state.guard.is_none() {
        state.guard = Some(Guard::acquire()?);
    }
    Ok(())
}

/// Windows: a thread of its own holds the request, since `SetThreadExecutionState` belongs to
/// the thread that set it. Dropping the sender lets that thread clear it and end.
#[cfg(windows)]
struct Guard(#[allow(dead_code)] std::sync::mpsc::Sender<()>);

#[cfg(windows)]
impl Guard {
    fn acquire() -> Result<Self, String> {
        use windows_sys::Win32::System::Power::{
            SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED,
        };
        let (stop_tx, stop_rx) = std::sync::mpsc::channel::<()>();
        let (ready_tx, ready_rx) = std::sync::mpsc::channel::<bool>();
        std::thread::Builder::new()
            .name("nyxs-keep-awake".into())
            .spawn(move || {
                // SAFETY: plain Win32 calls with constant flags.
                let ok =
                    unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) } != 0;
                let _ = ready_tx.send(ok);
                if ok {
                    let _ = stop_rx.recv();
                    unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
                }
            })
            .map_err(|e| e.to_string())?;
        if ready_rx.recv().unwrap_or(false) {
            Ok(Guard(stop_tx))
        } else {
            Err("Windows didn't accept the request to stay awake.".into())
        }
    }
}

/// macOS and Linux: a helper process holds the request, and ends on its own with Nyxs.
#[cfg(not(windows))]
struct Guard(std::process::Child);

#[cfg(not(windows))]
impl Guard {
    fn acquire() -> Result<Self, String> {
        let pid = std::process::id().to_string();
        #[cfg(target_os = "macos")]
        let child = std::process::Command::new("caffeinate")
            .args(["-i", "-w", &pid])
            .spawn();
        #[cfg(not(target_os = "macos"))]
        let child = std::process::Command::new("systemd-inhibit")
            .args([
                "--what=idle:sleep",
                "--who=Nyxs",
                "--why=Keep the computer awake",
                "tail",
                "--pid",
                &pid,
                "-f",
                "/dev/null",
            ])
            .spawn();
        child
            .map(Guard)
            .map_err(|e| format!("Couldn't keep the computer awake: {e}"))
    }
}

#[cfg(not(windows))]
impl Drop for Guard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// The title bar's switch: turns it on or off and returns whether it is on now.
#[tauri::command(async)]
pub fn keep_awake_set(on: bool) -> Result<bool, String> {
    let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
    state.manual = on;
    if let Err(e) = sync(&mut state) {
        state.manual = false;
        return Err(e);
    }
    Ok(state.manual)
}

/// Whether the switch is on (work in progress doesn't count: the switch shows the user's choice).
#[tauri::command]
pub fn keep_awake_get() -> bool {
    STATE.lock().unwrap_or_else(|e| e.into_inner()).manual
}

/// Work started or ended: turns or routines are running (`true`) or none is (`false`).
/// Returns whether the computer is kept awake now, for either reason.
#[tauri::command(async)]
pub fn keep_awake_working(on: bool) -> Result<bool, String> {
    let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
    state.working = on;
    if let Err(e) = sync(&mut state) {
        state.working = false;
        return Err(e);
    }
    Ok(state.guard.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn held() -> bool {
        STATE
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .guard
            .is_some()
    }

    // One test, since both reasons share the process-wide state.
    #[test]
    fn either_reason_keeps_it_awake() {
        assert!(!keep_awake_get());
        assert_eq!(keep_awake_set(true), Ok(true));
        assert_eq!(keep_awake_set(true), Ok(true));
        assert!(keep_awake_get());
        assert_eq!(keep_awake_set(false), Ok(false));
        assert!(!keep_awake_get() && !held());

        assert_eq!(keep_awake_working(true), Ok(true));
        assert!(held() && !keep_awake_get());
        // Switching it off by hand doesn't end the hold that work in progress asked for.
        assert_eq!(keep_awake_set(true), Ok(true));
        assert_eq!(keep_awake_set(false), Ok(false));
        assert!(held());
        // Nor does the work ending end the switch.
        assert_eq!(keep_awake_set(true), Ok(true));
        assert_eq!(keep_awake_working(false), Ok(true));
        assert!(held());
        assert_eq!(keep_awake_set(false), Ok(false));
        assert!(!held());
    }
}
