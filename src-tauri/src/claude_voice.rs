//! Voice calls with Claude on the user's Claude plan. Two of Anthropic's own voice services take
//! Claude Code's sign-in: dictation (what the user says, live) and read-aloud (Claude's voice).
//! The reply in between is the session's own Claude Code turn. A webview's WebSocket can't carry
//! the token, so the sockets open here: the page sends and receives through these commands and
//! never sees the token. Only those two addresses can be opened.

use std::collections::HashMap;
use std::io::ErrorKind;
use std::net::TcpStream;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender, TryRecvError};
use std::sync::Mutex;
use std::time::Duration;

use base64::Engine as _;
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tungstenite::client::IntoClientRequest;
use tungstenite::http::HeaderValue;
use tungstenite::protocol::frame::coding::CloseCode;
use tungstenite::protocol::CloseFrame;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

const HOST: &str = "wss://api.anthropic.com";
const EVENT: &str = "claude-voice";
/// How long a read waits before the socket's thread looks for something to send.
const READ_POLL: Duration = Duration::from_millis(20);

/// The service a socket talks to.
fn path_of(kind: &str) -> Option<&'static str> {
    match kind {
        "listen" => Some("/api/ws/speech_to_text/voice_stream"),
        "speak" => Some("/api/ws/text_to_speech/text_stream"),
        _ => None,
    }
}

enum Out {
    Text(String),
    Binary(Vec<u8>),
    Close,
}

static NEXT: AtomicU64 = AtomicU64::new(1);
static SOCKETS: Mutex<Option<HashMap<u64, Sender<Out>>>> = Mutex::new(None);

fn with_sockets<T>(f: impl FnOnce(&mut HashMap<u64, Sender<Out>>) -> T) -> T {
    let mut guard = SOCKETS.lock().unwrap_or_else(|e| e.into_inner());
    f(guard.get_or_insert_with(HashMap::new))
}

/// What a socket received, as the page gets it.
#[derive(Serialize, Clone)]
struct Incoming {
    id: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    /// Binary frames (audio), base64.
    #[serde(skip_serializing_if = "Option::is_none")]
    audio: Option<String>,
    /// The socket closed: its close code, 1006 when it dropped.
    #[serde(skip_serializing_if = "Option::is_none")]
    closed: Option<u16>,
}

fn emit(app: &AppHandle, ev: Incoming) {
    let _ = app.emit_to("main", EVENT, ev);
}

/// The address of `kind`'s service with `query`; the organization comes from the sign-in.
fn url_of(
    kind: &str,
    query: &HashMap<String, String>,
    org: Option<&str>,
) -> Result<String, String> {
    let path = path_of(kind).ok_or("Unknown voice service.")?;
    let mut url = tauri::Url::parse(&format!("{HOST}{path}")).map_err(|e| e.to_string())?;
    {
        let mut pairs = url.query_pairs_mut();
        let mut keys: Vec<_> = query.keys().filter(|k| *k != "organization_uuid").collect();
        keys.sort();
        for k in keys {
            pairs.append_pair(k, &query[k]);
        }
        if let Some(org) = org {
            pairs.append_pair("organization_uuid", org);
        }
    }
    Ok(url.into())
}

fn set_read_timeout(ws: &WebSocket<MaybeTlsStream<TcpStream>>) {
    let tcp = match ws.get_ref() {
        MaybeTlsStream::Plain(s) => s,
        MaybeTlsStream::Rustls(s) => s.get_ref(),
        _ => return,
    };
    let _ = tcp.set_read_timeout(Some(READ_POLL));
}

/// The socket's life: what the page sends goes out, what comes in goes to the page, until
/// either side closes it.
fn pump(app: AppHandle, id: u64, mut ws: WebSocket<MaybeTlsStream<TcpStream>>, rx: Receiver<Out>) {
    set_read_timeout(&ws);
    let code = loop {
        let mut closing = false;
        loop {
            match rx.try_recv() {
                Ok(Out::Text(t)) => {
                    let _ = ws.send(Message::Text(t.into()));
                }
                Ok(Out::Binary(b)) => {
                    let _ = ws.send(Message::Binary(b.into()));
                }
                Ok(Out::Close) | Err(TryRecvError::Disconnected) => {
                    closing = true;
                    break;
                }
                Err(TryRecvError::Empty) => break,
            }
        }
        if closing {
            let _ = ws.close(Some(CloseFrame {
                code: CloseCode::Normal,
                reason: "".into(),
            }));
            let _ = ws.flush();
            break 1000;
        }
        match ws.read() {
            Ok(Message::Text(t)) => emit(
                &app,
                Incoming {
                    id,
                    text: Some(t.to_string()),
                    audio: None,
                    closed: None,
                },
            ),
            Ok(Message::Binary(b)) => emit(
                &app,
                Incoming {
                    id,
                    text: None,
                    audio: Some(base64::engine::general_purpose::STANDARD.encode(&b)),
                    closed: None,
                },
            ),
            Ok(Message::Close(frame)) => break frame.map(|f| u16::from(f.code)).unwrap_or(1000),
            Ok(_) => {}
            Err(tungstenite::Error::Io(e))
                if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Err(tungstenite::Error::ConnectionClosed) => break 1000,
            Err(_) => break 1006,
        }
    };
    with_sockets(|s| s.remove(&id));
    emit(
        &app,
        Incoming {
            id,
            text: None,
            audio: None,
            closed: Some(code),
        },
    );
}

const MAX_KEYTERMS: usize = 50;
const MAX_KEYTERM_CHARS: usize = 50;

