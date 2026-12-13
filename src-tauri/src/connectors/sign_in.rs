//! Signing in to a connector with OAuth: discovery, registration, the browser, and trading the
//! code for tokens, which go from the server to the keychain without passing by the interface.

use std::time::Duration;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use reqwest::header::{ACCEPT, CONTENT_TYPE};
use reqwest::Url;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::{address, net, on_pool, Connectors, Tokens};
use crate::agent::CallbackPage;
use crate::error::CmdError;

const STEP_TIMEOUT: Duration = Duration::from_secs(30);

/// A sign-in to start, as the interface describes it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignIn {
    /// The interface's name for this attempt, to finish it or call it off.
    pub flow: String,
    pub url: String,
    /// The connector's name, for the client it registers and the errors.
    pub name: String,
    #[serde(default)]
    pub scopes: Option<Vec<String>>,
    /// The loopback port the service registered as the callback; any free one when not given.
    #[serde(default)]
    pub callback_port: Option<u16>,
    #[serde(default)]
    pub client_id: Option<String>,
    #[serde(default)]
    pub client_secret: Option<String>,
    /// The keychain account of the secret of a client the user registered.
    #[serde(default)]
    pub client_secret_account: Option<String>,
}

/// A sign-in between its start and its end.
#[derive(Default)]
pub struct Flow {
    pub(super) cancelled: bool,
    /// The callback's port while it's held: taken out by whoever lets it go, since a fixed one
    /// may already be the next sign-in's.
    pub(super) port: Option<u16>,
    waiting: Option<Waiting>,
}

/// What the callback's code is traded with.
struct Waiting {
    port: u16,
    name: String,
    resource: String,
    redirect_uri: String,
    state: String,
    verifier: String,
    token_endpoint: String,
    client_id: String,
    client_secret: Option<String>,
}

/// What an authorization server says about itself.
struct AuthServer {
    authorize: String,
    token: String,
    register: Option<String>,
    scopes: Option<Vec<String>>,
}

pub(super) fn random(bytes: usize) -> Result<String, String> {
    let mut buf = vec![0u8; bytes];
    getrandom::fill(&mut buf).map_err(|e| format!("No random numbers: {e}"))?;
    Ok(URL_SAFE_NO_PAD.encode(buf))
}

fn strings(value: &Value) -> Option<Vec<String>> {
    Some(
        value
            .as_array()?
            .iter()
            .filter_map(|v| v.as_str().map(str::to_string))
            .collect(),
    )
}

/// The scopes to ask for: the ones the connector chose come first. A server lists every scope it
/// accepts (Gmail's include deleting the whole mailbox), and asking for all of them asks the user
/// for far more than the connector uses, and Google for scopes the app never declared.
fn scopes_to_ask(
    chosen: Option<Vec<String>>,
    resource: Option<Vec<String>>,
    server: Option<Vec<String>>,
) -> Vec<String> {
    [chosen, resource, server]
        .into_iter()
        .flatten()
        .find(|s| !s.is_empty())
        .unwrap_or_default()
}

pub(super) fn cancelled() -> CmdError {
    "The OAuth sign-in was cancelled".into()
}

impl Connectors {
    async fn get_json(&self, url: &str) -> Result<Value, String> {
        let res = self
            .net
            .open
            .get(address::check(url)?)
            .timeout(STEP_TIMEOUT)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        net::json(url, res).await
    }

    async fn well_known(&self, base: &str, path: &str) -> Option<Value> {
        self.get_json(&format!("{}{path}", base.trim_end_matches('/')))
            .await
            .ok()
            .filter(Value::is_object)
    }

    /// The authorization server of the MCP server at `mcp`, and the scopes the MCP server asks for.
    async fn discover(&self, mcp: &Url) -> (AuthServer, Option<Vec<String>>) {
        const RESOURCE: &str = "/.well-known/oauth-protected-resource";
        let origin = mcp.origin().ascii_serialization();
        let path = mcp.path().trim_end_matches('/');
        let mut places = vec![path, "", "/mcp"];
        places.dedup();
        let mut resource = None;
        for at in places {
            resource = self.well_known(&origin, &format!("{RESOURCE}{at}")).await;
            if resource.is_some() {
                break;
            }
        }
        let base = resource
            .as_ref()
            .and_then(|r| r["authorization_servers"][0].as_str())
            .unwrap_or(&origin)
            .trim_end_matches('/')
            .to_string();
        let resource_scopes = resource
            .as_ref()
            .and_then(|r| strings(&r["scopes_supported"]));

        for path in [
            "/.well-known/oauth-authorization-server",
            "/.well-known/openid-configuration",
        ] {
            let Some(meta) = self.well_known(&base, path).await else {
                continue;
            };
            let text = |key: &str| meta[key].as_str().map(str::to_string);
            if let (Some(authorize), Some(token)) =
                (text("authorization_endpoint"), text("token_endpoint"))
            {
                let server = AuthServer {
                    authorize,
                    token,
                    register: text("registration_endpoint"),
                    scopes: strings(&meta["scopes_supported"]),
                };
                return (server, resource_scopes);
            }
        }
        let server = AuthServer {
            authorize: format!("{base}/authorize"),
            token: format!("{base}/token"),
            register: Some(format!("{base}/register")),
            scopes: None,
        };
        (server, resource_scopes)
    }

