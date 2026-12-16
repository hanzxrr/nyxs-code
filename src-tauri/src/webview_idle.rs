//! Pages out of sight stop drawing and give memory back.
//!
//! WebView2 can't tell when the window around it is minimized or hidden: wry leaves the
//! controller visible, so the page keeps its frames, timers and memory as if it were on screen.
//! Here the app tells it, as Microsoft asks of hosts (`ICoreWebView2Controller::IsVisible`):
//!
//! - The main window, minimized or hidden in the tray, while no turn or routine runs
//!   (`webview_idle_working`): its page and the browser tabs in it are set not visible, and the
//!   page is asked for little memory (`MemoryUsageTargetLevel` low). It is never suspended. A
//!   hidden page's timer chains run once a minute after five minutes (Chromium's intensive
//!   throttling), which would hold up a turn's waits: so with work in progress the page stays
//!   visible, and it goes idle once the work ends. Turning the throttling off needs browser
//!   arguments, and WebView2 refuses to start a window whose arguments differ from those of
//!   another Nyxs already using the data folder (0x8007139F: an update starting while the old
//!   version's WebView2 is still alive). Shown again, everything is put back, before the window
//!   takes the focus.
//! - The quick window and the computer-use frames, while hidden (`set_memory_low`,
//!   `set_page_visible`).

use tauri::{Runtime, Webview};

/// Asks a page for little memory (`low`) or for the normal amount again.
pub fn set_memory_low<R: Runtime>(wv: &Webview<R>, low: bool) {
    #[cfg(windows)]
    let _ = wv.with_webview(move |pw| unsafe { native::set_memory_low(&pw.controller(), low) });
    #[cfg(not(windows))]
    let _ = (wv, low);
}

/// `set_memory_low` for a controller at hand, on the main thread.
///
/// # Safety
/// Call it on the thread that owns the controller (inside `with_webview` or a WebView2 handler).
#[cfg(windows)]
pub unsafe fn set_memory_low_now(
    controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
    low: bool,
) {
    native::set_memory_low(controller, low);
}

/// Tells a page whether it is on screen, for a window shown and hidden behind Tauri's back (the
/// computer-use frames): hidden, it stops drawing and its timers slow down.
pub fn set_page_visible<R: Runtime>(wv: &Webview<R>, visible: bool) {
    #[cfg(windows)]
    let _ = wv.with_webview(move |pw| unsafe {
        let _ = pw.controller().SetIsVisible(visible);
    });
    #[cfg(not(windows))]
    let _ = (wv, visible);
}

/// Starts following the main window: minimized or hidden, its pages go idle. Windows only;
/// WKWebView and WebKitGTK already know when their window is out of sight.
pub fn watch_main(app: &tauri::AppHandle) {
    #[cfg(windows)]
    main_window::watch(app);
    #[cfg(not(windows))]
    let _ = app;
}

