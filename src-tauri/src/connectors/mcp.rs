//! The client of remote MCP servers (streamable HTTP). The interface names a connector and what
//! to ask it; the address is checked, its token or keys are added and the answer read here.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use reqwest::header::{HeaderMap, ACCEPT, CONTENT_TYPE};
use serde::Deserialize;
use serde_json::{json, Value};

use super::{address, net, on_pool, Connectors};

const PROTOCOL_VERSION: &str = "2025-06-18";
const CLIENT_VERSION: &str = "0.1.0";
/// The protocol Google's Workspace servers speak; sent only to them.
const GOOGLE_PROTOCOL: &str = "2026-07-28";
/// How long opening a new session may take in the middle of a request.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(60);
const SESSION: &str = "mcp-session-id";

/// A remote server as the interface names it.
#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    pub id: String,
    pub url: String,
    /// Headers that aren't in the keychain: those of a settings file or a plugin.
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    /// It signs in with OAuth: its token is added here.
    #[serde(default)]
    pub oauth: bool,
    /// Its headers are in the keychain.
    #[serde(default)]
    pub private_headers: bool,
}

impl Server {
    /// What a session belongs to: the same id with another address or keys is another server.
    fn session_key(&self) -> String {
        json!([self.id, self.url, self.headers]).to_string()
    }
}

/// Whether `key` (a `session_key`) is of the server `id`.
pub fn session_of(key: &str, id: &str) -> bool {
    serde_json::from_str::<Value>(key).is_ok_and(|k| k[0] == id)
}

/// One message to a server.
struct Message<'a> {
    method: &'a str,
    params: Option<Value>,
    notification: bool,
    /// The app's language, for a server that writes to the user.
    language: Option<&'a str>,
    timeout: Duration,
}

enum Answer {
    Result(Value),
    /// The server no longer knows this session.
    SessionExpired(String),
}

/// What a Google Workspace server needs in a `tools/*` request: `params` with its `_meta`, and the
/// headers it checks against the body. Without them it answers "Header missing", and with a
/// method or tool that doesn't match, "Header mismatch". The `_meta` says that Nyxs can show the
/// confirmations it asks for (it refuses the calls that need one otherwise), and with the
/// language it writes them in it.
pub fn workspace(
    headers: &mut HeaderMap,
    method: &str,
    params: Option<Value>,
    language: Option<&str>,
) -> Result<Value, String> {
    let mut params = params.unwrap_or_else(|| json!({}));
    net::put(headers, "MCP-Protocol-Version", GOOGLE_PROTOCOL)?;
    net::put(headers, "Mcp-Method", method)?;
    if let (true, Some(name)) = (method == "tools/call", params["name"].as_str()) {
        net::put(headers, "Mcp-Name", name)?;
    }
    if let Some(language) = language {
        net::put(headers, "Accept-Language", language)?;
    }
    params["_meta"] = json!({
        "io.modelcontextprotocol/protocolVersion": GOOGLE_PROTOCOL,
        "io.modelcontextprotocol/clientInfo": { "name": "Nyxs", "version": CLIENT_VERSION },
        "io.modelcontextprotocol/clientCapabilities": { "elicitation": { "form": {} } },
    });
    Ok(params)
}

fn is_answer_to(message: &Value, id: i64) -> bool {
    let got = &message["id"];
    got.as_i64() == Some(id) || got.as_str().is_some_and(|s| s == id.to_string())
}

fn is_answer(message: &Value) -> bool {
    message.get("result").is_some() || message.get("error").is_some()
}

/// The answer among `messages`: the one with our id, else any that is an answer.
fn pick(messages: Vec<Value>, id: i64) -> Option<Value> {
    let at = messages
        .iter()
        .position(|m| is_answer_to(m, id))
        .or_else(|| messages.iter().position(is_answer))?;
    messages.into_iter().nth(at)
}

