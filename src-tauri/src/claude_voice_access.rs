//! Voice calls with Claude, the kind where a voice assistant talks with the user and hands work
//! to the Claude Code session, need the `user:voice` scope on the Claude Code login. Claude Code
//! adds it itself when a call starts in its terminal (`/voice call`). Nyxs runs Claude Code
//! without a terminal, so it adds the scope the same way: one renewal of the login that asks for
//! the scopes it has plus `user:voice`.
//!
//! A renewal spends the refresh token, so the new login must reach disk or the user is signed
//! out. The order is: take the lock every Nyxs takes before touching the Claude login, open the
//! login for writing (stopping here changes nothing), ask Anthropic, then save. A save that still
//! fails keeps the login as the account's saved copy, which Settings → Agents can put back.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::agent::{
    keep_claude_login_copy, live_claude_credentials, open_live_claude_login,
    with_login_refresh_held,
};
use crate::error::CmdError;

pub(crate) const VOICE_SCOPE: &str = "user:voice";
const TOKEN_URL: &str = "https://platform.claude.com/v1/oauth/token";
/// Claude Code's OAuth client: a renewal must name the client the login was made for.
const CLAUDE_CODE_CLIENT_ID: &str = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const TOKEN_TIMEOUT: Duration = Duration::from_secs(30);

/// Whether the Claude login can make voice calls.
#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceAccess {
    signed_in: bool,
    voice: bool,
}

fn oauth(creds: &Value) -> Option<&Value> {
    creds.get("claudeAiOauth").filter(|o| o.is_object())
}

fn refresh_token(creds: &Value) -> Option<&str> {
    oauth(creds)?
        .get("refreshToken")?
        .as_str()
        .filter(|t| !t.is_empty())
}

fn scopes_of(creds: &Value) -> Vec<String> {
    oauth(creds)
        .and_then(|o| o.get("scopes"))
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(String::from)
                .collect()
        })
        .unwrap_or_default()
}

fn access_of(creds: Option<&Value>) -> VoiceAccess {
    let signed_in = creds.and_then(refresh_token).is_some();
    VoiceAccess {
        signed_in,
        voice: signed_in && creds.is_some_and(|c| scopes_of(c).iter().any(|s| s == VOICE_SCOPE)),
    }
}

/// The scopes to ask for: the ones the login has, plus voice.
fn wanted_scopes(had: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for s in had.iter().map(String::as_str).chain([VOICE_SCOPE]) {
        if !out.iter().any(|o| o == s) {
            out.push(s.to_string());
        }
    }
    out
}

fn request_body(refresh: &str, scopes: &[String]) -> Value {
    json!({
        "grant_type": "refresh_token",
        "refresh_token": refresh,
        "client_id": CLAUDE_CODE_CLIENT_ID,
        "scope": scopes.join(" "),
    })
}

#[derive(Deserialize)]
struct TokenReply {
    access_token: String,
    refresh_token: String,
    expires_in: Option<i64>,
    scope: Option<String>,
}

/// The login with the renewal's tokens and scopes in place of the old ones, the rest untouched.
fn renewed(creds: &Value, reply: &TokenReply, now_ms: i64) -> Value {
    let mut next = creds.clone();
    if let Some(o) = next.get_mut("claudeAiOauth").and_then(Value::as_object_mut) {
        o.insert("accessToken".into(), json!(reply.access_token));
        o.insert("refreshToken".into(), json!(reply.refresh_token));
        let expires_in = reply.expires_in.filter(|s| *s > 0).unwrap_or(3600);
        o.insert("expiresAt".into(), json!(now_ms + expires_in * 1000));
        if let Some(scope) = reply.scope.as_deref().filter(|s| !s.trim().is_empty()) {
            o.insert(
                "scopes".into(),
                json!(scope.split_whitespace().collect::<Vec<_>>()),
            );
        }
    }
    next
}

/// Asks Anthropic for the login renewed with `scopes`. An error here left the login as it was.
fn renew(refresh: &str, scopes: &[String]) -> Result<TokenReply, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(TOKEN_TIMEOUT)
        .build()
        .map_err(|e| e.to_string())?;
    let res = client
        .post(TOKEN_URL)
        .header("Content-Type", "application/json")
        .body(request_body(refresh, scopes).to_string())
        .send()
        .map_err(|e| format!("couldn't reach Anthropic: {e}"))?;
    let status = res.status();
    let text = res.text().unwrap_or_default();
    if !status.is_success() {
        let detail: String = text.chars().take(300).collect();
        return Err(format!("HTTP {}: {}", status.as_u16(), detail.trim()));
    }
    serde_json::from_str::<TokenReply>(&text)
        .map_err(|_| format!("HTTP {}: the answer held no login", status.as_u16()))
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn enable() -> Result<VoiceAccess, CmdError> {
    with_login_refresh_held(|| {
        let login = open_live_claude_login().map_err(CmdError::voice_login_locked)?;
        let creds = login.credentials().clone();
        let refresh = refresh_token(&creds).ok_or_else(CmdError::voice_not_signed_in)?;
        let had = scopes_of(&creds);
        if had.iter().any(|s| s == VOICE_SCOPE) {
            return Ok(access_of(Some(&creds)));
        }
        let reply = renew(refresh, &wanted_scopes(&had)).map_err(CmdError::voice_scope_refused)?;
        // From here the old refresh token is spent: the new login is saved before anything else.
        let next = renewed(&creds, &reply, now_ms());
        if let Err(e) = login.save(&next) {
            let kept = keep_claude_login_copy(&next).is_ok();
            log::error!("[voice] the renewed Claude login wasn't saved (copy kept: {kept}): {e}");
            return Err(CmdError::voice_login_unsaved(e, kept));
        }
        log::info!("[voice] voice calls turned on for the Claude login");
        let access = access_of(Some(&next));
        if !access.voice {
            return Err(CmdError::voice_scope_refused(
                "the renewed login came back without voice calls",
            ));
        }
        Ok(access)
    })
}

