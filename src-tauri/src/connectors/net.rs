//! The HTTP side shared by a connector's requests, its sign-in and its renewals.

use std::sync::Arc;
use std::time::{Duration, Instant};

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, AUTHORIZATION};
use reqwest::redirect::Policy;
use reqwest::{Client, Response};
use serde_json::Value;

use super::address;

const MAX_REDIRECTS: usize = 10;
/// An answer longer than this is refused rather than kept growing in memory.
const MAX_BODY: usize = 64 * 1024 * 1024;

pub struct Net {
    /// For requests that carry nothing of the user's: follows redirects anywhere allowed.
    pub open: Client,
    /// For requests with a token or a key: a redirect to another server isn't followed, since
    /// headers like `X-Api-Key` would go with it.
    pub strict: Client,
}

impl Net {
    pub fn new() -> Result<Self, String> {
        let cookies = Arc::new(reqwest::cookie::Jar::default());
        let build = |policy: Policy| {
            Client::builder()
                .user_agent(concat!("Nyxs/", env!("CARGO_PKG_VERSION")))
                .cookie_provider(cookies.clone())
                .redirect(policy)
                .build()
                .map_err(|e| format!("Couldn't start the HTTP client: {e}"))
        };
        Ok(Net {
            open: build(Policy::custom(|attempt| {
                if attempt.previous().len() > MAX_REDIRECTS {
                    attempt.error("too many redirects")
                } else if address::allowed(attempt.url()) {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))?,
            strict: build(Policy::custom(|attempt| {
                let same_origin = attempt
                    .previous()
                    .first()
                    .is_some_and(|first| first.origin() == attempt.url().origin());
                if attempt.previous().len() > MAX_REDIRECTS {
                    attempt.error("too many redirects")
                } else if same_origin {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))?,
        })
    }
}

/// Puts `name: value` in `headers`, over any earlier one, kept out of every log.
pub fn put(headers: &mut HeaderMap, name: &str, value: &str) -> Result<(), String> {
    let key = HeaderName::from_bytes(name.trim().as_bytes())
        .map_err(|_| format!("\"{name}\" isn't a valid header name"))?;
    let mut value = HeaderValue::from_bytes(value.trim().as_bytes())
        .map_err(|_| format!("The value of the header \"{name}\" isn't valid"))?;
    value.set_sensitive(true);
    headers.insert(key, value);
    Ok(())
}

pub fn bearer(headers: &mut HeaderMap, token: &str) -> Result<(), String> {
    put(headers, AUTHORIZATION.as_str(), &format!("Bearer {token}"))
}

/// What is left until `deadline`, as a request's own timeout (which covers its whole answer).
pub fn left(deadline: Instant) -> Duration {
    deadline.saturating_duration_since(Instant::now())
}

pub async fn body(mut res: Response) -> Result<Vec<u8>, reqwest::Error> {
    let mut out = Vec::new();
    while let Some(chunk) = res.chunk().await? {
        out.extend_from_slice(&chunk);
        if out.len() > MAX_BODY {
            out.truncate(MAX_BODY);
            break;
        }
    }
    Ok(out)
}

pub async fn text(res: Response) -> String {
    body(res)
        .await
        .map(|b| String::from_utf8_lossy(&b).into_owned())
        .unwrap_or_default()
}

/// `res` as JSON, or the status and the start of what the server said.
pub async fn json(url: &str, res: Response) -> Result<Value, String> {
    let status = res.status();
    let body = text(res).await;
    if !status.is_success() {
        let said = clip(body.trim(), 200);
        return Err(format!(
            "{url} → HTTP {}{}",
            status.as_u16(),
            if said.is_empty() {
                String::new()
            } else {
                format!(": {said}")
            }
        ));
    }
    serde_json::from_str(&body).map_err(|e| format!("{url} didn't answer with JSON: {e}"))
}

pub fn clip(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

/// `text` without any of `secrets`, for a server that repeats in an error what it was sent.
pub fn redact(text: String, secrets: &[String]) -> String {
    secrets
        .iter()
        .filter(|s| s.len() >= 8)
        .fold(text, |t, s| t.replace(s.as_str(), "[hidden]"))
}

/// The messages of an event stream as they arrive, instead of waiting for the server to close it.
#[derive(Default)]
pub struct Events {
    line: Vec<u8>,
    data: Vec<String>,
    total: usize,
}

impl Events {
    /// The events completed by `chunk`.
    pub fn feed(&mut self, chunk: &[u8]) -> Result<Vec<Value>, String> {
        self.total += chunk.len();
        if self.total > MAX_BODY {
            return Err("the server's answer is too long".into());
        }
        let mut out = Vec::new();
        for piece in chunk.split_inclusive(|b| *b == b'\n') {
            self.line.extend_from_slice(piece);
            if piece.ends_with(b"\n") {
                let line = std::mem::take(&mut self.line);
                out.extend(self.take(&line));
            }
        }
        Ok(out)
    }

    /// What was left without its closing blank line.
    pub fn end(mut self) -> Option<Value> {
        let line = std::mem::take(&mut self.line);
        self.take(&line).or_else(|| self.take(b""))
    }

    fn take(&mut self, line: &[u8]) -> Option<Value> {
        let line = String::from_utf8_lossy(line);
        let line = line.trim_end_matches(['\r', '\n']);
        if line.is_empty() {
            let data = std::mem::take(&mut self.data).join("\n");
            return serde_json::from_str(&data).ok();
        }
        if let Some(data) = line.strip_prefix("data:") {
            self.data.push(data.trim().to_string());
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_events_however_the_stream_is_cut() {
        let raw = "event: message\r\ndata: {\"id\":1,\r\ndata: \"text\":\"año\"}\r\n\r\n: ping\n\ndata: {\"id\":2}";
        for size in [1, 3, 7, 1000] {
            let mut events = Events::default();
            let mut got = Vec::new();
            for chunk in raw.as_bytes().chunks(size) {
                got.extend(events.feed(chunk).unwrap());
            }
            assert_eq!(got, vec![json!({ "id": 1, "text": "año" })], "by {size}");
            assert_eq!(events.end(), Some(json!({ "id": 2 })));
        }
    }

    #[test]
    fn hides_what_it_sent() {
        let text = redact("bad token abcdefgh123".into(), &["abcdefgh123".into()]);
        assert_eq!(text, "bad token [hidden]");
    }

    #[test]
    fn a_bad_header_is_named_without_its_value() {
        let err = put(&mut HeaderMap::new(), "X-Key", "se\ncret").unwrap_err();
        assert!(err.contains("X-Key") && !err.contains("cret\""));
        assert!(put(&mut HeaderMap::new(), "bad name", "v").is_err());
    }
}
