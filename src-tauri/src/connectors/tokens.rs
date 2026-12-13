//! A connector's access token, renewed when it's about to lapse or the server refuses it.

use std::time::{Instant, SystemTime, UNIX_EPOCH};

use reqwest::header::ACCEPT;
use serde_json::Value;

use super::{address, net, on_pool, Connectors, Tokens};
use crate::error::CmdError;

/// Renewed a bit before it expires, so a request doesn't go out with a token about to lapse.
pub const EARLY_MS: f64 = 60_000.0;
const TOKEN_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

pub fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

/// What a token endpoint gives.
pub struct Granted {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_at: Option<f64>,
}

impl Connectors {
    async fn load(&self, id: &str, url: &str) -> Result<Option<Tokens>, String> {
        let (store, id, url) = (self.store.clone(), id.to_string(), url.to_string());
        on_pool(move || store.tokens_for(&id, &url)).await
    }

    /// The token to send to `url` for `id`, renewed first when it's about to expire. None when
    /// it never signed in, or did for another address.
    pub async fn access_token(&self, id: &str, url: &str) -> Result<Option<String>, String> {
        let Some(saved) = self.load(id, url).await? else {
            return Ok(None);
        };
        let lapsing = |t: &Tokens| t.expires_at.is_some_and(|at| at - EARLY_MS <= now_ms());
        if !lapsing(&saved) || saved.refresh_token.is_none() {
            return Ok(Some(saved.access_token));
        }
        let renewed = self.renew(id, url, &saved.access_token).await?;
        Ok(Some(renewed.unwrap_or(saved.access_token)))
    }

    /// A new token in place of `used`, or None when it can't be renewed. One renewal at a time
    /// per connector: whoever waited finds the new token already saved, so a refresh token the
    /// server rotates isn't spent twice.
    pub async fn renew(&self, id: &str, url: &str, used: &str) -> Result<Option<String>, String> {
        let gate = self.gate(id);
        let _held = gate.lock().await;
        let Some(saved) = self.load(id, url).await? else {
            return Ok(None);
        };
        if saved.access_token != used {
            return Ok(Some(saved.access_token));
        }
        let Some(refresh) = saved.refresh_token.clone() else {
            return Ok(None);
        };
        let mut form = vec![
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh.as_str()),
            ("resource", saved.resource.as_str()),
        ];
        if let Some(client) = saved.client_id.as_deref() {
            form.push(("client_id", client));
        }
        if let Some(secret) = saved.client_secret.as_deref() {
            form.push(("client_secret", secret));
        }
        let granted = match self.ask_tokens(&saved.token_endpoint, &form, None).await {
            Ok(granted) => granted,
            Err(e) => {
                log::warn!("[connector:{id}] couldn't renew its sign-in: {e}");
                return Ok(None);
            }
        };
        let next = Tokens {
            access_token: granted.access_token.clone(),
            // The server may hand a new refresh token; when it doesn't, the old one stays valid.
            refresh_token: granted.refresh_token.or(saved.refresh_token.clone()),
            expires_at: granted.expires_at,
            ..saved
        };
        let (store, key) = (self.store.clone(), id.to_string());
        if let Err(e) = on_pool(move || store.save_tokens(&key, &next)).await {
            log::error!("[connector:{id}] the renewed sign-in couldn't be saved: {e}");
        }
        Ok(Some(granted.access_token))
    }

    /// Asks a token endpoint, which is always the one the connector's own server named.
    /// `service` names the connector in an error; a renewal uses the endpoint's host.
    pub async fn ask_tokens(
        &self,
        endpoint: &str,
        form: &[(&str, &str)],
        service: Option<&str>,
    ) -> Result<Granted, CmdError> {
        let url = address::check(endpoint)?;
        let host = url.host_str().unwrap_or(endpoint).to_string();
        let sent: Vec<String> = form
            .iter()
            .filter(|(k, _)| {
                ["refresh_token", "client_secret", "code", "code_verifier"].contains(k)
            })
            .map(|(_, v)| v.to_string())
            .collect();
        let res = self
            .net
            .strict
            .post(url)
            .timeout(net::left(Instant::now() + TOKEN_TIMEOUT))
            .header(ACCEPT, "application/json")
            .form(form)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let answer = net::json(endpoint, res)
            .await
            .map_err(|e| net::redact(e, &sent))?;
        let text = |key: &str| answer.get(key).and_then(Value::as_str).map(str::to_string);
        let access_token = text("access_token")
            .filter(|t| !t.is_empty())
            .ok_or_else(|| CmdError::oauth_no_token(service.unwrap_or(&host)))?;
        Ok(Granted {
            access_token,
            refresh_token: text("refresh_token"),
            expires_at: answer
                .get("expires_in")
                .and_then(Value::as_f64)
                .map(|s| now_ms() + s * 1000.0),
        })
    }
}
