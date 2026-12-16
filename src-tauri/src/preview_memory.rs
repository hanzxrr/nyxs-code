//! Hidden browser tabs give their memory back.
//!
//! A tab's website lives in a WebView2 of its own, and up to four chats keep their browser
//! alive (`useChatViews.ts`), so pages out of sight would hold hundreds of MB. Hidden, a page
//! is asked to use little memory (`MemoryUsageTargetLevel` low); hidden for `SUSPEND_AFTER`, it
//! is suspended instead (`TrySuspend`: its scripts and timers stop, WebView2 frees what it can).
//! Microsoft advises one or the other, not both: suspending already lowers the memory, and
//! resuming gives it back, so the level goes back to normal before the page is suspended. Shown
//! again, it is resumed at once, and reloaded if it doesn't answer (a suspended page's process
//! can end without a word). A page an agent is driving (a chat in the background drives its
//! browser hidden) is never lowered or suspended while a command runs, nor until
//! `SUSPEND_AFTER` after the last one; one playing sound isn't suspended either.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use tauri::Manager;

/// How long a page stays hidden, and untouched by an agent, before it is suspended.
const SUSPEND_AFTER: Duration = Duration::from_secs(5 * 60);

#[derive(Default)]
struct State {
    hidden: bool,
    /// Agent commands running in the page now.
    busy: u32,
    /// Bumped by every change, so a wait that started before one does nothing.
    generation: u64,
    /// When the last agent command ended.
    used: Option<Instant>,
    /// Asked for low memory (and maybe suspended) and not given it back yet.
    lowered: bool,
}

impl State {
    /// How long until the page may be suspended, or None while an agent has it.
    fn wait_left(&self) -> Option<Duration> {
        if self.busy > 0 {
            return None;
        }
        Some(self.used.map_or(Duration::ZERO, |u| {
            SUSPEND_AFTER.saturating_sub(u.elapsed())
        }))
    }
}

fn states() -> &'static Mutex<HashMap<String, State>> {
    static STATES: OnceLock<Mutex<HashMap<String, State>>> = OnceLock::new();
    STATES.get_or_init(Default::default)
}

fn with_state<R>(label: &str, f: impl FnOnce(&mut State) -> R) -> R {
    let mut map = states().lock().unwrap_or_else(|e| e.into_inner());
    f(map.entry(label.to_string()).or_default())
}

/// The tab's page went out of sight: low memory now unless an agent used it lately, suspended
/// once it has stayed so.
pub(crate) fn hidden(wv: &tauri::Webview) {
    let label = wv.label().to_string();
    let (generation, idle) = with_state(&label, |s| {
        s.hidden = true;
        s.generation += 1;
        let idle = s.wait_left() == Some(Duration::ZERO);
        if idle {
            s.lowered = true;
        }
        (s.generation, idle)
    });
    if idle {
        native::set_low(wv, true);
    }
    schedule(wv.app_handle().clone(), label, generation, SUSPEND_AFTER);
}

/// A page an agent opened out of sight (its chat is in the background): it's about to drive it.
pub(crate) fn opened_hidden(wv: &tauri::Webview) {
    with_state(wv.label(), |s| s.used = Some(Instant::now()));
    hidden(wv);
}

/// The tab's page is on screen again.
pub(crate) fn shown(wv: &tauri::Webview) {
    let lowered = with_state(wv.label(), |s| {
        s.hidden = false;
        s.generation += 1;
        std::mem::take(&mut s.lowered)
    });
    if lowered {
        native::wake(wv);
    }
}

/// The tab's page was closed.
pub(crate) fn forget(label: &str) {
    states()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(label);
}

/// An agent command running in a page: it's woken first if it was lowered, and left alone until
/// `SUSPEND_AFTER` after the last one ends.
pub(crate) struct InUse {
    app: tauri::AppHandle,
    label: String,
}

pub(crate) fn in_use(wv: &tauri::Webview) -> InUse {
    let lowered = with_state(wv.label(), |s| {
        s.busy += 1;
        s.generation += 1;
        std::mem::take(&mut s.lowered)
    });
    if lowered {
        native::wake(wv);
    }
    InUse {
        app: wv.app_handle().clone(),
        label: wv.label().to_string(),
    }
}

impl Drop for InUse {
    fn drop(&mut self) {
        let generation = with_state(&self.label, |s| {
            s.busy = s.busy.saturating_sub(1);
            s.used = Some(Instant::now());
            s.generation += 1;
            (s.hidden && s.busy == 0).then_some(s.generation)
        });
        if let Some(generation) = generation {
            schedule(
                self.app.clone(),
                self.label.clone(),
                generation,
                SUSPEND_AFTER,
            );
        }
    }
}

