//! The passwords filled in a page of the built-in browser, read from the browser itself so the
//! agent's tools can ask the user before code that could read one runs, and strip them from what
//! those tools return.
//!
//! On Windows the browser saves passwords and fills them in (WebView2's password manager, see
//! preview_webview/profiles.rs), and the agent's `eval` runs JavaScript in the page, which can
//! read `input.value`. Whether a field holds one comes from `DOMSnapshot.captureSnapshot`, which
//! the page's own scripts can't change: a page that replaces `HTMLInputElement.prototype.value`,
//! hides the field in a closed shadow root or in a frame still shows it here. The page's frames
//! of other sites are read in their own DevTools sessions (preview_devtools.rs).
//!
//! The values never leave this file: the app gets how many fields are filled, and a text with
//! each value replaced.

// The snapshot reading is plain logic, tested on every OS, but only WebView2 calls it.
#![cfg_attr(not(windows), allow(dead_code))]

use serde::Serialize;
use serde_json::Value;

/// Shown instead of a password the browser has filled in.
pub const HIDDEN: &str = "\u{2022}\u{2022}\u{2022}\u{2022}";

/// Values shorter than this aren't replaced in a text: "1" or "ab" would cut words apart. They
/// still count as filled, so the user is asked about them.
const MIN_REDACTED: usize = 4;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PasswordState {
    /// Password fields that hold a value, in the page and every frame under it.
    pub filled: usize,
    /// Whether the page could be read: false where there is no DevTools protocol (macOS, Linux,
    /// which don't fill in saved passwords) or the browser didn't answer.
    pub checked: bool,
    /// `text` with every filled password replaced by `HIDDEN`, when a text was given.
    pub text: Option<String>,
}

