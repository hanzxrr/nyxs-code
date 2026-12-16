//! Requests to model APIs through one HTTP client shared for the app's life.
//!
//! tauri-plugin-http builds a new `reqwest::Client` for every request, so each step of a turn
//! paid DNS, TCP and TLS again: no keep-alive, no pool, no HTTP/2 reuse. Model calls go through
//! `model_fetch` instead (`src/lib/modelFetch.ts`): the shared client keeps connections open, the
//! response body is pushed to the page over a channel as it arrives, and every URL (redirects
//! included) must pass the same scope as the plugin's `http:default` capability.

use std::collections::HashMap;
use std::str::FromStr;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, CONTENT_LENGTH, ORIGIN, USER_AGENT};
use reqwest::{Method, Url};
use serde::{Deserialize, Serialize};
use tauri::async_runtime::JoinHandle;
use tauri::ipc::{Channel, InvokeBody, JavaScriptChannelId, Response};
use tauri::{Runtime, Webview};
use urlpattern::{UrlPattern, UrlPatternMatchInput};

/// IPC header with the percent-encoded JSON [`FetchConfig`]; the body travels raw.
const CONFIG_HEADER: &str = "x-model-fetch";
const MAX_REDIRECTS: usize = 10;
/// The User-Agent the plugin sent, kept so providers see no change.
const DEFAULT_USER_AGENT: &str = "tauri-plugin-http/2.10.0";

// The last byte of each channel message says what it is.
const TAG_CHUNK: u8 = 0;
const TAG_END: u8 = 1;
const TAG_ERROR: u8 = 2;
const TAG_HEAD: u8 = 3;

const DEFAULT_CAPABILITY: &str = include_str!("../capabilities/default.json");

/// The URLs the page may reach over HTTP: the allow and deny lists of the `http:default`
/// permission in `capabilities/default.json`, parsed the way tauri-plugin-http parses them.
pub(crate) struct HttpScope {
    allow: Vec<UrlPattern>,
    deny: Vec<UrlPattern>,
}

fn parse_pattern(raw: &str) -> Result<UrlPattern, String> {
    let mut init = urlpattern::UrlPatternInit::parse_constructor_string::<regex::Regex>(raw, None)
        .map_err(|e| format!("{raw} is not a valid URL pattern: {e}"))?;
    if init.search.as_ref().map(|p| p.is_empty()).unwrap_or(true) {
        init.search.replace("*".to_string());
    }
    if init.hash.as_ref().map(|p| p.is_empty()).unwrap_or(true) {
        init.hash.replace("*".to_string());
    }
    if init
        .pathname
        .as_ref()
        .map(|p| p.is_empty() || p == "/")
        .unwrap_or(true)
    {
        init.pathname.replace("*".to_string());
    }
    UrlPattern::parse(init, Default::default()).map_err(|e| format!("{raw}: {e}"))
}

impl HttpScope {
    pub(crate) fn from_capability(json: &str) -> Result<Self, String> {
        let cap: serde_json::Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
        let http = cap["permissions"]
            .as_array()
            .and_then(|perms| perms.iter().find(|p| p["identifier"] == "http:default"))
            .ok_or("the capability has no http:default permission")?;
        let parse = |key: &str| -> Result<Vec<UrlPattern>, String> {
            http[key]
                .as_array()
                .map(|items| {
                    items
                        .iter()
                        .map(|e| parse_pattern(e["url"].as_str().unwrap_or_default()))
                        .collect()
                })
                .unwrap_or_else(|| Ok(Vec::new()))
        };
        Ok(HttpScope {
            allow: parse("allow")?,
            deny: parse("deny")?,
        })
    }

    pub(crate) fn allows(&self, url: &Url) -> bool {
        let hit = |p: &UrlPattern| {
            p.test(UrlPatternMatchInput::Url(url.clone()))
                .unwrap_or(false)
        };
        !self.deny.iter().any(hit) && self.allow.iter().any(hit)
    }
}

fn scope() -> &'static HttpScope {
    static SCOPE: OnceLock<HttpScope> = OnceLock::new();
    SCOPE.get_or_init(|| {
        // The capability is compiled in and checked by security_config's tests; an empty scope
        // (nothing allowed) is the safe answer if it ever failed to parse.
        HttpScope::from_capability(DEFAULT_CAPABILITY).unwrap_or(HttpScope {
            allow: Vec::new(),
            deny: Vec::new(),
        })
    })
}

