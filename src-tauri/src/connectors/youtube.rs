//! The user's YouTube channel, for Nyxs Video's publishing and results: signed in with the user's
//! own Google project ("Personal" user type) through their browser. Nyxs ships no Google
//! credentials for it: YouTube's terms forbid embedding them in open source, and each user's
//! project only reaches that user's channel.
//!
//! The sign-in can upload. Whatever reads the channel uses another token, that can only look and
//! stays in memory (`read_token`). Neither is ever given to the interface.

use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::Duration;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use reqwest::header::{HeaderMap, ACCEPT};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

use super::sign_in::{cancelled, random};
use super::tokens::{now_ms, EARLY_MS};
use super::{lock, net, on_pool, Connectors};
use crate::agent::CallbackPage;
use crate::error::CmdError;

const SCOPE_UPLOAD: &str = "https://www.googleapis.com/auth/youtube.upload";
/// To show which channel a video goes to, as YouTube's policies require.
const SCOPE_CHANNEL: &str = "https://www.googleapis.com/auth/youtube.readonly";
/// Reports ask for this one and the channel's. The user may leave it unticked.
const SCOPE_RESULTS: &str = "https://www.googleapis.com/auth/yt-analytics.readonly";
/// Asked all at once, with the dialog's line for each (`YOUTUBE_PERMISSIONS` in youtubeAuth.ts).
const ALL_SCOPES: [&str; 3] = [SCOPE_UPLOAD, SCOPE_CHANNEL, SCOPE_RESULTS];
const REQUIRED_SCOPES: [&str; 2] = [SCOPE_UPLOAD, SCOPE_CHANNEL];
/// The ones that only look: they can't upload or change anything.
const READ_SCOPES: [&str; 2] = [SCOPE_CHANNEL, SCOPE_RESULTS];

const WAIT: Duration = Duration::from_secs(5 * 60);
const TIMEOUT: Duration = Duration::from_secs(60);

/// Google's addresses, which tests put on this computer.
pub struct Google {
    pub authorize: String,
    pub token: String,
    pub revoke: String,
    pub data: String,
    pub analytics: String,
}

impl Default for Google {
    fn default() -> Self {
        Google {
            authorize: "https://accounts.google.com/o/oauth2/v2/auth".into(),
            token: "https://oauth2.googleapis.com/token".into(),
            revoke: "https://oauth2.googleapis.com/revoke".into(),
            data: "https://www.googleapis.com/youtube/v3".into(),
            analytics: "https://youtubeanalytics.googleapis.com/v2".into(),
        }
    }
}

#[derive(Default)]
pub struct YouTube {
    pub google: Google,
    /// The token that only looks, with the sign-in it came from.
    read: Mutex<Option<ReadToken>>,
    /// Held while the sign-in is saved or deleted, so a renewal that ends after disconnecting
    /// doesn't bring it back.
    saving: Mutex<()>,
}

struct ReadToken {
    token: String,
    expires_at: f64,
    from: String,
}

/// The sign-in as the keychain has it: the same JSON the interface wrote before this module.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignedIn {
    pub client_id: String,
    pub client_secret: String,
    pub access_token: String,
    pub refresh_token: String,
    #[serde(default)]
    pub expires_at: f64,
    /// What the user granted.
    #[serde(default)]
    pub scopes: Vec<String>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Channel {
    pub id: String,
    pub title: String,
    pub thumbnail: Option<String>,
}

/// What the interface may ask YouTube for, always with the token that only looks.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Report {
    Videos,
    Analytics,
}

/// YouTube's answer as it came: the interface explains its refusals (`channelYouTube.ts`).
#[derive(Serialize)]
pub struct Answer {
    pub status: u16,
    pub body: Value,
}

/// A problem with the sign-in. Its codes are `YouTubeAuthCode` in youtubeAuth.ts, whose texts are
/// in `videoPublish.auth` of the locales rather than in `errors`.
fn problem(code: &'static str, message: impl Into<String>) -> CmdError {
    CmdError {
        code,
        message: message.into(),
        params: Map::new(),
    }
}

fn not_connected() -> CmdError {
    problem("notConnected", "YouTube isn't connected.")
}

fn expired() -> CmdError {
    problem(
        "signInExpired",
        "Google no longer accepts this sign-in. Connect YouTube again.",
    )
}

fn scopes_of(answer: &Value) -> Vec<String> {
    answer["scope"]
        .as_str()
        .unwrap_or_default()
        .split_whitespace()
        .map(str::to_string)
        .collect()
}