/// Whether the Claude Code login can make voice calls.
#[tauri::command]
pub async fn claude_voice_access() -> VoiceAccess {
    tauri::async_runtime::spawn_blocking(|| access_of(live_claude_credentials().as_ref()))
        .await
        .unwrap_or(VoiceAccess {
            signed_in: false,
            voice: false,
        })
}

/// Adds voice calls to the Claude Code login (once; later renewals keep the scope).
#[tauri::command]
pub async fn claude_voice_enable() -> Result<VoiceAccess, CmdError> {
    tauri::async_runtime::spawn_blocking(enable)
        .await
        .map_err(|e| CmdError::voice_scope_refused(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn login(scopes: &[&str]) -> Value {
        json!({
            "claudeAiOauth": {
                "accessToken": "a1", "refreshToken": "r1", "expiresAt": 1000,
                "scopes": scopes, "subscriptionType": "max", "organizationUuid": "org-1"
            },
            "mcpOAuth": { "x": 1 }
        })
    }

    #[test]
    fn voice_needs_the_scope_and_a_refreshable_login() {
        assert_eq!(
            access_of(Some(&login(&["user:inference"]))),
            VoiceAccess {
                signed_in: true,
                voice: false
            }
        );
        assert_eq!(
            access_of(Some(&login(&["user:inference", "user:voice"]))),
            VoiceAccess {
                signed_in: true,
                voice: true
            }
        );
        let mut no_refresh = login(&["user:voice"]);
        no_refresh["claudeAiOauth"]["refreshToken"] = json!("");
        assert_eq!(
            access_of(Some(&no_refresh)),
            VoiceAccess {
                signed_in: false,
                voice: false
            }
        );
        assert_eq!(
            access_of(None),
            VoiceAccess {
                signed_in: false,
                voice: false
            }
        );
    }

    #[test]
    fn asks_for_the_scopes_it_had_plus_voice_once() {
        let had = vec!["user:profile".to_string(), "user:inference".to_string()];
        assert_eq!(
            wanted_scopes(&had),
            vec!["user:profile", "user:inference", "user:voice"]
        );
        let again = wanted_scopes(&wanted_scopes(&had));
        assert_eq!(again.iter().filter(|s| *s == "user:voice").count(), 1);
        let body = request_body("r1", &wanted_scopes(&had));
        assert_eq!(body["grant_type"], "refresh_token");
        assert_eq!(body["client_id"], CLAUDE_CODE_CLIENT_ID);
        assert_eq!(body["scope"], "user:profile user:inference user:voice");
    }

    #[test]
    fn the_renewal_replaces_tokens_and_scopes_and_keeps_the_rest() {
        let reply = TokenReply {
            access_token: "a2".into(),
            refresh_token: "r2".into(),
            expires_in: Some(28800),
            scope: Some("user:inference user:voice".into()),
        };
        let next = renewed(&login(&["user:inference"]), &reply, 5_000);
        let o = &next["claudeAiOauth"];
        assert_eq!(o["accessToken"], "a2");
        assert_eq!(o["refreshToken"], "r2");
        assert_eq!(o["expiresAt"], 5_000 + 28_800_000);
        assert_eq!(o["scopes"], json!(["user:inference", "user:voice"]));
        assert_eq!(o["subscriptionType"], "max");
        assert_eq!(o["organizationUuid"], "org-1");
        assert_eq!(next["mcpOAuth"], json!({ "x": 1 }));
    }

    #[test]
    fn a_renewal_without_scope_keeps_the_old_list() {
        let reply = TokenReply {
            access_token: "a2".into(),
            refresh_token: "r2".into(),
            expires_in: None,
            scope: None,
        };
        let next = renewed(&login(&["user:inference"]), &reply, 0);
        assert_eq!(next["claudeAiOauth"]["scopes"], json!(["user:inference"]));
        assert_eq!(next["claudeAiOauth"]["expiresAt"], 3_600_000);
    }
}