fn client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        let redirects = reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() > MAX_REDIRECTS {
                attempt.error("too many redirects")
            } else if scope().allows(attempt.url()) {
                attempt.follow()
            } else {
                let msg = format!("redirect to {} is not allowed", attempt.url());
                attempt.error(msg)
            }
        });
        reqwest::Client::builder()
            .redirect(redirects)
            .connect_timeout(Duration::from_secs(30))
            // Steps of a turn come seconds apart; tool runs can take minutes.
            .pool_idle_timeout(Duration::from_secs(300))
            .tcp_keepalive(Duration::from_secs(30))
            .http2_keep_alive_interval(Duration::from_secs(30))
            .http2_keep_alive_while_idle(true)
            .cookie_store(true)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    })
}

fn requests() -> &'static Mutex<HashMap<u64, JoinHandle<()>>> {
    static REQUESTS: OnceLock<Mutex<HashMap<u64, JoinHandle<()>>>> = OnceLock::new();
    REQUESTS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FetchConfig {
    id: u64,
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    channel: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Head {
    status: u16,
    status_text: String,
    url: String,
    headers: Vec<(String, String)>,
}

fn read_config(headers: &tauri::http::HeaderMap) -> Result<FetchConfig, String> {
    let raw = headers
        .get(CONFIG_HEADER)
        .ok_or("missing request config")?
        .to_str()
        .map_err(|e| e.to_string())?;
    let json = percent_decode(raw)?;
    serde_json::from_str(&json).map_err(|e| format!("bad request config: {e}"))
}

fn percent_decode(s: &str) -> Result<String, String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = bytes.get(i + 1..i + 3).ok_or("truncated percent escape")?;
            let hex = std::str::from_utf8(hex).map_err(|e| e.to_string())?;
            out.push(u8::from_str_radix(hex, 16).map_err(|e| e.to_string())?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|e| e.to_string())
}

/// Header values from the page are byte strings (one char per byte, as `Headers` keeps them).
fn header_value(value: &str) -> Result<HeaderValue, String> {
    let bytes: Option<Vec<u8>> = value.chars().map(|c| u8::try_from(c).ok()).collect();
    match bytes {
        Some(bytes) => HeaderValue::from_bytes(&bytes),
        None => HeaderValue::from_str(value),
    }
    .map_err(|e| e.to_string())
}

/// The request's headers. An empty `Origin` means "send none", as it did with the plugin; no
/// Origin is added otherwise (Anthropic treats one as a browser call).
fn build_headers(raw: Vec<(String, String)>) -> Result<HeaderMap, String> {
    let mut headers = HeaderMap::new();
    for (name, value) in raw {
        let name = HeaderName::from_str(&name).map_err(|e| e.to_string())?;
        if name == ORIGIN && value.is_empty() {
            continue;
        }
        headers.append(name, header_value(&value)?);
    }
    if !headers.contains_key(USER_AGENT) {
        headers.insert(USER_AGENT, HeaderValue::from_static(DEFAULT_USER_AGENT));
    }
    Ok(headers)
}

/// reqwest's `Display` leaves out the cause ("error sending request for url"), which is the
/// part that says what went wrong.
fn error_text(e: &reqwest::Error) -> String {
    let mut text = e.to_string();
    let mut source = std::error::Error::source(e);
    while let Some(err) = source {
        let part = err.to_string();
        if !text.contains(&part) {
            text.push_str(": ");
            text.push_str(&part);
        }
        source = err.source();
    }
    text
}

fn tagged(mut bytes: Vec<u8>, tag: u8) -> Response {
    bytes.push(tag);
    Response::new(bytes)
}

fn head_of(res: &reqwest::Response) -> Head {
    let status = res.status();
    Head {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or_default().to_string(),
        url: res.url().to_string(),
        headers: res
            .headers()
            .iter()
            .map(|(k, v)| {
                (
                    k.as_str().to_string(),
                    v.as_bytes().iter().map(|&b| b as char).collect(),
                )
            })
            .collect(),
    }
}

