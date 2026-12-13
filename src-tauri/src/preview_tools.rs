//! The browser tools that act on a website's browser rather than its page, through the DevTools
//! protocol (WebView2): `network`, the page's requests with what a response brought back, and
//! `viewport`, the size and kind of screen the page is laid out for. Local pages, and websites
//! where there's no DevTools protocol, get both from the page's bridge and the Preview panel.

// The request log is plain logic, tested on every OS, but only WebView2 feeds it.
#![cfg_attr(not(windows), allow(dead_code))]

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::Instant;

use serde::Deserialize;
// `json!` builds DevTools requests, which only WebView2 takes (and the tests' events).
#[cfg(any(windows, test))]
use serde_json::json;
use serde_json::Value;

/// Requests kept per tab, oldest dropped first.
const MAX_REQUESTS: usize = 300;
/// Tabs whose requests are kept: a closed tab's go once newer ones push them out.
const MAX_TABS: usize = 16;
/// A response body longer than this is cut (the tool cuts its whole answer further).
const MAX_BODY_CHARS: usize = 100_000;
const MAX_POST_CHARS: usize = 2_000;

struct Request {
    id: String,
    method: String,
    url: String,
    kind: String,
    started: Instant,
    post: Option<String>,
    status: Option<u64>,
    mime: String,
    size: Option<u64>,
    ms: Option<u128>,
    error: Option<String>,
}

#[derive(Default)]
struct TabLog {
    requests: VecDeque<Request>,
    touched: Option<Instant>,
}

impl TabLog {
    fn get(&mut self, id: &str) -> Option<&mut Request> {
        self.requests.iter_mut().rev().find(|r| r.id == id)
    }
}

static LOGS: Mutex<Option<HashMap<String, TabLog>>> = Mutex::new(None);

fn with_log<R>(label: &str, f: impl FnOnce(&mut TabLog) -> R) -> R {
    let mut all = LOGS.lock().unwrap_or_else(|e| e.into_inner());
    let all = all.get_or_insert_with(HashMap::new);
    if !all.contains_key(label) && all.len() >= MAX_TABS {
        let oldest = all
            .iter()
            .min_by_key(|(_, l)| l.touched)
            .map(|(k, _)| k.clone());
        if let Some(k) = oldest {
            all.remove(&k);
        }
    }
    let log = all.entry(label.to_string()).or_default();
    log.touched = Some(Instant::now());
    f(log)
}