fn expires_at(answer: &Value) -> f64 {
    now_ms() + answer["expires_in"].as_f64().unwrap_or(0.0) * 1000.0
}

impl Connectors {
    async fn youtube_saved(&self) -> Result<Option<SignedIn>, CmdError> {
        let store = self.store.clone();
        Ok(on_pool(move || store.youtube()).await?)
    }

    pub async fn youtube_connected(&self) -> Result<bool, CmdError> {
        Ok(self.youtube_saved().await?.is_some())
    }

    /// Whether the user let Nyxs read the channel's results.
    pub async fn youtube_can_read(&self) -> Result<bool, CmdError> {
        let granted = self.youtube_saved().await?.map(|s| s.scopes);
        Ok(READ_SCOPES
            .iter()
            .all(|s| granted.iter().flatten().any(|g| g == s)))
    }

    async fn ask_google_token(&self, form: &[(&str, &str)]) -> Result<Value, CmdError> {
        let res = self
            .net
            .strict
            .post(&self.youtube.google.token)
            .timeout(TIMEOUT)
            .header(ACCEPT, "application/json")
            .form(form)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let status = res.status();
        let answer: Value = serde_json::from_str(&net::text(res).await).unwrap_or_default();
        if status.is_success() {
            return Ok(answer);
        }
        if answer["error"] == "invalid_grant" {
            return Err(expired());
        }
        let said = answer["error_description"]
            .as_str()
            .or(answer["error"].as_str())
            .map(|s| format!(": {s}"))
            .unwrap_or_default();
        Err(problem(
            "google",
            format!("Google answered {}{said}", status.as_u16()),
        ))
    }

    /// Signs in through the user's own browser (Google refuses sign-ins inside an app's window)
    /// and returns the channel. `sign_in_cancel` calls it off by its `flow`.
    pub async fn youtube_connect(
        &self,
        flow: &str,
        client_id: String,
        client_secret: String,
        page: Option<CallbackPage>,
    ) -> Result<Channel, CmdError> {
        self.flows().entry(flow.to_string()).or_default();
        let done = self
            .youtube_sign_in(flow, client_id, client_secret, page)
            .await;
        self.release_port(flow);
        let called_off = self.flows().remove(flow).is_some_and(|f| f.cancelled);
        done.map_err(|e| {
            if called_off {
                problem("cancelled", "The sign-in was cancelled.")
            } else {
                e
            }
        })
    }