impl Connectors {
    /// Opens a session and returns the server's `initialize` result.
    pub async fn mcp_connect(
        &self,
        server: &Server,
        language: Option<&str>,
        timeout: Duration,
    ) -> Result<Value, String> {
        let hello = Message {
            method: "initialize",
            params: Some(json!({
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": { "name": "Nyxs", "version": CLIENT_VERSION },
            })),
            notification: false,
            language,
            timeout,
        };
        let Answer::Result(started) = self.exchange(server, &hello).await? else {
            return Err("the MCP server refused a new session".into());
        };
        let ready = Message {
            method: "notifications/initialized",
            params: None,
            notification: true,
            language,
            timeout,
        };
        self.exchange(server, &ready).await?;
        Ok(started)
    }

    /// Sends a request; one whose session the server forgot gets a new session and goes again.
    pub async fn mcp_request(
        &self,
        server: &Server,
        method: &str,
        params: Option<Value>,
        language: Option<&str>,
        timeout: Duration,
    ) -> Result<Value, String> {
        let message = Message {
            method,
            params,
            notification: false,
            language,
            timeout,
        };
        let expired = match self.exchange(server, &message).await? {
            Answer::Result(value) => return Ok(value),
            Answer::SessionExpired(session) => session,
        };
        {
            // Several calls may find it expired at once: one opens the new session, the rest
            // use it.
            let gate = self.gate(&format!("session:{}", server.id));
            let _held = gate.lock().await;
            if self.session(server).as_deref() == Some(expired.as_str()) {
                self.mcp_connect(server, language, CONNECT_TIMEOUT).await?;
            }
        }
        match self.exchange(server, &message).await? {
            Answer::Result(value) => Ok(value),
            Answer::SessionExpired(_) => {
                Err("the MCP session expired and could not be renewed".into())
            }
        }
    }

    fn session(&self, server: &Server) -> Option<String> {
        self.sessions().get(&server.session_key()).cloned()
    }