/// Words the dictation should spell right, as Claude Code sends them: a JSON array in the
/// `x-config-keyterms` header. A header must be visible ASCII, so other characters go as JSON
/// `\u` escapes. At most `MAX_KEYTERMS` terms of at most `MAX_KEYTERM_CHARS` characters.
fn keyterms_header(terms: &[String]) -> Option<String> {
    let mut out = Vec::new();
    for term in terms
        .iter()
        .map(|t| t.trim())
        .filter(|t| !t.is_empty())
        .take(MAX_KEYTERMS)
    {
        let mut quoted = String::from('"');
        for ch in term.chars().take(MAX_KEYTERM_CHARS) {
            match ch {
                '"' => quoted.push_str(r#"\""#),
                '\\' => quoted.push_str(r"\\"),
                ' '..='~' => quoted.push(ch),
                _ => {
                    let mut buf = [0u16; 2];
                    for unit in ch.encode_utf16(&mut buf) {
                        quoted.push_str(&format!(r"\u{unit:04x}"));
                    }
                }
            }
        }
        quoted.push('"');
        out.push(quoted);
    }
    (!out.is_empty()).then(|| format!("[{}]", out.join(",")))
}

/// Opens a socket to `kind`'s service ("listen" or "speak") with the Claude sign-in. Answers its
/// id once connected, or why it couldn't ("not_signed_in", "rejected", "unreachable").
/// `keyterms` (dictation only) are words to spell right: the app's and the project's names.
#[tauri::command(async)]
pub fn claude_voice_open(
    app: AppHandle,
    kind: String,
    query: HashMap<String, String>,
    keyterms: Option<Vec<String>>,
) -> Result<u64, String> {
    let (token, org) = crate::agent::claude_access_token().ok_or("not_signed_in")?;
    let url = url_of(&kind, &query, org.as_deref())?;
    let mut request = url.into_client_request().map_err(|e| e.to_string())?;
    let headers = request.headers_mut();
    headers.insert(
        "Authorization",
        HeaderValue::from_str(&format!("Bearer {token}")).map_err(|_| "not_signed_in")?,
    );
    headers.insert(
        "anthropic-beta",
        HeaderValue::from_static("oauth-2025-04-20"),
    );
    if kind == "listen" {
        if let Some(value) = keyterms.as_deref().and_then(keyterms_header) {
            if let Ok(value) = HeaderValue::from_str(&value) {
                headers.insert("x-config-keyterms", value);
            }
        }
    }
    let (ws, _) = tungstenite::connect(request).map_err(|e| match e {
        tungstenite::Error::Http(res) => {
            log::warn!("voice socket ({kind}) refused: {}", res.status());
            "rejected".to_string()
        }
        other => {
            log::warn!("voice socket ({kind}) failed: {other}");
            "unreachable".to_string()
        }
    })?;
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = channel();
    with_sockets(|s| s.insert(id, tx));
    std::thread::spawn(move || pump(app, id, ws, rx));
    Ok(id)
}

/// Sends a JSON message (`text`) or audio (`audio`, base64) on socket `id`.
#[tauri::command]
pub fn claude_voice_send(
    id: u64,
    text: Option<String>,
    audio: Option<String>,
) -> Result<(), String> {
    let out = match (text, audio) {
        (Some(t), _) => Out::Text(t),
        (None, Some(a)) => Out::Binary(
            base64::engine::general_purpose::STANDARD
                .decode(a)
                .map_err(|e| e.to_string())?,
        ),
        (None, None) => return Ok(()),
    };
    with_sockets(|s| s.get(&id).map(|tx| tx.send(out).is_ok()))
        .filter(|sent| *sent)
        .map(|_| ())
        .ok_or_else(|| "The voice socket is closed.".to_string())
}

#[tauri::command]
pub fn claude_voice_close(id: u64) {
    with_sockets(|s| s.get(&id).map(|tx| tx.send(Out::Close)));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_two_voice_services_open() {
        let q = HashMap::from([("language".to_string(), "es".to_string())]);
        let listen = url_of("listen", &q, Some("org-1")).unwrap();
        assert_eq!(listen, "wss://api.anthropic.com/api/ws/speech_to_text/voice_stream?language=es&organization_uuid=org-1");
        assert!(url_of("speak", &q, None)
            .unwrap()
            .starts_with("wss://api.anthropic.com/api/ws/text_to_speech/text_stream?"));
        assert!(url_of("../v1/messages", &q, None).is_err());
    }

    #[test]
    fn keyterms_go_as_an_ascii_json_array() {
        let terms = vec![
            "Nyxs".to_string(),
            " vidIQ ".to_string(),
            "Diseño \"A\"".to_string(),
            String::new(),
        ];
        let header = keyterms_header(&terms).unwrap();
        // A non-ASCII letter goes as its JSON escape, the quotes escaped.
        assert_eq!(
            header,
            concat!(r#"["Nyxs","vidIQ","Dise"#, r"\u00f1", r#"o \"A\""]"#)
        );
        assert!(header.is_ascii());
        assert_eq!(
            serde_json::from_str::<Vec<String>>(&header).unwrap()[2],
            "Diseño \"A\""
        );
        assert!(keyterms_header(&[]).is_none());
        let many: Vec<String> = (0..80).map(|i| format!("w{i}")).collect();
        let parsed: Vec<String> = serde_json::from_str(&keyterms_header(&many).unwrap()).unwrap();
        assert_eq!(parsed.len(), MAX_KEYTERMS);
    }

    #[test]
    fn the_page_cant_pick_the_organization() {
        let q = HashMap::from([("organization_uuid".to_string(), "other".to_string())]);
        assert_eq!(
            url_of("speak", &q, Some("mine")).unwrap(),
            "wss://api.anthropic.com/api/ws/text_to_speech/text_stream?organization_uuid=mine"
        );
    }
}