async fn pump(request: reqwest::RequestBuilder, channel: Channel<Response>) {
    let mut res = match request.send().await {
        Ok(res) => res,
        Err(e) => {
            let _ = channel.send(tagged(error_text(&e).into_bytes(), TAG_ERROR));
            return;
        }
    };
    // The page's `Response` only takes statuses from 200 to 599.
    if !(200..=599).contains(&res.status().as_u16()) {
        let msg = format!("unexpected HTTP status {}", res.status().as_u16());
        let _ = channel.send(tagged(msg.into_bytes(), TAG_ERROR));
        return;
    }
    let head = serde_json::to_vec(&head_of(&res)).unwrap_or_default();
    if channel.send(tagged(head, TAG_HEAD)).is_err() {
        return;
    }
    loop {
        match res.chunk().await {
            Ok(Some(chunk)) => {
                // A page that is gone can't read the rest: stop downloading it.
                if channel.send(tagged(chunk.to_vec(), TAG_CHUNK)).is_err() {
                    return;
                }
            }
            Ok(None) => {
                let _ = channel.send(tagged(Vec::new(), TAG_END));
                return;
            }
            Err(e) => {
                let _ = channel.send(tagged(error_text(&e).into_bytes(), TAG_ERROR));
                return;
            }
        }
    }
}

/// Starts a request and returns at once; its head, body chunks and end (or error) reach the
/// page through the channel named in the config. `model_fetch_cancel` stops it.
#[tauri::command]
pub async fn model_fetch<R: Runtime>(
    webview: Webview<R>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let config = read_config(request.headers())?;
    let body = match request.body() {
        InvokeBody::Raw(data) => data.clone(),
        InvokeBody::Json(data) => {
            serde_json::from_value::<Vec<u8>>(data.clone()).map_err(|e| e.to_string())?
        }
    };
    let url = Url::parse(&config.url).map_err(|e| format!("bad URL {}: {e}", config.url))?;
    if !matches!(url.scheme(), "http" | "https") || !scope().allows(&url) {
        return Err(format!("url not allowed on the configured scope: {url}"));
    }
    let method = Method::from_bytes(config.method.as_bytes()).map_err(|e| e.to_string())?;
    let mut headers = build_headers(config.headers)?;
    // As fetch does: a POST or PUT without a body still says it has none.
    if body.is_empty() && matches!(method, Method::POST | Method::PUT) {
        headers.insert(CONTENT_LENGTH, HeaderValue::from_static("0"));
    }
    let channel: Channel<Response> = JavaScriptChannelId::from_str(&config.channel)
        .map_err(|e| e.to_string())?
        .channel_on(webview);
    let mut builder = client().request(method, url).headers(headers);
    if !body.is_empty() {
        builder = builder.body(body);
    }
    let id = config.id;
    // Held while spawning, so the task can't remove its entry before it is in the map.
    let mut map = requests().lock().unwrap_or_else(|e| e.into_inner());
    let task = tauri::async_runtime::spawn(async move {
        pump(builder, channel).await;
        requests()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&id);
    });
    map.insert(id, task);
    Ok(())
}

/// Stops a request started by `model_fetch`: dropping it closes its stream (an HTTP/2 stream
/// reset, or the connection on HTTP/1.1), so the provider stops generating.
#[tauri::command]
pub fn model_fetch_cancel(id: u64) {
    let task = requests()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&id);
    if let Some(task) = task {
        task.abort();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_decoding_reads_what_encode_uri_component_writes() {
        assert_eq!(
            percent_decode("%7B%22a%22%3A%22%C3%B1%20b%22%7D").unwrap(),
            "{\"a\":\"ñ b\"}"
        );
        assert_eq!(percent_decode("plain").unwrap(), "plain");
        assert!(percent_decode("%zz").is_err());
        assert!(percent_decode("ab%2").is_err());
    }

    #[test]
    fn an_empty_origin_is_dropped_and_a_user_agent_added() {
        let headers = build_headers(vec![
            ("Origin".into(), String::new()),
            ("content-type".into(), "application/json".into()),
        ])
        .unwrap();
        assert!(!headers.contains_key(ORIGIN));
        assert_eq!(headers[USER_AGENT], DEFAULT_USER_AGENT);
        let own = build_headers(vec![("user-agent".into(), "x/1".into())]).unwrap();
        assert_eq!(own[USER_AGENT], "x/1");
    }

    #[test]
    fn byte_string_header_values_keep_their_bytes() {
        let v = header_value("caf\u{e9}").unwrap();
        assert_eq!(v.as_bytes(), b"caf\xe9");
    }

    #[test]
    fn the_scope_is_the_capability_s() {
        let s = scope();
        assert!(s.allows(&Url::parse("https://api.anthropic.com/v1/messages").unwrap()));
        assert!(s.allows(&Url::parse("http://localhost:11434/v1").unwrap()));
        assert!(!s.allows(&Url::parse("http://api.openai.com/v1").unwrap()));
        assert!(!s.allows(&Url::parse("http://169.254.169.254/").unwrap()));
    }
}