/// Whether the main window is out of sight (minimized or in the tray) with no turn or routine
/// running, so what only watches the app can slow down.
pub fn main_window_idle() -> bool {
    #[cfg(windows)]
    {
        main_window::is_idle()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// Turns or routines are running (`true`) or none is: while they run the main window's page
/// stays visible even out of sight, so its timers aren't throttled to once a minute.
#[tauri::command]
pub fn webview_idle_working(app: tauri::AppHandle, on: bool) {
    #[cfg(windows)]
    main_window::set_working(&app, on);
    #[cfg(not(windows))]
    let _ = (app, on);
}

#[cfg(windows)]
mod native {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Controller, ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    pub(super) unsafe fn set_memory_low(controller: &ICoreWebView2Controller, low: bool) {
        let level = if low {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        if let Ok(core) = controller
            .CoreWebView2()
            .and_then(|c| c.cast::<ICoreWebView2_19>())
        {
            let _ = core.SetMemoryUsageTargetLevel(level);
        }
    }
}

#[cfg(windows)]
mod main_window {
    use std::cell::RefCell;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::OnceLock;

    use tauri::{AppHandle, Manager};
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Controller, COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC,
    };
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, IsIconic, IsWindowVisible, PostMessageW, RegisterWindowMessageW,
        GWL_STYLE, SIZE_MINIMIZED, WM_NCDESTROY, WM_SETFOCUS, WM_SHOWWINDOW, WM_SIZE, WS_VISIBLE,
    };
    use windows_core::w;

    use crate::MAIN_LABEL;

    const SUBCLASS_ID: usize = 0x4e79_7873;

    static APP: OnceLock<AppHandle> = OnceLock::new();
    /// Whether the main window is minimized or hidden.
    static OUT_OF_SIGHT: AtomicBool = AtomicBool::new(false);
    /// Whether turns or routines are running (`webview_idle_working`).
    static WORKING: AtomicBool = AtomicBool::new(false);
    /// Whether the main window's pages are idle now: out of sight with no work running.
    static IDLE: AtomicBool = AtomicBool::new(false);
    /// A pass over the browser tabs is already queued.
    static QUEUED: AtomicBool = AtomicBool::new(false);

    thread_local! {
        /// The main page's controller, kept on the main thread (where the window's messages
        /// arrive) so it is shown again before wry hands it the focus.
        static MAIN: RefCell<Option<ICoreWebView2Controller>> = const { RefCell::new(None) };
    }

    /// The message the window posts itself to bring the browser tabs along, outside the
    /// message that changed its state.
    fn tabs_message() -> u32 {
        static ID: OnceLock<u32> = OnceLock::new();
        *ID.get_or_init(|| unsafe { RegisterWindowMessageW(w!("Nyxs.MainWindowIdle")) })
    }

    pub(super) fn watch(app: &AppHandle) {
        let (Some(window), Some(page)) = (app.get_window(MAIN_LABEL), app.get_webview(MAIN_LABEL))
        else {
            return;
        };
        let Ok(hwnd) = window.hwnd() else { return };
        let hwnd = hwnd.0 as isize;
        if APP.set(app.clone()).is_err() {
            return;
        }
        let _ = page.with_webview(move |pw| {
            MAIN.with(|m| *m.borrow_mut() = Some(pw.controller()));
            // After wry's own subclass, so this one sees each message first.
            unsafe {
                let _ = SetWindowSubclass(HWND(hwnd as _), Some(on_message), SUBCLASS_ID, 0);
            }
        });
    }

    unsafe extern "system" fn on_message(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        let out_of_sight = || IsIconic(hwnd).as_bool() || !IsWindowVisible(hwnd).as_bool();
        match msg {
            WM_SIZE => set_idle(
                hwnd,
                wparam.0 == SIZE_MINIMIZED as usize || !IsWindowVisible(hwnd).as_bool(),
            ),
            // Sent before the window shows or hides.
            WM_SHOWWINDOW => set_idle(hwnd, wparam.0 == 0 || IsIconic(hwnd).as_bool()),
            WM_SETFOCUS => set_idle(hwnd, out_of_sight()),
            WM_NCDESTROY => {
                let _ = RemoveWindowSubclass(hwnd, Some(on_message), SUBCLASS_ID);
                MAIN.with(|m| m.borrow_mut().take());
            }
            m if m == tabs_message() => {
                QUEUED.store(false, Ordering::SeqCst);
                follow_tabs(IDLE.load(Ordering::SeqCst));
                return LRESULT(0);
            }
            _ => {}
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    pub(super) fn is_idle() -> bool {
        IDLE.load(Ordering::SeqCst)
    }

    /// Work started or ended: applied on the main thread, where the window's controller lives.
    pub(super) fn set_working(app: &AppHandle, on: bool) {
        if WORKING.swap(on, Ordering::SeqCst) == on {
            return;
        }
        let Some(window) = app.get_window(MAIN_LABEL) else {
            return;
        };
        let Ok(hwnd) = window.hwnd() else { return };
        let hwnd = hwnd.0 as isize;
        let _ = app.run_on_main_thread(move || unsafe { apply(HWND(hwnd as _)) });
    }

    unsafe fn set_idle(hwnd: HWND, out_of_sight: bool) {
        OUT_OF_SIGHT.store(out_of_sight, Ordering::SeqCst);
        apply(hwnd);
    }

    unsafe fn apply(hwnd: HWND) {
        let idle = OUT_OF_SIGHT.load(Ordering::SeqCst) && !WORKING.load(Ordering::SeqCst);
        if IDLE.swap(idle, Ordering::SeqCst) == idle {
            return;
        }
        log::info!(
            "[idle] the main window is {}: its pages are {}",
            if idle { "out of sight" } else { "back" },
            if idle { "idle" } else { "drawing again" }
        );
        if let Some(main) = MAIN.with(|m| m.borrow().clone()) {
            let _ = main.SetIsVisible(!idle);
            super::native::set_memory_low(&main, idle);
            // The window already took the focus while its page was hidden: hand it on, as wry
            // does when the window gets it.
            let focus = windows_sys::Win32::UI::Input::KeyboardAndMouse::GetFocus();
            if !idle && std::ptr::eq(focus, hwnd.0) {
                let _ = main.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            }
        }
        if !QUEUED.swap(true, Ordering::SeqCst) {
            let _ = PostMessageW(Some(hwnd), tabs_message(), WPARAM(0), LPARAM(0));
        }
    }

    /// The browser tabs in the window: all out of sight while it is, and back to what their own
    /// window says (wry hides a hidden tab's window) when it comes back.
    fn follow_tabs(idle: bool) {
        let Some(window) = APP.get().and_then(|app| app.get_window(MAIN_LABEL)) else {
            return;
        };
        for wv in window.webviews() {
            if wv.label() == MAIN_LABEL {
                continue;
            }
            let _ = wv.with_webview(move |pw| unsafe {
                let controller = pw.controller();
                let mut container = HWND::default();
                let shown = controller.ParentWindow(&mut container).is_ok()
                    && GetWindowLongPtrW(container, GWL_STYLE) as u32 & WS_VISIBLE.0 != 0;
                let _ = controller.SetIsVisible(!idle && shown);
            });
        }
    }
}