    async fn youtube_sign_in(
        &self,
        flow: &str,
        client_id: String,
        client_secret: String,
        page: Option<CallbackPage>,
    ) -> Result<Channel, CmdError> {
        let port = crate::agent::oauth_reserve(None)?;
        let redirect = format!("http://127.0.0.1:{port}/callback");
        let verifier = random(32)?;
        let state = random(16)?;
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        let mut url = Url::parse(&self.youtube.google.authorize).map_err(|e| e.to_string())?;
        url.query_pairs_mut()
            .append_pair("client_id", &client_id)
            .append_pair("redirect_uri", &redirect)
            .append_pair("response_type", "code")
            .append_pair("scope", &ALL_SCOPES.join(" "))
            .append_pair("code_challenge", &challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("state", &state)
            .append_pair("access_type", "offline")
            .append_pair("prompt", "consent");
        {
            let mut flows = self.flows();
            match flows.get_mut(flow) {
                Some(f) if !f.cancelled => f.port = Some(port),
                _ => {
                    drop(flows);
                    crate::agent::oauth_cancel(port);
                    return Err(cancelled());
                }
            }
        }
        (self.open_browser)(url.as_str())?;
        let sent = state.clone();
        let back = on_pool(move || {
            crate::agent::oauth_wait_blocking(port, WAIT.as_millis() as u64, Some(sent), page)
        })
        .await;
        // The wait closed the port itself.
        if let Some(f) = self.flows().get_mut(flow) {
            f.port = None;
        }
        let back = Url::parse(&format!("http://callback/?{}", back?)).map_err(|e| e.to_string())?;
        let param = |key: &str| {
            back.query_pairs()
                .find(|(k, _)| k == key)
                .map(|(_, v)| v.into_owned())
                .filter(|v| !v.is_empty())
        };
        let code = param("code").filter(|_| param("state").as_deref() == Some(state.as_str()));
        let Some(code) = code else {
            let said = param("error_description").or_else(|| param("error"));
            return Err(problem(
                "google",
                said.unwrap_or_else(|| "Google didn't confirm the sign-in.".into()),
            ));
        };
        let answer = self
            .ask_google_token(&[
                ("grant_type", "authorization_code"),
                ("code", &code),
                ("redirect_uri", &redirect),
                ("code_verifier", &verifier),
                ("client_id", &client_id),
                ("client_secret", &client_secret),
            ])
            .await?;
        // Google lets the user untick a permission.
        let scopes = scopes_of(&answer);
        if !REQUIRED_SCOPES
            .iter()
            .all(|s| scopes.iter().any(|g| g == s))
        {
            return Err(problem(
                "missingScope",
                "Uploading and seeing the channel are needed: connect again and leave both ticked.",
            ));
        }
        let (Some(access), Some(refresh)) = (
            answer["access_token"].as_str(),
            answer["refresh_token"].as_str(),
        ) else {
            return Err(problem(
                "noRefreshToken",
                "Google gave no lasting permission. Connect again.",
            ));
        };
        let channel = self.channel_of(access).await?;
        let signed = SignedIn {
            client_id,
            client_secret,
            access_token: access.into(),
            refresh_token: refresh.into(),
            expires_at: expires_at(&answer),
            scopes,
        };
        self.save_youtube(&signed, None)?;
        *lock(&self.youtube.read) = None;
        Ok(channel)
    }

    /// Saves the sign-in; with `over`, only if that refresh token is still the saved one.
    fn save_youtube(&self, signed: &SignedIn, over: Option<&str>) -> Result<(), CmdError> {
        let _held = lock(&self.youtube.saving);
        if let Some(over) = over {
            let now = self.store.youtube()?;
            if now.is_none_or(|s| s.refresh_token != over) {
                return Err(problem("notConnected", "YouTube was disconnected."));
            }
        }
        self.store.save_youtube(signed).map_err(|e| {
            log::error!("[youtube] its sign-in couldn't be saved: {e}");
            problem("notSaved", "The sign-in couldn't be saved in the keychain.")
        })
    }

    /// The token that can upload, with a while left. For `video_publish_upload` and the channel
    /// the publish dialog shows; whatever reads the channel uses `youtube_read_token`.
    pub async fn youtube_full_token(&self) -> Result<String, CmdError> {
        let fresh = |s: &SignedIn| s.expires_at - EARLY_MS > now_ms();
        let saved = self.youtube_saved().await?.ok_or_else(not_connected)?;
        if fresh(&saved) {
            return Ok(saved.access_token);
        }
        // One renewal at a time: whoever waited finds it done.
        let gate = self.gate("youtube");
        let _held = gate.lock().await;
        let saved = self.youtube_saved().await?.ok_or_else(not_connected)?;
        if fresh(&saved) {
            return Ok(saved.access_token);
        }
        let answer = self
            .ask_google_token(&[
                ("grant_type", "refresh_token"),
                ("refresh_token", &saved.refresh_token),
                ("client_id", &saved.client_id),
                ("client_secret", &saved.client_secret),
            ])
            .await?;
        let access = answer["access_token"]
            .as_str()
            .ok_or_else(|| problem("google", "Google gave no access token."))?
            .to_string();
        let renewed = SignedIn {
            access_token: access.clone(),
            expires_at: expires_at(&answer),
            ..saved
        };
        // Disconnected or connected again meanwhile: what is there now stays.
        self.save_youtube(&renewed, Some(&renewed.refresh_token))?;
        Ok(access)
    }

    /// A token that can only look: Google is asked for the read-only permissions alone, and one
    /// that could do anything else is refused.
    pub async fn youtube_read_token(&self) -> Result<String, CmdError> {
        let gate = self.gate("youtube-read");
        let _held = gate.lock().await;
        let saved = self.youtube_saved().await?.ok_or_else(not_connected)?;
        let known = lock(&self.youtube.read)
            .as_ref()
            .filter(|r| r.from == saved.refresh_token && r.expires_at - EARLY_MS > now_ms())
            .map(|r| r.token.clone());
        if let Some(token) = known {
            return Ok(token);
        }
        let wanted: Vec<&str> = READ_SCOPES
            .into_iter()
            .filter(|s| saved.scopes.iter().any(|g| g == s))
            .collect();
        if wanted.is_empty() {
            return Err(problem(
                "missingScope",
                "The user didn't let Nyxs read the channel. Connect YouTube again.",
            ));
        }
        let answer = self
            .ask_google_token(&[
                ("grant_type", "refresh_token"),
                ("refresh_token", &saved.refresh_token),
                ("client_id", &saved.client_id),
                ("client_secret", &saved.client_secret),
                ("scope", &wanted.join(" ")),
            ])
            .await?;
        let got = scopes_of(&answer);
        let only_looks = !got.is_empty() && got.iter().all(|s| READ_SCOPES.contains(&s.as_str()));
        let token = answer["access_token"]
            .as_str()
            .filter(|_| only_looks)
            .ok_or_else(|| problem("google", "Google gave no read-only access."))?
            .to_string();
        *lock(&self.youtube.read) = Some(ReadToken {
            token: token.clone(),
            expires_at: expires_at(&answer),
            from: saved.refresh_token,
        });
        Ok(token)
    }

    async fn google_get(
        &self,
        url: &str,
        params: &BTreeMap<String, String>,
        token: &str,
    ) -> Result<Answer, CmdError> {
        let mut headers = HeaderMap::new();
        net::bearer(&mut headers, token)?;
        let res = self
            .net
            .strict
            .get(url)
            .query(params)
            .timeout(TIMEOUT)
            .headers(headers)
            .send()
            .await
            .map_err(|e| e.without_url().to_string())?;
        let status = res.status().as_u16();
        let body = serde_json::from_str(&net::text(res).await)
            .ok()
            .filter(Value::is_object)
            .unwrap_or_else(|| Value::Object(Map::new()));
        Ok(Answer { status, body })
    }

    async fn channel_of(&self, token: &str) -> Result<Channel, CmdError> {
        let params = [("part", "snippet"), ("mine", "true")]
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .into();
        let url = format!("{}/channels", self.youtube.google.data);
        let Answer { status, body } = self.google_get(&url, &params, token).await?;
        match status {
            200..=299 => {}
            401 => return Err(expired()),
            _ => {
                let said = body["error"]["message"].as_str().map(str::to_string);
                return Err(problem(
                    "google",
                    said.unwrap_or_else(|| format!("YouTube answered {status}")),
                ));
            }
        }
        let first = &body["items"][0];
        let id = first["id"]
            .as_str()
            .ok_or_else(|| problem("noChannel", "This Google account has no YouTube channel."))?;
        let snippet = &first["snippet"];
        Ok(Channel {
            id: id.into(),
            title: snippet["title"].as_str().unwrap_or(id).into(),
            thumbnail: snippet["thumbnails"]["default"]["url"]
                .as_str()
                .map(str::to_string),
        })
    }

    /// The channel videos would go to. Asked each time, so it isn't kept. With `reading`, with
    /// the token that only looks.
    pub async fn youtube_channel(&self, reading: bool) -> Result<Channel, CmdError> {
        let token = if reading {
            self.youtube_read_token().await?
        } else {
            self.youtube_full_token().await?
        };
        self.channel_of(&token).await
    }

    /// Reads YouTube's numbers with the token that only looks.
    pub async fn youtube_read(
        &self,
        report: Report,
        params: &BTreeMap<String, String>,
    ) -> Result<Answer, CmdError> {
        let google = &self.youtube.google;
        let url = match report {
            Report::Videos => format!("{}/videos", google.data),
            Report::Analytics => format!("{}/reports", google.analytics),
        };
        let token = self.youtube_read_token().await?;
        self.google_get(&url, params, &token).await
    }

    /// Forgets the sign-in here, and returns the token to take back at Google (`youtube_revoke`).
    pub async fn youtube_forget(&self) -> Result<Option<String>, CmdError> {
        let saved = self.youtube_saved().await.unwrap_or(None);
        let _held = lock(&self.youtube.saving);
        *lock(&self.youtube.read) = None;
        self.store.forget_youtube()?;
        Ok(saved.map(|s| s.refresh_token))
    }

    /// Takes the access back at Google. False when it couldn't be told.
    pub async fn youtube_revoke(&self, token: &str) -> bool {
        self.net
            .strict
            .post(&self.youtube.google.revoke)
            .timeout(TIMEOUT)
            .form(&[("token", token)])
            .send()
            .await
            .is_ok_and(|r| r.status().is_success())
    }
}

#[cfg(test)]
#[path = "youtube_tests.rs"]
mod youtube_tests;
