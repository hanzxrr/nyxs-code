//! Errors that commands send to the frontend.
//!
//! A `CmdError` reaches JavaScript as `{ code, message, params }`. The UI looks `code` up in
//! `errors` in `src/locales/*.ts` and fills its `{placeholders}` from `params`, so the user reads
//! it in their language. `message` is the English text: what the agent sees in a tool result,
//! what logs keep, and what the UI shows for a code it doesn't know.
//!
//! Every code lives here as a constructor, so this file is the list the locales must cover
//! (`src/lib/__tests__/backendErrors.test.ts` checks it). Errors only the agent reads stay plain
//! English `String`s; `?` turns them into code `other`.

use serde::Serialize;
use serde_json::{Map, Value};
use std::fmt;

#[derive(Debug, Clone, Serialize)]
pub struct CmdError {
    pub code: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Map::is_empty")]
    pub params: Map<String, Value>,
}

impl CmdError {
    fn new(code: &'static str, message: String) -> Self {
        Self {
            code,
            message,
            params: Map::new(),
        }
    }

    fn with(mut self, key: &str, value: impl fmt::Display) -> Self {
        self.params
            .insert(key.to_string(), Value::String(value.to_string()));
        self
    }

    // ── Agent CLIs (Claude Code, Codex, Gemini…)

    pub fn cli_not_installed(name: &str) -> Self {
        Self::new("cliNotInstalled", format!("{name} isn't installed")).with("name", name)
    }

    /// Like `cli_not_installed`, for a chat that tried to use it: points to where to connect it.
    pub fn cli_not_connected(name: &str) -> Self {
        Self::new(
            "cliNotConnected",
            format!("{name} isn't installed. Connect it in Settings → Providers."),
        )
        .with("name", name)
    }

    /// A local server Nyxs didn't start still listens after being stopped.
    pub fn server_stop_failed(port: u16) -> Self {
        Self::new(
            "serverStopFailed",
            format!("The server on port {port} is still running after trying to stop it"),
        )
        .with("port", port)
    }

    /// Installing a CLI with its own installer failed.
    pub fn cli_install_failed(name: &str, detail: impl fmt::Display) -> Self {
        Self::new(
            "cliInstallFailed",
            format!("Couldn't install {name}: {detail}"),
        )
        .with("name", name)
        .with("detail", detail)
    }

    // ── Voice calls with Claude (the `user:voice` scope on the Claude Code login)

    /// No Claude Code login with a refresh token to add voice calls to.
    pub fn voice_not_signed_in() -> Self {
        Self::new(
            "voiceNotSignedIn",
            "Sign in to Claude Code with your Claude account to turn on voice calls".into(),
        )
    }

    /// The login can't be opened for writing: nothing was changed.
    pub fn voice_login_locked(detail: impl fmt::Display) -> Self {
        Self::new(
            "voiceLoginLocked",
            format!("Voice calls weren't turned on, and the Claude login wasn't changed: {detail}"),
        )
        .with("detail", detail)
    }

    /// Anthropic didn't add voice calls to the login.
    pub fn voice_scope_refused(detail: impl fmt::Display) -> Self {
        Self::new(
            "voiceScopeRefused",
            format!("Claude didn't turn on voice calls for this account: {detail}"),
        )
        .with("detail", detail)
    }

    /// The renewed login couldn't be saved where Claude Code reads it.
    /// With `kept_copy`, the account's saved copy in Settings → Agents holds it.
    pub fn voice_login_unsaved(detail: impl fmt::Display, kept_copy: bool) -> Self {
        if kept_copy {
            Self::new(
                "voiceLoginKeptCopy",
                format!("The renewed Claude login couldn't be saved ({detail}). Pick the account again in Settings → Agents to put it back."),
            )
            .with("detail", detail)
        } else {
            Self::new(
                "voiceLoginUnsaved",
                format!("The renewed Claude login couldn't be saved ({detail}). Sign in to Claude Code again."),
            )
            .with("detail", detail)
        }
    }

    /// Switching, adding or removing one of a CLI's saved accounts failed.
    pub fn account_change_failed(name: &str, detail: impl fmt::Display) -> Self {
        Self::new(
            "accountChangeFailed",
            format!("Couldn't change the {name} account: {detail}"),
        )
        .with("name", name)
        .with("detail", detail)
    }

    pub fn cli_no_response(name: &str) -> Self {
        Self::new("cliNoResponse", format!("{name} didn't respond in time")).with("name", name)
    }

    pub fn cli_start_failed(name: &str, detail: impl fmt::Display) -> Self {
        Self::new("cliStartFailed", format!("Couldn't start {name}: {detail}"))
            .with("name", name)
            .with("detail", detail)
    }

    pub fn cli_write_failed(name: &str, detail: impl fmt::Display) -> Self {
        Self::new(
            "cliWriteFailed",
            format!("Couldn't write to {name}: {detail}"),
        )
        .with("name", name)
        .with("detail", detail)
    }