    async fn exchange(&self, server: &Server, message: &Message<'_>) -> Result<Answer, String> {
        let deadline = Instant::now() + message.timeout;
        let url = address::check(&server.url)?;
        let mut headers = self.own_headers(server).await?;
        let token = if server.oauth {
            self.access_token(&server.id, &server.url).await?
        } else {
            None
        };
        if let Some(token) = &token {
            net::bearer(&mut headers, token)?;
        }
        let session = if message.method == "initialize" {
            None
        } else {
            self.session(server)
        };
        let (mut id, mut res) = self
            .post(&url, message, &headers, session.as_deref(), deadline)
            .await?;
        // The access token expired or was revoked: renewed once, and the request goes again.
        if let (401, Some(used)) = (res.status().as_u16(), &token) {
            if let Some(renewed) = self.renew(&server.id, &server.url, used).await? {
                net::bearer(&mut headers, &renewed)?;
                (id, res) = self
                    .post(&url, message, &headers, session.as_deref(), deadline)
                    .await?;
            }
        }
        let given = res
            .headers()
            .get(SESSION)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string);
        if let Some(given) = given {
            self.sessions().insert(server.session_key(), given);
        } else if message.method == "initialize" {
            self.sessions().remove(&server.session_key());
        }
        if message.notification {
            return Ok(Answer::Result(Value::Null));
        }
        // A server may repeat in an error what it was sent.
        let hide = |text: String| {
            let sent: Vec<String> = headers
                .values()
                .filter_map(|v| v.to_str().ok())
                .map(|v| v.trim_start_matches("Bearer ").to_string())
                .collect();
            net::redact(text, &sent)
        };
        if !res.status().is_success() {
            let status = res.status();
            let detail = net::text(res).await;
            let forgotten = status.as_u16() == 404
                || (status.as_u16() == 400 && detail.to_lowercase().contains("session"));
            if let (true, Some(session)) = (forgotten, session) {
                return Ok(Answer::SessionExpired(session));
            }
            let detail = net::clip(&hide(detail), 300);
            let head = format!(
                "HTTP {} {}",
                status.as_u16(),
                status.canonical_reason().unwrap_or_default()
            );
            return Err(if detail.is_empty() {
                head
            } else {
                format!("{head} — {detail}")
            });
        }
        let mut answer = self.read(server, message, id, res).await?;
        if let Some(error) = answer.get("error").filter(|e| !e.is_null()) {
            let said = error["message"].as_str().unwrap_or("unknown error");
            return Err(hide(format!("{said} (code {})", error["code"])));
        }
        Ok(Answer::Result(answer["result"].take()))
    }

    /// The headers the server is set up with, the keychain's included when they are for its
    /// address.
    async fn own_headers(&self, server: &Server) -> Result<HeaderMap, String> {
        let mut headers = HeaderMap::new();
        for (name, value) in &server.headers {
            net::put(&mut headers, name, value)?;
        }
        if server.private_headers {
            let (store, id, url) = (self.store.clone(), server.id.clone(), server.url.clone());
            let private = on_pool(move || store.private_for(&id, &url)).await?;
            for (name, value) in private.iter().flat_map(|p| &p.headers) {
                net::put(&mut headers, name, value)?;
            }
        }
        Ok(headers)
    }

    /// Posts `message`; returns its JSON-RPC id with the response, its body still unread.
    async fn post(
        &self,
        url: &reqwest::Url,
        message: &Message<'_>,
        own: &HeaderMap,
        session: Option<&str>,
        deadline: Instant,
    ) -> Result<(i64, reqwest::Response), String> {
        let id = self.next_id();
        let mut headers = HeaderMap::new();
        net::put(&mut headers, CONTENT_TYPE.as_str(), "application/json")?;
        net::put(
            &mut headers,
            ACCEPT.as_str(),
            "application/json, text/event-stream",
        )?;
        if let Some(session) = session {
            net::put(&mut headers, SESSION, session)?;
        }
        let mut params = message.params.clone();
        if address::is_google_workspace(url) && message.method.starts_with("tools/") {
            params = Some(workspace(
                &mut headers,
                message.method,
                params,
                message.language,
            )?);
        }
        // The server's own headers win over the ones every request has.
        for (name, value) in own {
            headers.insert(name.clone(), value.clone());
        }
        let mut body = json!({ "jsonrpc": "2.0", "method": message.method });
        if !message.notification {
            body["id"] = id.into();
        }
        if let Some(params) = params {
            body["params"] = params;
        }
        let client = if own.is_empty() {
            &self.net.open
        } else {
            &self.net.strict
        };
        let res = client
            .post(url.clone())
            .timeout(net::left(deadline))
            .headers(headers)
            .body(body.to_string())
            .send()
            .await
            .map_err(|e| failure(e, message))?;
        Ok((id, res))
    }

    /// The JSON-RPC answer to `id`, from a JSON body or as soon as it arrives in a stream.
    async fn read(
        &self,
        server: &Server,
        message: &Message<'_>,
        id: i64,
        mut res: reqwest::Response,
    ) -> Result<Value, String> {
        let streams = res
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|t| t.contains("text/event-stream"));
        let mut messages = Vec::new();
        if streams {
            let mut events = net::Events::default();
            while let Some(chunk) = res.chunk().await.map_err(|e| failure(e, message))? {
                for event in events.feed(&chunk)? {
                    // The server may send notifications in the same stream as the answer.
                    if event["method"] == "notifications/tools/list_changed" {
                        (self.on_tools_changed)(&server.id);
                    } else if is_answer_to(&event, id) && is_answer(&event) {
                        return Ok(event);
                    } else {
                        messages.push(event);
                    }
                }
            }
            messages.extend(events.end());
        } else {
            let body = net::body(res).await.map_err(|e| failure(e, message))?;
            match serde_json::from_slice(&body) {
                Ok(Value::Array(batch)) => messages = batch,
                Ok(one) => messages.push(one),
                Err(e) => return Err(format!("the server's answer isn't JSON: {e}")),
            }
        }
        pick(messages, id).ok_or_else(|| "no JSON-RPC response from server".into())
    }
}

/// What a request that got no answer says. A network error keeps reqwest's wording: the interface
/// tells a server that can't be reached by it (`connectorFailure.ts`).
fn failure(e: reqwest::Error, message: &Message<'_>) -> String {
    if e.is_timeout() {
        return format!(
            "MCP request \"{}\" timed out after {} ms",
            message.method,
            message.timeout.as_millis()
        );
    }
    e.to_string()
}