    /// Registers Nyxs with a server that takes new clients; None when it doesn't.
    async fn register_client(
        &self,
        endpoint: &str,
        redirect_uri: &str,
        name: &str,
    ) -> Option<(String, Option<String>)> {
        let body = json!({
            "client_name": format!("Nyxs — {name}"),
            "redirect_uris": [redirect_uri],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
            "application_type": "native",
        });
        let res = self
            .net
            .open
            .post(address::check(endpoint).ok()?)
            .timeout(STEP_TIMEOUT)
            .header(CONTENT_TYPE, "application/json")
            .header(ACCEPT, "application/json")
            .body(body.to_string())
            .send()
            .await
            .ok()?;
        let answer = net::json(endpoint, res).await.ok()?;
        let text = |key: &str| answer[key].as_str().map(str::to_string);
        Some((text("client_id")?, text("client_secret")))
    }

    fn is_cancelled(&self, flow: &str) -> bool {
        self.flows().get(flow).is_some_and(|f| f.cancelled)
    }

    /// Lets the callback's port go, if it's still this sign-in's.
    pub(super) fn release_port(&self, flow: &str) {
        let port = self.flows().get_mut(flow).and_then(|f| f.port.take());
        if let Some(port) = port {
            crate::agent::oauth_cancel(port);
        }
    }

    /// Opens the browser on the service's sign-in page; `sign_in_finish` waits for it to come back.
    pub async fn sign_in_start(&self, ask: SignIn) -> Result<(), CmdError> {
        let flow = ask.flow.clone();
        // Not replaced when it's there: its cancel may have arrived first.
        self.flows().entry(flow.clone()).or_default();
        let done = self.start(ask).await;
        if done.is_err() {
            self.release_port(&flow);
            self.flows().remove(&flow);
        }
        done
    }

    async fn start(&self, ask: SignIn) -> Result<(), CmdError> {
        let mcp = address::check(&ask.url)?;
        if self.is_cancelled(&ask.flow) {
            return Err(cancelled());
        }
        let fixed = ask.callback_port;
        // A fixed port is still held for a moment by a sign-in just called off (its wait looks
        // every 150 ms), so it's asked for again for up to two seconds.
        let port: u16 = on_pool(move || {
            let mut tries = 0;
            loop {
                match crate::agent::oauth_reserve(fixed) {
                    Err(_) if fixed.is_some() && tries < 10 => {
                        tries += 1;
                        std::thread::sleep(Duration::from_millis(200));
                    }
                    done => return done,
                }
            }
        })
        .await?;
        if let Some(flow) = self.flows().get_mut(&ask.flow) {
            flow.port = Some(port);
        }
        if self.is_cancelled(&ask.flow) {
            return Err(cancelled());
        }
        let redirect_uri = format!("http://127.0.0.1:{port}/callback");
        let (server, resource_scopes) = self.discover(&mcp).await;

        let given = |text: Option<String>| text.filter(|t| !t.trim().is_empty());
        let mut client_id = given(ask.client_id);
        let mut client_secret = given(ask.client_secret);
        if let Some(account) = ask.client_secret_account {
            let (store, url) = (self.store.clone(), ask.url.clone());
            client_secret = on_pool(move || store.client_secret(&account, &url)).await?;
        }
        if let (None, Some(endpoint)) = (&client_id, &server.register) {
            if let Some((id, secret)) = self
                .register_client(endpoint, &redirect_uri, &ask.name)
                .await
            {
                client_id = Some(id);
                client_secret = client_secret.or(secret);
            }
        }
        // A service that only lets registered apps in: a sign-in without a client_id only
        // reaches its "Page not found".
        let client_id = client_id.ok_or_else(|| CmdError::oauth_needs_client(&ask.name))?;

        let verifier = random(32)?;
        let state = random(16)?;
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        let scopes = scopes_to_ask(ask.scopes, resource_scopes, server.scopes);
        let mut page = address::check(&server.authorize)?;
        {
            let mut query = page.query_pairs_mut();
            query
                .append_pair("response_type", "code")
                .append_pair("redirect_uri", &redirect_uri)
                .append_pair("code_challenge", &challenge)
                .append_pair("code_challenge_method", "S256")
                .append_pair("state", &state)
                // RFC 8707: binds the token to this MCP server.
                .append_pair("resource", &ask.url)
                // Asks for a refresh token (Google).
                .append_pair("access_type", "offline")
                .append_pair("prompt", "consent")
                .append_pair("client_id", &client_id);
            if !scopes.is_empty() {
                query.append_pair("scope", &scopes.join(" "));
            }
        }
        {
            let mut flows = self.flows();
            // Called off while the server was being asked: no browser tab for a sign-in nobody
            // wants.
            let Some(flow) = flows.get_mut(&ask.flow).filter(|f| !f.cancelled) else {
                return Err(cancelled());
            };
            flow.waiting = Some(Waiting {
                port,
                name: ask.name,
                resource: ask.url,
                redirect_uri,
                state,
                verifier,
                token_endpoint: server.token,
                client_id,
                client_secret,
            });
        }
        (self.open_browser)(page.as_str())
    }