    pub fn cli_session_ended(name: &str) -> Self {
        Self::new(
            "cliSessionEnded",
            format!("The {name} session has already ended"),
        )
        .with("name", name)
    }

    pub fn cli_input_closed(name: &str) -> Self {
        Self::new("cliInputClosed", format!("{name}'s input is closed")).with("name", name)
    }

    pub fn terminal_not_found() -> Self {
        Self::new("terminalNotFound", "No terminal was found to open".into())
    }

    pub fn terminal_open_failed(detail: impl fmt::Display) -> Self {
        Self::new(
            "terminalOpenFailed",
            format!("Couldn't open the terminal: {detail}"),
        )
        .with("detail", detail)
    }

    // ── Files

    pub fn file_open_failed(path: &str, detail: impl fmt::Display) -> Self {
        Self::new("fileOpenFailed", format!("Couldn't open {path}: {detail}"))
            .with("path", path)
            .with("detail", detail)
    }

    pub fn file_read_failed(path: &str, detail: impl fmt::Display) -> Self {
        Self::new("fileReadFailed", format!("Couldn't read {path}: {detail}"))
            .with("path", path)
            .with("detail", detail)
    }

    pub fn file_is_directory(path: &str) -> Self {
        Self::new(
            "fileIsDirectory",
            format!("{path} is a folder, not a file."),
        )
        .with("path", path)
    }

    pub fn list_dir_failed(path: &str, detail: impl fmt::Display) -> Self {
        Self::new("listDirFailed", format!("Couldn't list {path}: {detail}"))
            .with("path", path)
            .with("detail", detail)
    }

    pub fn image_empty(path: &str) -> Self {
        Self::new("imageEmpty", format!("The image is empty: {path}")).with("path", path)
    }

    pub fn image_too_large(max_mb: u64) -> Self {
        Self::new(
            "imageTooLarge",
            format!("The image is larger than the {max_mb} MB limit."),
        )
        .with("max", max_mb)
    }

    pub fn invalid_glob(pattern: &str, detail: impl fmt::Display) -> Self {
        Self::new(
            "invalidGlob",
            format!("Invalid glob pattern '{pattern}': {detail}"),
        )
        .with("pattern", pattern)
        .with("detail", detail)
    }

    pub fn invalid_regex(pattern: &str, detail: impl fmt::Display) -> Self {
        Self::new(
            "invalidRegex",
            format!("Invalid regex '{pattern}': {detail}"),
        )
        .with("pattern", pattern)
        .with("detail", detail)
    }

    // ── Opening things outside Nyxs

    pub fn only_http_urls() -> Self {
        Self::new("onlyHttpUrls", "Only http(s) URLs are allowed.".into())
    }

    pub fn browser_open_failed(detail: impl fmt::Display) -> Self {
        Self::new(
            "browserOpenFailed",
            format!("Couldn't open the browser: {detail}"),
        )
        .with("detail", detail)
    }

    pub fn oauth_no_params() -> Self {
        Self::new(
            "oauthNoParams",
            "The OAuth callback came back without parameters".into(),
        )
    }

    pub fn oauth_timed_out() -> Self {
        Self::new("oauthTimedOut", "The OAuth sign-in timed out".into())
    }

    // ── Signing in to a connector (`connectors/sign_in.rs`)

    /// The service only lets registered apps in, and Nyxs has none for it.
    pub fn oauth_needs_client(service: &str) -> Self {
        Self::new(
            "oauthNeedsClient",
            format!("{service} only lets registered apps sign in, and Nyxs has no OAuth app for it yet."),
        )
        .with("service", service)
    }

    pub fn oauth_state_mismatch(service: &str) -> Self {
        Self::new(
            "oauthStateMismatch",
            format!(
                "{service}: the OAuth state didn't match the request (possible fixation attempt)."
            ),
        )
        .with("service", service)
    }

    pub fn oauth_no_code(service: &str) -> Self {
        Self::new(
            "oauthNoCode",
            format!("{service}: the OAuth callback brought no authorization code."),
        )
        .with("service", service)
    }

    pub fn oauth_no_token(service: &str) -> Self {
        Self::new(
            "oauthNoToken",
            format!("{service}: the token endpoint returned no access_token."),
        )
        .with("service", service)
    }

    /// The keychain didn't keep the token, so the connector could only fail.
    pub fn oauth_token_not_saved(service: &str) -> Self {
        Self::new(
            "oauthTokenNotSaved",
            format!("{service}'s sign-in worked, but its token couldn't be saved."),
        )
        .with("service", service)
    }

    // ── Commands and dev servers

    pub fn command_start_failed(detail: impl fmt::Display) -> Self {
        Self::new(
            "commandStartFailed",
            format!("Couldn't start the command: {detail}"),
        )
        .with("detail", detail)
    }

    pub fn invalid_url(url: &str, detail: impl fmt::Display) -> Self {
        Self::new("invalidUrl", format!("Invalid address {url}: {detail}"))
            .with("url", url)
            .with("detail", detail)
    }