// Only the fields used are read from each event: a page can make many requests, and the rest
// of an event (headers, timings, initiator stacks) is most of it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WillBeSent {
    request_id: String,
    #[serde(default, rename = "type")]
    kind: String,
    request: SentRequest,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SentRequest {
    #[serde(default)]
    method: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    post_data: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResponseReceived {
    request_id: String,
    response: ReceivedResponse,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReceivedResponse {
    #[serde(default)]
    status: u64,
    #[serde(default)]
    mime_type: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Finished {
    request_id: String,
    #[serde(default)]
    encoded_data_length: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Failed {
    request_id: String,
    #[serde(default)]
    error_text: String,
    #[serde(default)]
    canceled: bool,
}

fn cut(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    s.chars().take(max).collect::<String>() + "…"
}

/// Takes in one `Network.*` event of the tab `label`, as the browser sent it.
fn on_event(label: &str, name: &str, json: &str, now: Instant) {
    match name {
        "Network.requestWillBeSent" => {
            let Ok(e) = serde_json::from_str::<WillBeSent>(json) else {
                return;
            };
            with_log(label, |log| {
                // A redirect comes as a new request under the same id: it replaces the old hop.
                log.requests.retain(|r| r.id != e.request_id);
                if log.requests.len() >= MAX_REQUESTS {
                    log.requests.pop_front();
                }
                log.requests.push_back(Request {
                    id: e.request_id,
                    method: e.request.method,
                    url: e.request.url,
                    kind: e.kind,
                    started: now,
                    post: e.request.post_data.map(|p| cut(&p, MAX_POST_CHARS)),
                    status: None,
                    mime: String::new(),
                    size: None,
                    ms: None,
                    error: None,
                });
            });
        }
        "Network.responseReceived" => {
            let Ok(e) = serde_json::from_str::<ResponseReceived>(json) else {
                return;
            };
            with_log(label, |log| {
                if let Some(r) = log.get(&e.request_id) {
                    r.status = Some(e.response.status);
                    r.mime = e.response.mime_type;
                }
            });
        }
        "Network.loadingFinished" => {
            let Ok(e) = serde_json::from_str::<Finished>(json) else {
                return;
            };
            with_log(label, |log| {
                if let Some(r) = log.get(&e.request_id) {
                    r.size = Some(e.encoded_data_length.max(0.0) as u64);
                    r.ms = Some(now.duration_since(r.started).as_millis());
                }
            });
        }
        "Network.loadingFailed" => {
            let Ok(e) = serde_json::from_str::<Failed>(json) else {
                return;
            };
            with_log(label, |log| {
                if let Some(r) = log.get(&e.request_id) {
                    r.ms = Some(now.duration_since(r.started).as_millis());
                    r.error = Some(if e.canceled {
                        "canceled".into()
                    } else {
                        e.error_text
                    });
                }
            });
        }
        _ => {}
    }
}

fn human_size(n: u64) -> String {
    match n {
        n if n >= 1 << 20 => format!("{:.1} MB", n as f64 / (1u64 << 20) as f64),
        n if n >= 1 << 10 => format!("{:.1} KB", n as f64 / 1024.0),
        n => format!("{n} B"),
    }
}

/// One request as the tool lists it.
fn line(r: &Request) -> String {
    let what = match (&r.error, r.status) {
        (Some(e), _) => format!("failed: {e}"),
        (None, Some(s)) => {
            let mut parts = vec![if r.mime.is_empty() {
                "?".to_string()
            } else {
                r.mime.clone()
            }];
            if let Some(n) = r.size {
                parts.push(human_size(n));
            }
            if let Some(ms) = r.ms {
                parts.push(format!("{ms} ms"));
            }
            format!("{s} {}", parts.join(", "))
        }
        (None, None) => "(still running)".into(),
    };
    let kind = if r.kind.is_empty() {
        String::new()
    } else {
        format!(" [{}]", r.kind.to_lowercase())
    };
    format!(
        "- id {}: {} {}{kind} -> {what}",
        r.id,
        r.method,
        cut(&r.url, 300)
    )
}

/// The tab's requests, oldest first: the last `limit` whose address has `filter` in it.
fn list(label: &str, filter: &str, limit: usize) -> String {
    let filter = filter.to_lowercase();
    with_log(label, |log| {
        let matching: Vec<&Request> = log
            .requests
            .iter()
            .filter(|r| filter.is_empty() || r.url.to_lowercase().contains(&filter))
            .collect();
        if matching.is_empty() {
            return if log.requests.is_empty() {
                "The page hasn't made any request since its tab opened.".to_string()
            } else {
                format!(
                    "None of the page's {} requests has \"{filter}\" in its address.",
                    log.requests.len()
                )
            };
        }
        let shown = &matching[matching.len().saturating_sub(limit)..];
        let mut out = format!(
            "The page's requests, oldest first ({} of {}):\n",
            shown.len(),
            matching.len()
        );
        for r in shown {
            out.push_str(&line(r));
            out.push('\n');
        }
        out.push_str("Pass an id to read that response's body.");
        out
    })
}

/// What a text response looks like: worth showing as text.
fn is_text(mime: &str) -> bool {
    let m = mime.to_lowercase();
    m.starts_with("text/")
        || [
            "json",
            "xml",
            "javascript",
            "ecmascript",
            "x-www-form-urlencoded",
            "graphql",
            "csv",
        ]
        .iter()
        .any(|t| m.contains(t))
}

/// The tab's request `id` with the body its response brought, read from the browser.
#[cfg(windows)]
fn detail(wv: &tauri::Webview, id: &str) -> Result<String, String> {
    let head = with_log(wv.label(), |log| {
        log.get(id).map(|r| {
            let mut h = line(r)
                .trim_start_matches("- ")
                .replacen(&format!("id {}: ", r.id), "", 1);
            // A sign-in's body carries the password: it never goes to the agent.
            if let Some(p) = &r.post {
                let p = crate::preview_passwords::hide_sent(wv.label(), p);
                h.push_str(&format!("\n\nRequest body:\n{p}"));
            }
            (h, r.mime.clone(), r.status.is_some() && r.error.is_none())
        })
    });
    let Some((head, mime, answered)) = head else {
        return Err(format!(
            "There is no request {id} in this tab. Call network without an id to list them."
        ));
    };
    if !answered {
        return Ok(format!("{head}\n\nIt has no response body."));
    }
    let got = crate::preview_cdp::call(
        wv,
        "Network.getResponseBody",
        &json!({ "requestId": id }),
        std::time::Duration::from_secs(10),
    );
    let body = match got {
        Ok(v) => v,
        // The browser drops bodies of an old document, of redirects and of big downloads.
        Err(e) => {
            return Ok(format!(
                "{head}\n\nThe browser no longer has its body ({e})."
            ))
        }
    };
    let text = body["body"].as_str().unwrap_or("");
    let shown = if body["base64Encoded"].as_bool() == Some(true) {
        use base64::Engine;
        match base64::engine::general_purpose::STANDARD.decode(text) {
            Ok(bytes) if is_text(&mime) => String::from_utf8_lossy(&bytes).into_owned(),
            Ok(bytes) => format!("(binary, {})", human_size(bytes.len() as u64)),
            Err(_) => "(binary)".into(),
        }
    } else {
        text.to_string()
    };
    let shown = if shown.is_empty() {
        "(empty)".into()
    } else {
        cut(&shown, MAX_BODY_CHARS)
    };
    Ok(format!("{head}\n\nResponse body:\n{shown}"))
}

/// Lays the page out as on a screen `width`×`height` (mobile: touch and the mobile viewport
/// rules), or back as the panel is with `reset`.
#[cfg(windows)]
fn viewport(wv: &tauri::Webview, args: &Value) -> Result<String, String> {
    use std::time::Duration;
    let t = Duration::from_secs(5);
    if args["reset"].as_bool() == Some(true) {
        crate::preview_cdp::call(wv, "Emulation.clearDeviceMetricsOverride", &json!({}), t)?;
        let _ = crate::preview_cdp::call(
            wv,
            "Emulation.setTouchEmulationEnabled",
            &json!({ "enabled": false }),
            t,
        );
        return Ok("The page is laid out at the panel's size again.".into());
    }
    let dim = |k: &str| {
        args[k]
            .as_f64()
            .filter(|v| v.is_finite() && (100.0..=4000.0).contains(v))
            .map(|v| v.round() as u64)
    };
    let (Some(width), Some(height)) = (dim("width"), dim("height")) else {
        return Err("Pass a width and height between 100 and 4000 pixels.".into());
    };
    let mobile = args["mobile"].as_bool().unwrap_or(false);
    crate::preview_cdp::call(
        wv,
        "Emulation.setDeviceMetricsOverride",
        &json!({ "width": width, "height": height, "deviceScaleFactor": 0, "mobile": mobile }),
        t,
    )?;
    let _ = crate::preview_cdp::call(
        wv,
        "Emulation.setTouchEmulationEnabled",
        &json!({ "enabled": mobile, "maxTouchPoints": if mobile { 5 } else { 1 } }),
        t,
    );
    Ok(format!(
        "The page is now laid out at {width}x{height}{}. It stays so in this tab, across pages, until viewport reset.",
        if mobile { " as a touch screen" } else { "" }
    ))
}

/// Runs `network` or `viewport` for a website's tab through the DevTools protocol; `None` for
/// any other command, or where there's no protocol (the page's bridge answers then).
pub fn run(
    app: &tauri::AppHandle,
    tab: &str,
    cmd: &str,
    args: &Value,
) -> Option<Result<String, String>> {
    if !matches!(cmd, "network" | "viewport") || !crate::preview_cdp::AVAILABLE {
        return None;
    }
    #[cfg(windows)]
    {
        let Some(wv) = crate::preview_webview::find(app, tab) else {
            return Some(Err("This tab has no website open.".into()));
        };
        Some(if cmd == "viewport" {
            viewport(&wv, args)
        } else if let Some(id) = args["id"].as_str().filter(|s| !s.is_empty()) {
            detail(&wv, id)
        } else {
            let limit = args["limit"].as_u64().unwrap_or(30).clamp(1, 200) as usize;
            Ok(list(
                wv.label(),
                args["filter"].as_str().unwrap_or(""),
                limit,
            ))
        })
    }
    #[cfg(not(windows))]
    {
        let _ = (app, tab, args);
        None
    }
}

/// Follows the website's requests for `network`. `preview_cdp::watch_network` turns the
/// `Network` domain on; this listens to the same events for its own log.
#[cfg(windows)]
pub fn watch(wv: &tauri::Webview) {
    use webview2_com::DevToolsProtocolEventReceivedEventHandler;
    use windows_core::HSTRING;
    let label = wv.label().to_string();
    let _ = wv.with_webview(move |pw| unsafe {
        let Ok(core) = pw.controller().CoreWebView2() else {
            return;
        };
        for name in [
            "Network.requestWillBeSent",
            "Network.responseReceived",
            "Network.loadingFinished",
            "Network.loadingFailed",
        ] {
            let Ok(receiver) = core.GetDevToolsProtocolEventReceiver(&HSTRING::from(name)) else {
                continue;
            };
            let label = label.clone();
            let mut token = Default::default();
            let _ = receiver.add_DevToolsProtocolEventReceived(
                &DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else { return Ok(()) };
                    if !crate::preview_cdp::event_session(&args).is_empty() {
                        return Ok(());
                    }
                    let mut raw = windows_core::PWSTR::null();
                    if args.ParameterObjectAsJson(&mut raw).is_ok() {
                        let json = webview2_com::take_pwstr(raw);
                        on_event(&label, name, &json, Instant::now());
                    }
                    Ok(())
                })),
                &mut token,
            );
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn ev(label: &str, name: &str, v: Value, at: Instant) {
        on_event(label, name, &v.to_string(), at);
    }

    #[test]
    fn lists_the_requests_with_how_each_ended() {
        let tab = "tools-test-list";
        let t0 = Instant::now();
        ev(
            tab,
            "Network.requestWillBeSent",
            json!({ "requestId": "1", "type": "Fetch", "request": { "method": "GET", "url": "https://a.com/api/users", "headers": {} } }),
            t0,
        );
        ev(
            tab,
            "Network.responseReceived",
            json!({ "requestId": "1", "response": { "status": 200, "mimeType": "application/json", "headers": {} } }),
            t0,
        );
        ev(
            tab,
            "Network.loadingFinished",
            json!({ "requestId": "1", "encodedDataLength": 2048.0 }),
            t0 + Duration::from_millis(85),
        );
        ev(
            tab,
            "Network.requestWillBeSent",
            json!({ "requestId": "2", "type": "XHR", "request": { "method": "POST", "url": "https://a.com/api/login", "postData": "{\"u\":1}" } }),
            t0,
        );
        ev(
            tab,
            "Network.loadingFailed",
            json!({ "requestId": "2", "errorText": "net::ERR_FAILED" }),
            t0,
        );
        ev(
            tab,
            "Network.requestWillBeSent",
            json!({ "requestId": "3", "type": "Image", "request": { "method": "GET", "url": "https://a.com/logo.png" } }),
            t0,
        );
        let out = list(tab, "", 30);
        assert!(out.contains("- id 1: GET https://a.com/api/users [fetch] -> 200 application/json, 2.0 KB, 85 ms"), "{out}");
        assert!(
            out.contains("- id 2: POST https://a.com/api/login [xhr] -> failed: net::ERR_FAILED"),
            "{out}"
        );
        assert!(
            out.contains("- id 3: GET https://a.com/logo.png [image] -> (still running)"),
            "{out}"
        );
        let only_api = list(tab, "API", 30);
        assert!(
            only_api.contains("(2 of 2)") && !only_api.contains("logo"),
            "{only_api}"
        );
        assert!(list(tab, "", 1).contains("(1 of 3)"));
        assert!(list(tab, "nothing", 30).contains("None of the page's 3 requests"));
    }

    #[test]
    fn a_redirect_replaces_its_first_hop_and_old_requests_drop_out() {
        let tab = "tools-test-cap";
        let t0 = Instant::now();
        ev(
            tab,
            "Network.requestWillBeSent",
            json!({ "requestId": "r", "type": "Document", "request": { "method": "GET", "url": "http://a.com/" } }),
            t0,
        );
        ev(
            tab,
            "Network.requestWillBeSent",
            json!({ "requestId": "r", "type": "Document", "request": { "method": "GET", "url": "https://a.com/" } }),
            t0,
        );
        assert!(list(tab, "", 30).contains("(1 of 1)"));
        for i in 0..MAX_REQUESTS + 5 {
            ev(
                tab,
                "Network.requestWillBeSent",
                json!({ "requestId": format!("n{i}"), "request": { "method": "GET", "url": format!("https://a.com/{i}") } }),
                t0,
            );
        }
        let n = with_log(tab, |l| l.requests.len());
        assert_eq!(n, MAX_REQUESTS);
    }

    #[test]
    fn knows_which_bodies_are_text() {
        assert!(is_text("application/json; charset=utf-8"));
        assert!(is_text("text/html"));
        assert!(is_text("application/javascript"));
        assert!(!is_text("image/png"));
        assert!(!is_text("application/octet-stream"));
    }
}