/// After `wait`, lowers and suspends the page if nothing happened to it meanwhile.
fn schedule(app: tauri::AppHandle, label: String, generation: u64, wait: Duration) {
    std::thread::spawn(move || {
        std::thread::sleep(wait);
        let due = {
            let mut map = states().lock().unwrap_or_else(|e| e.into_inner());
            let Some(s) = map.get_mut(&label) else { return };
            if s.generation != generation || !s.hidden {
                return;
            }
            match s.wait_left() {
                Some(Duration::ZERO) => {
                    s.lowered = true;
                    true
                }
                // Used by an agent since this wait started: wait out the rest.
                Some(left) => {
                    drop(map);
                    return schedule(app, label, generation, left);
                }
                None => false,
            }
        };
        if due {
            if let Some(wv) = app.get_webview(&label) {
                native::suspend(&wv);
            }
        }
    });
}

#[cfg(windows)]
mod native {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::time::Duration;

    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_3, ICoreWebView2_8};
    use webview2_com::{ExecuteScriptCompletedHandler, TrySuspendCompletedHandler};
    use windows_core::{Interface, BOOL, HSTRING};

    /// How long a page just resumed has to answer before it is reloaded.
    const ANSWER_WITHIN: Duration = Duration::from_secs(3);

    pub(super) fn set_low(wv: &tauri::Webview, low: bool) {
        crate::webview_idle::set_memory_low(wv, low);
    }

    /// Suspends the page unless it's playing sound (music or a video the user listens to) or
    /// became visible since (WebView2 refuses a visible one); those stay at low memory.
    pub(super) fn suspend(wv: &tauri::Webview) {
        let label = wv.label().to_string();
        let _ = wv.with_webview(move |pw| unsafe {
            let controller = pw.controller();
            let Ok(core) = controller.CoreWebView2() else {
                return;
            };
            let mut audio = BOOL::default();
            let playing = core
                .cast::<ICoreWebView2_8>()
                .and_then(|c| c.IsDocumentPlayingAudio(&mut audio))
                .is_ok()
                && audio.as_bool();
            let Ok(core) = core.cast::<ICoreWebView2_3>() else {
                return;
            };
            if playing {
                return;
            }
            crate::webview_idle::set_memory_low_now(&controller, false);
            let handler = TrySuspendCompletedHandler::create(Box::new(move |result, ok| {
                if result.is_ok() && ok {
                    log::info!("browser tab {label}: suspended while hidden");
                } else {
                    crate::webview_idle::set_memory_low_now(&controller, true);
                }
                Ok(())
            }));
            let _ = core.TrySuspend(&handler);
        });
    }

    /// Normal memory again, and running if it was suspended. A resumed page has to answer a
    /// script within `ANSWER_WITHIN`, or it is loaded again.
    pub(super) fn wake(wv: &tauri::Webview) {
        set_low(wv, false);
        let page = wv.clone();
        let _ = wv.with_webview(move |pw| unsafe {
            let Ok(core) = pw
                .controller()
                .CoreWebView2()
                .and_then(|c| c.cast::<ICoreWebView2_3>())
            else {
                return;
            };
            let mut suspended = BOOL::default();
            if !(core.IsSuspended(&mut suspended).is_ok() && suspended.as_bool()) {
                return;
            }
            let _ = core.Resume();
            let answered = Arc::new(AtomicBool::new(false));
            let alive = answered.clone();
            let handler = ExecuteScriptCompletedHandler::create(Box::new(move |result, _| {
                alive.store(result.is_ok(), Ordering::SeqCst);
                Ok(())
            }));
            if core.ExecuteScript(&HSTRING::from("1"), &handler).is_err() {
                return reload(&page, "couldn't run a script");
            }
            std::thread::spawn(move || {
                std::thread::sleep(ANSWER_WITHIN);
                if !answered.load(Ordering::SeqCst) {
                    reload(&page, "didn't answer");
                }
            });
        });
    }

    fn reload(wv: &tauri::Webview, why: &str) {
        log::warn!(
            "browser tab {}: resumed but {why}; reloading it",
            wv.label()
        );
        let _ = wv.reload();
    }
}

/// WKWebView and WebKitGTK have neither: a hidden page keeps running as before.
#[cfg(not(windows))]
mod native {
    pub(super) fn set_low(_wv: &tauri::Webview, _low: bool) {}
    pub(super) fn suspend(_wv: &tauri::Webview) {}
    pub(super) fn wake(_wv: &tauri::Webview) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_agent_keeps_the_page_awake_while_it_works_and_for_a_while_after() {
        let mut s = State::default();
        assert_eq!(
            s.wait_left(),
            Some(Duration::ZERO),
            "never used: right away"
        );
        s.busy = 1;
        assert_eq!(s.wait_left(), None, "a command is running");
        s.busy = 0;
        s.used = Some(Instant::now());
        let left = s.wait_left().unwrap();
        assert!(left > SUSPEND_AFTER - Duration::from_secs(5), "{left:?}");
        s.used = Some(Instant::now() - SUSPEND_AFTER - Duration::from_secs(1));
        assert_eq!(s.wait_left(), Some(Duration::ZERO));
    }
}
