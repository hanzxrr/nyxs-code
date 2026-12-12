//! Voice calls on Claude's own voice mode, the one Claude Desktop and Duet use. It lives on
//! claude.ai and signs in with the claude.ai login, so it runs in a webview of the built-in
//! browser's profile, placed off the window, on a page of claude.ai's own address. The engine
//! (src/lib/claudeVoice/live/page.ts) talks to the voice service from there; the app reaches it
//! only through `claude_voice_live_run`, which can't touch any other page.

use std::time::Duration;

use tauri::AppHandle;

/// The tab of the call's page: VOICE_TAB in src/lib/claudeVoice/live/protocol.ts.
pub(crate) const VOICE_TAB: &str = "claude-voice";
const PAGE_TIMEOUT: Duration = Duration::from_secs(5);

/// Whether an address is claude.ai's own (the call's page and the voice service's origin).
#[cfg_attr(not(windows), allow(dead_code))]
fn is_claude_ai(uri: &str) -> bool {
    tauri::Url::parse(uri)
        .ok()
        .is_some_and(|u| u.scheme() == "https" && u.host_str() == Some("claude.ai"))
}

/// Runs one of the engine's scripts in the call's page and answers with its result, as JSON.
#[tauri::command(async)]
pub fn claude_voice_live_run(app: AppHandle, script: String) -> Result<String, String> {
    let wv = crate::preview_webview::find(&app, VOICE_TAB).ok_or("The call's page isn't open.")?;
    let (send, receive) = std::sync::mpsc::channel();
    wv.eval_with_callback(script, move |result| {
        let _ = send.send(result);
    })
    .map_err(|e| format!("Couldn't reach the call's page: {e}"))?;
    receive
        .recv_timeout(PAGE_TIMEOUT)
        .map_err(|_| "The call's page didn't answer.".to_string())
}

/// Lets the call's page use the microphone without a prompt (nobody sees that page, so a prompt
/// would wait forever). Only that webview, and only while it is on claude.ai.
#[cfg(windows)]
#[tauri::command(async)]
pub fn claude_voice_live_allow_mic(app: AppHandle) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
        COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    };
    use webview2_com::PermissionRequestedEventHandler;
    let wv = crate::preview_webview::find(&app, VOICE_TAB).ok_or("The call's page isn't open.")?;
    let (send, receive) = std::sync::mpsc::channel();
    wv.with_webview(move |pw| unsafe {
        let added = (|| -> Result<(), String> {
            let core = pw.controller().CoreWebView2().map_err(|e| e.to_string())?;
            let handler = PermissionRequestedEventHandler::create(Box::new(|_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                args.PermissionKind(&mut kind)?;
                if kind != COREWEBVIEW2_PERMISSION_KIND_MICROPHONE {
                    return Ok(());
                }
                let mut uri = windows_core::PWSTR::null();
                args.Uri(&mut uri)?;
                if is_claude_ai(&webview2_com::take_pwstr(uri)) {
                    args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                }
                Ok(())
            }));
            let mut token = 0i64;
            core.add_PermissionRequested(&handler, &mut token)
                .map_err(|e| e.to_string())
        })();
        let _ = send.send(added);
    })
    .map_err(|e| format!("Couldn't reach the call's page: {e}"))?;
    receive
        .recv_timeout(PAGE_TIMEOUT)
        .map_err(|_| "The call's page didn't answer.".to_string())?
}

/// Elsewhere the webview asks the user, as any page does.
#[cfg(not(windows))]
#[tauri::command(async)]
pub fn claude_voice_live_allow_mic(_app: AppHandle) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::is_claude_ai;

    #[test]
    fn only_claude_ai_gets_the_microphone() {
        assert!(is_claude_ai("https://claude.ai/api/organizations"));
        assert!(is_claude_ai("https://claude.ai/"));
        assert!(!is_claude_ai("http://claude.ai/"));
        assert!(!is_claude_ai("https://claude.ai.evil.com/"));
        assert!(!is_claude_ai("https://evil.com/?claude.ai"));
        assert!(!is_claude_ai("https://preview.claude.ai/"));
    }
}