    /// Waits for the browser to come back and saves the tokens as connector `id`'s.
    pub async fn sign_in_finish(
        &self,
        flow: &str,
        id: &str,
        wait: Duration,
        page: Option<CallbackPage>,
    ) -> Result<(), CmdError> {
        let waiting = self.flows().get_mut(flow).and_then(|f| f.waiting.take());
        let Some(waiting) = waiting else {
            return Err("This sign-in isn't waiting for the browser".into());
        };
        let (port, state) = (waiting.port, waiting.state.clone());
        // Only the callback carrying this state is taken: another local connection isn't.
        let back = on_pool(move || {
            crate::agent::oauth_wait_blocking(port, wait.as_millis() as u64, Some(state), page)
        })
        .await;
        // The wait closed the port itself.
        self.flows().remove(flow);
        self.trade(id, waiting, &back?).await
    }

    /// Trades the code the browser brought back for tokens, and keeps them.
    async fn trade(&self, id: &str, w: Waiting, query: &str) -> Result<(), CmdError> {
        let back = Url::parse(&format!("http://callback/?{query}")).map_err(|e| e.to_string())?;
        let param = |key: &str| {
            back.query_pairs()
                .find(|(k, _)| k == key)
                .map(|(_, v)| v.into_owned())
                .filter(|v| !v.is_empty())
        };
        if let Some(error) = param("error") {
            return Err(param("error_description").unwrap_or(error).into());
        }
        if param("state").as_deref() != Some(w.state.as_str()) {
            return Err(CmdError::oauth_state_mismatch(&w.name));
        }
        let code = param("code").ok_or_else(|| CmdError::oauth_no_code(&w.name))?;
        let mut form = vec![
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", w.redirect_uri.as_str()),
            ("code_verifier", w.verifier.as_str()),
            ("resource", w.resource.as_str()),
            ("client_id", w.client_id.as_str()),
        ];
        if let Some(secret) = w.client_secret.as_deref() {
            form.push(("client_secret", secret));
        }
        let granted = self
            .ask_tokens(&w.token_endpoint, &form, Some(&w.name))
            .await?;
        let tokens = Tokens {
            access_token: granted.access_token,
            refresh_token: granted.refresh_token,
            expires_at: granted.expires_at,
            token_endpoint: w.token_endpoint,
            client_id: Some(w.client_id),
            client_secret: w.client_secret,
            resource: w.resource,
        };
        // A renewal under way would save the old sign-in over this one.
        let gate = self.gate(id);
        let _held = gate.lock().await;
        self.drop_sessions(id);
        let (store, key) = (self.store.clone(), id.to_string());
        on_pool(move || store.save_tokens(&key, &tokens))
            .await
            .map_err(|e| {
                log::error!("[connector:{id}] its sign-in couldn't be saved: {e}");
                CmdError::oauth_token_not_saved(&w.name)
            })
    }

    /// Calls a sign-in off: its wait ends within a moment, and one that hasn't opened the browser
    /// yet won't.
    pub fn sign_in_cancel(&self, flow: &str) {
        self.flows().entry(flow.to_string()).or_default().cancelled = true;
        self.release_port(flow);
    }
}

#[cfg(test)]
mod tests {
    use super::scopes_to_ask;

    #[test]
    fn asks_for_the_connectors_scopes_not_every_one_the_server_takes() {
        let list = |s: &[&str]| Some(s.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        let gmail = list(&["gmail.modify"]);
        let server = list(&["https://mail.google.com/", "gmail.modify"]);
        assert_eq!(scopes_to_ask(gmail, server, None), ["gmail.modify"]);
        assert_eq!(scopes_to_ask(None, list(&["a"]), list(&["b"])), ["a"]);
        assert_eq!(scopes_to_ask(list(&[]), None, list(&["b"])), ["b"]);
        assert!(scopes_to_ask(None, None, None).is_empty());
    }
}
