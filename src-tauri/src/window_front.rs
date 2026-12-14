//! Whether the user is working in Nyxs' window, asked by what only decorates it (a theme's scene),
//! which rests while another app is in front (`src/lib/windowInFront.ts`).

use tauri::{Runtime, WebviewWindow};

/// The window or anything inside it has the keyboard, the built-in browser included: the page
/// can't tell that one from another app.
#[tauri::command]
pub fn window_in_front<R: Runtime>(window: WebviewWindow<R>) -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetAncestor, GetForegroundWindow, GA_ROOTOWNER,
        };
        let Ok(hwnd) = window.hwnd() else { return true };
        // A dialog of ours (open a file, say) is a window of its own with this one as its owner.
        let front = unsafe { GetAncestor(GetForegroundWindow(), GA_ROOTOWNER) };
        front as isize == hwnd.0 as isize
    }
    #[cfg(not(windows))]
    {
        window.is_focused().unwrap_or(true)
    }
}
