//! Wakes the PC from sleep for the next routine: a Windows waitable timer set with `fResume`,
//! the same mechanism as a scheduled task's "Wake the computer to run this task". It only works
//! while Nyxs runs (asleep with the PC); a routine whose time came with the app closed is caught
//! as missed when it opens (src/lib/scheduler.ts). Windows honours it only when "Allow wake
//! timers" is on in the power plan, which many laptops turn off on battery.

/// How long before the routine the PC wakes, so the app's scheduler is running again on the
/// minute.
#[cfg(windows)]
const WAKE_EARLY_MS: u64 = 60_000;

#[cfg(windows)]
mod imp {
    use std::sync::{Mutex, OnceLock};
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_SUPPORTED};
    use windows_sys::Win32::System::Power::{SetThreadExecutionState, ES_SYSTEM_REQUIRED};
    use windows_sys::Win32::System::Threading::{
        CancelWaitableTimer, CreateWaitableTimerW, SetWaitableTimer, WaitForSingleObject, INFINITE,
    };

    /// 100 ns intervals between 1601-01-01 (FILETIME's epoch) and 1970-01-01.
    const UNIX_EPOCH_AS_FILETIME: i64 = 116_444_736_000_000_000;

    /// The timer's handle, as an integer: a raw `HANDLE` isn't `Send`. Made once and kept for the
    /// whole run, with one thread waiting on it.
    fn timer() -> Option<usize> {
        static TIMER: OnceLock<Option<usize>> = OnceLock::new();
        *TIMER.get_or_init(|| {
            // Auto-reset: each wake lets the waiting thread through once.
            let h = unsafe { CreateWaitableTimerW(std::ptr::null(), 0, std::ptr::null()) };
            if h.is_null() {
                log::warn!("couldn't create the routines' wake timer");
                return None;
            }
            let raw = h as usize;
            std::thread::Builder::new()
                .name("routine-wake".into())
                .spawn(move || loop {
                    unsafe { WaitForSingleObject(raw as _, INFINITE) };
                    // A timer wake is "unattended": with no input Windows sleeps again within
                    // about two minutes. This resets the idle clock; the routine's turn then
                    // keeps the PC awake while it works (useKeepAwakeWhileWorking).
                    unsafe { SetThreadExecutionState(ES_SYSTEM_REQUIRED) };
                    log::info!("the routines' wake timer went off");
                })
                .ok()?;
            Some(raw)
        })
    }

    pub fn set(at_unix_ms: Option<u64>) -> Result<(), String> {
        static LAST: Mutex<Option<u64>> = Mutex::new(None);
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        if *last == at_unix_ms {
            return Ok(());
        }
        let h = timer().ok_or("no wake timer")?;
        match at_unix_ms {
            None => {
                unsafe { CancelWaitableTimer(h as _) };
            }
            Some(at) => {
                let at = at.saturating_sub(super::WAKE_EARLY_MS);
                // A positive due time is an absolute UTC FILETIME.
                let due = UNIX_EPOCH_AS_FILETIME + (at as i64).saturating_mul(10_000);
                let ok = unsafe { SetWaitableTimer(h as _, &due, 0, None, std::ptr::null(), 1) };
                if ok == 0 {
                    let code = unsafe { GetLastError() };
                    return Err(format!("SetWaitableTimer failed ({code})"));
                }
                if unsafe { GetLastError() } == ERROR_NOT_SUPPORTED {
                    log::warn!("this PC can't be woken by a timer; the routine runs when it wakes");
                }
            }
        }
        *last = at_unix_ms;
        Ok(())
    }
}

/// Wakes the PC from sleep at `at_ms` (Unix ms) for the next routine, replacing the previous
/// time; `None` takes it away. Does nothing outside Windows.
#[tauri::command]
pub fn routine_wake_at(at_ms: Option<u64>) -> Result<(), String> {
    #[cfg(windows)]
    {
        imp::set(at_ms)
    }
    #[cfg(not(windows))]
    {
        let _ = at_ms;
        Ok(())
    }
}