/// The values of the password fields in one `DOMSnapshot.captureSnapshot` answer, of every
/// document in it (the page and the frames that share its process, shadow roots included).
pub fn filled_in_snapshot(snapshot: &Value) -> Vec<String> {
    let strings: Vec<&str> = snapshot["strings"]
        .as_array()
        .map(|a| a.iter().map(|s| s.as_str().unwrap_or("")).collect())
        .unwrap_or_default();
    let text = |i: &Value| i.as_u64().and_then(|i| strings.get(i as usize).copied());
    let mut out = Vec::new();
    for doc in snapshot["documents"].as_array().into_iter().flatten() {
        let nodes = &doc["nodes"];
        let names = nodes["nodeName"].as_array().cloned().unwrap_or_default();
        let attrs = nodes["attributes"].as_array().cloned().unwrap_or_default();
        let index = nodes["inputValue"]["index"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let values = nodes["inputValue"]["value"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        for (k, node) in index.iter().enumerate() {
            let Some(n) = node.as_u64().map(|n| n as usize) else {
                continue;
            };
            if !names
                .get(n)
                .and_then(text)
                .is_some_and(|t| t.eq_ignore_ascii_case("input"))
            {
                continue;
            }
            let pairs: Vec<&str> = attrs
                .get(n)
                .and_then(Value::as_array)
                .map(|a| a.iter().map(|s| text(s).unwrap_or("")).collect())
                .unwrap_or_default();
            let password = pairs.chunks(2).any(|p| {
                p.len() == 2
                    && p[0].eq_ignore_ascii_case("type")
                    && p[1].trim().eq_ignore_ascii_case("password")
            });
            let Some(value) = values.get(k).and_then(text) else {
                continue;
            };
            if password && !value.is_empty() {
                out.push(value.to_string());
            }
        }
    }
    out
}

/// `text` with each of `secrets` replaced by `HIDDEN`, as written and as it reads inside a JSON
/// string (an `eval` result is often one).
pub fn redact(text: &str, secrets: &[String]) -> String {
    let mut forms: Vec<String> = Vec::new();
    for s in secrets.iter().filter(|s| s.chars().count() >= MIN_REDACTED) {
        forms.push(s.clone());
        let json = serde_json::to_string(s).unwrap_or_default();
        let inner = json.trim_matches('"').to_string();
        if inner != *s {
            forms.push(inner);
        }
    }
    // The longest first, so one that contains another is replaced whole.
    forms.sort_by_key(|f| std::cmp::Reverse(f.len()));
    forms.dedup();
    let mut out = text.to_string();
    for f in &forms {
        out = out.replace(f.as_str(), HIDDEN);
    }
    out
}

/// The passwords last seen filled in each tab, so a request that sent one (a sign-in) shows it
/// hidden in `network` once the page that had it is gone. Kept in memory only, a few per tab.
static SEEN: std::sync::Mutex<Option<std::collections::HashMap<String, Vec<String>>>> =
    std::sync::Mutex::new(None);
const SEEN_PER_TAB: usize = 16;
const SEEN_TABS: usize = 64;

fn remember(label: &str, values: &[String]) {
    if values.is_empty() {
        return;
    }
    let mut guard = SEEN.lock().unwrap_or_else(|e| e.into_inner());
    let map = guard.get_or_insert_with(Default::default);
    if !map.contains_key(label) && map.len() >= SEEN_TABS {
        map.clear();
    }
    let list = map.entry(label.to_string()).or_default();
    for v in values {
        list.retain(|x| x != v);
        list.push(v.clone());
    }
    let over = list.len().saturating_sub(SEEN_PER_TAB);
    list.drain(..over);
}

fn seen(label: &str) -> Vec<String> {
    let guard = SEEN.lock().unwrap_or_else(|e| e.into_inner());
    guard
        .as_ref()
        .and_then(|m| m.get(label))
        .cloned()
        .unwrap_or_default()
}

/// A field's name that holds a password or a secret like one, in what a form sends.
fn secret_name(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    ["pass", "pwd", "secret", "credential"]
        .iter()
        .any(|w| n.contains(w))
        || matches!(n.as_str(), "pw" | "pin")
}

/// A request body as `network` shows it, with the passwords hidden: the fields a form, a JSON
/// body or a multipart one sends under a password's name, and any password seen filled in that
/// tab. A sign-in sends the password even when the agent never read the field.
pub fn hide_sent(label: &str, body: &str) -> String {
    use std::sync::OnceLock;
    static FORM: OnceLock<regex::Regex> = OnceLock::new();
    static JSON: OnceLock<regex::Regex> = OnceLock::new();
    static PART: OnceLock<regex::Regex> = OnceLock::new();
    let form = FORM.get_or_init(|| regex::Regex::new(r"(^|&)([^=&\s]+)=([^&]*)").unwrap());
    let json = JSON.get_or_init(|| {
        regex::Regex::new(r#""((?:[^"\\]|\\.)*)"(\s*:\s*)"((?:[^"\\]|\\.)*)""#).unwrap()
    });
    let part = PART.get_or_init(|| {
        regex::Regex::new(r#"(?s)(name="([^"]*)"\r?\n(?:[^\r\n]+\r?\n)*\r?\n)(.*?)(\r?\n--)"#)
            .unwrap()
    });
    let out = form.replace_all(body, |c: &regex::Captures| {
        let name = urlencoding_decode(&c[2]);
        if secret_name(&name) && !c[3].is_empty() {
            format!("{}{}={HIDDEN}", &c[1], &c[2])
        } else {
            c[0].to_string()
        }
    });
    let out = json.replace_all(&out, |c: &regex::Captures| {
        if secret_name(&c[1]) && !c[3].is_empty() {
            format!("\"{}\"{}\"{HIDDEN}\"", &c[1], &c[2])
        } else {
            c[0].to_string()
        }
    });
    let out = part.replace_all(&out, |c: &regex::Captures| {
        if secret_name(&c[2]) && !c[3].is_empty() {
            format!("{}{HIDDEN}{}", &c[1], &c[4])
        } else {
            c[0].to_string()
        }
    });
    redact(&out, &seen(label))
}

/// `%xx` and `+` of a form field's name, for matching it; a name that isn't valid stays as is.
fn urlencoding_decode(raw: &str) -> String {
    let bytes = raw.replace('+', " ").into_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) = u8::from_str_radix(&String::from_utf8_lossy(&bytes[i + 1..i + 3]), 16) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// How many passwords are filled in the page a tab or a local preview site shows, and `text`
/// with them hidden.
#[tauri::command]
pub async fn preview_passwords(
    app: tauri::AppHandle,
    tab: Option<String>,
    site: Option<String>,
    text: Option<String>,
) -> Result<PasswordState, String> {
    let scope = match (tab, site) {
        (Some(tab), _) => crate::preview_devtools::Scope::Tab(tab),
        (None, Some(site)) => crate::preview_devtools::Scope::Local(site),
        (None, None) => return Err("Name the tab or the local site.".into()),
    };
    tauri::async_runtime::spawn_blocking(move || Ok(state(&app, scope, text)))
        .await
        .map_err(|e| e.to_string())?
}

fn state(
    app: &tauri::AppHandle,
    scope: crate::preview_devtools::Scope,
    text: Option<String>,
) -> PasswordState {
    match read(app, scope) {
        Some(found) => PasswordState {
            filled: found.len(),
            checked: true,
            text: text.map(|t| redact(&t, &found)),
        },
        None => PasswordState {
            filled: 0,
            checked: false,
            text,
        },
    }
}

#[cfg(windows)]
fn read(app: &tauri::AppHandle, scope: crate::preview_devtools::Scope) -> Option<Vec<String>> {
    use std::time::Duration;
    let (wv, sessions) = crate::preview_devtools::page_sessions(app, &scope).ok()?;
    let wait = Duration::from_secs(5);
    let mut found = Vec::new();
    for (i, session) in sessions.into_iter().enumerate() {
        let _ = crate::preview_cdp::call_in(
            &wv,
            &session,
            "DOMSnapshot.enable",
            &serde_json::json!({}),
            wait,
        );
        let snap = crate::preview_cdp::call_in(
            &wv,
            &session,
            "DOMSnapshot.captureSnapshot",
            &serde_json::json!({ "computedStyles": [] }),
            wait,
        );
        // The page itself must be read; a frame that went away meanwhile doesn't matter.
        match snap {
            Ok(v) => found.extend(filled_in_snapshot(&v)),
            Err(_) if i > 0 => continue,
            Err(_) => return None,
        }
    }
    found.sort();
    found.dedup();
    if matches!(scope, crate::preview_devtools::Scope::Tab(_)) {
        remember(wv.label(), &found);
    }
    Some(found)
}

#[cfg(not(windows))]
fn read(_app: &tauri::AppHandle, _scope: crate::preview_devtools::Scope) -> Option<Vec<String>> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// What Edge answers for a page with a name field, a typed password, one in a closed shadow
    /// root whose page replaced `HTMLInputElement.prototype.value`, and an empty one in a frame.
    fn snapshot() -> Value {
        json!({
            "strings": ["INPUT", "id", "u", "value", "ana", "type", "password", "p", "s3cret-typed", "z", "in-shadow", "PASSWORD", "q", "DIV"],
            "documents": [
                { "nodes": {
                    "nodeName": [13, 0, 0, 0],
                    "attributes": [[], [1, 2, 3, 4], [5, 6, 1, 7], [5, 11, 1, 9]],
                    "inputValue": { "index": [1, 2, 3], "value": [4, 8, 10] }
                } },
                { "nodes": {
                    "nodeName": [0],
                    "attributes": [[5, 6, 1, 12]],
                    "inputValue": { "index": [], "value": [] }
                } }
            ]
        })
    }

    #[test]
    fn finds_the_filled_passwords_and_nothing_else() {
        assert_eq!(
            filled_in_snapshot(&snapshot()),
            vec!["s3cret-typed", "in-shadow"]
        );
        assert!(filled_in_snapshot(&json!({})).is_empty());
    }

    #[test]
    fn hides_what_a_sign_in_sent_under_a_passwords_name() {
        let form = "user=ana&password=hunter22&Passwd=x%26y&next=%2Fhome&pw=";
        assert_eq!(
            hide_sent("t-form", form),
            format!("user=ana&password={HIDDEN}&Passwd={HIDDEN}&next=%2Fhome&pw=")
        );
        let json = r#"{"email":"a@b.c","current_password":"hun\"ter","remember":true}"#;
        assert_eq!(
            hide_sent("t-json", json),
            format!(r#"{{"email":"a@b.c","current_password":"{HIDDEN}","remember":true}}"#)
        );
        let multipart = "--b\r\nContent-Disposition: form-data; name=\"pwd\"\r\n\r\nhunter22\r\n--b\r\nContent-Disposition: form-data; name=\"user\"\r\n\r\nana\r\n--b--";
        let hidden = hide_sent("t-part", multipart);
        assert!(
            !hidden.contains("hunter22") && hidden.contains("ana"),
            "{hidden}"
        );
    }

    #[test]
    fn hides_a_password_seen_filled_in_the_tab_wherever_it_was_sent() {
        remember("t-seen", &["s3cret-typed".to_string()]);
        assert_eq!(
            hide_sent("t-seen", "{\"q\":\"s3cret-typed\"}"),
            format!("{{\"q\":\"{HIDDEN}\"}}")
        );
        assert_eq!(hide_sent("t-other", "s3cret-typed"), "s3cret-typed");
    }

    #[test]
    fn hides_a_password_as_written_and_inside_json() {
        let secrets = vec![
            "pa\"ss/word".to_string(),
            "pa\"ss".to_string(),
            "ab".to_string(),
        ];
        let text = r#"{"pw":"pa\"ss/word"} pa"ss/word, pa"ss and ab"#;
        assert_eq!(
            redact(text, &secrets),
            format!(r#"{{"pw":"{HIDDEN}"}} {HIDDEN}, {HIDDEN} and ab"#)
        );
        assert_eq!(redact("nothing here", &secrets), "nothing here");
    }
}