    /// `status` is the exit code, or `None` when the process was killed without one. `tail` is
    /// the end of its output, already starting with a line break (or empty).
    pub fn server_exited(url: &str, status: Option<i32>, tail: &str) -> Self {
        let code = status
            .map(|c| format!(" (exit code {c})"))
            .unwrap_or_default();
        let status = status.map(|c| c.to_string()).unwrap_or_else(|| "?".into());
        Self::new(
            "serverExited",
            format!("The server exited{code} before answering at {url}.{tail}"),
        )
        .with("url", url)
        .with("status", status)
        .with("tail", tail)
    }

    pub fn server_timeout(url: &str, seconds: u64) -> Self {
        Self::new(
            "serverTimeout",
            format!("{url} didn't answer within {seconds} s."),
        )
        .with("url", url)
        .with("seconds", seconds)
    }

    // ── The voice services' keys

    pub fn voice_key_rejected(name: &str) -> Self {
        Self::new(
            "voiceKeyRejected",
            format!("{name} didn't accept this key. Check that you copied it whole."),
        )
        .with("name", name)
    }

    pub fn voice_key_permission(name: &str) -> Self {
        Self::new(
            "voiceKeyPermission",
            format!(
                "{name} knows this key, but it can't read voices. Add that permission to the key."
            ),
        )
        .with("name", name)
    }

    pub fn voice_key_network(name: &str) -> Self {
        Self::new(
            "voiceKeyNetwork",
            format!("Couldn't reach {name}. Check your internet connection."),
        )
        .with("name", name)
    }

    pub fn voice_key_failed(name: &str, detail: &str) -> Self {
        Self::new(
            "voiceKeyFailed",
            format!("{name} couldn't check the key: {detail}"),
        )
        .with("name", name)
        .with("detail", detail)
    }

    pub fn voice_key_not_saved() -> Self {
        Self::new(
            "voiceKeyNotSaved",
            "The key couldn't be saved on this device.".into(),
        )
    }

    // ── Publishing a video to YouTube

    /// The package or its file isn't what the user confirmed any more.
    pub fn publish_changed() -> Self {
        Self::new(
            "publishChanged",
            "The video or its details changed after you reviewed them. Review them again.".into(),
        )
    }

    pub fn publish_not_ready(detail: &str) -> Self {
        Self::new(
            "publishNotReady",
            format!("The video isn't ready to upload: {detail}"),
        )
        .with("detail", detail)
    }

    pub fn publish_busy() -> Self {
        Self::new(
            "publishBusy",
            "This video is already being uploaded.".into(),
        )
    }

    pub fn publish_done() -> Self {
        Self::new("publishDone", "This video is already on YouTube.".into())
    }

    pub fn publish_cancelled() -> Self {
        Self::new("publishCancelled", "The upload was cancelled.".into())
    }

    pub fn publish_sign_in() -> Self {
        Self::new(
            "publishSignIn",
            "YouTube no longer accepts the sign-in. Connect YouTube again.".into(),
        )
    }

    pub fn publish_rejected(reason: &str) -> Self {
        Self::new(
            "publishRejected",
            format!("YouTube didn't take the video: {reason}"),
        )
        .with("reason", reason)
    }

    pub fn publish_network(detail: &str) -> Self {
        Self::new(
            "publishNetwork",
            format!("The upload didn't finish: {detail}. Try again."),
        )
        .with("detail", detail)
    }

    /// It may be there: uploading it again could leave it twice.
    pub fn publish_unconfirmed() -> Self {
        Self::new(
            "publishUnconfirmed",
            "The whole video went out, but YouTube didn't confirm it. Look in YouTube Studio before trying again."
                .into(),
        )
    }
}

impl fmt::Display for CmdError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl From<String> for CmdError {
    fn from(message: String) -> Self {
        Self::new("other", message)
    }
}

impl From<&str> for CmdError {
    fn from(message: &str) -> Self {
        Self::new("other", message.to_string())
    }
}

/// Lets agent-side code that returns `Result<_, String>` call a helper that returns a `CmdError`.
impl From<CmdError> for String {
    fn from(e: CmdError) -> Self {
        e.message
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_code_message_and_params() {
        let v = serde_json::to_value(CmdError::file_read_failed("C:/a.txt", "denied")).unwrap();
        assert_eq!(v["code"], "fileReadFailed");
        assert_eq!(v["message"], "Couldn't read C:/a.txt: denied");
        assert_eq!(v["params"]["path"], "C:/a.txt");
        assert_eq!(v["params"]["detail"], "denied");
    }

    #[test]
    fn plain_strings_become_other_without_params() {
        let v = serde_json::to_value(CmdError::from("boom")).unwrap();
        assert_eq!(v, serde_json::json!({ "code": "other", "message": "boom" }));
    }

    #[test]
    fn server_exited_without_status() {
        let e = CmdError::server_exited("http://localhost:3000", None, "");
        assert_eq!(
            e.message,
            "The server exited before answering at http://localhost:3000."
        );
        assert_eq!(e.params["status"], "?");
    }
}
