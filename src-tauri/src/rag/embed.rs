//! Turns text into vectors: on the Nyxs service, or here for the `mock` provider. The window only
//! hands over the session's token for each request; texts and vectors never go through it.

use std::time::Duration;

use reqwest::header::{HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use serde::Deserialize;

/// Longer than any answer the service still gives (it gives up on its model after one minute):
/// without a limit a connection that died would leave the project's pass waiting forever.
const TIMEOUT: Duration = Duration::from_secs(300);

/// Who embeds, as the window says with each request. The token comes from there because the
/// window keeps the session (renewed, signed out, another account): `src/lib/auth.ts`. Not
/// `Debug`, so it can't be written to a log by mistake.
#[derive(Deserialize, Clone)]
#[serde(tag = "provider", rename_all = "camelCase")]
pub enum Service {
    /// Word counts worked out on this PC: sends nothing.
    Mock,
    Backend {
        url: String,
        token: String,
        model: String,
    },
}

/// What the service may answer with: its own format or OpenAI's.
#[derive(Deserialize)]
struct Answer {
    #[serde(default)]
    embeddings: Option<Vec<Vec<f32>>>,
    #[serde(default)]
    data: Option<Vec<Item>>,
}

#[derive(Deserialize)]
struct Item {
    embedding: Vec<f32>,
}

/// The vector of each of `texts`, in order. `input_type` is "passage" for the project's chunks and
/// "query" for a search.
pub async fn embed(
    service: &Service,
    texts: Vec<String>,
    input_type: &str,
) -> Result<Vec<Vec<f32>>, String> {
    let (url, token, model) = match service {
        Service::Mock => return Ok(texts.iter().map(|t| mock(t)).collect()),
        Service::Backend { url, token, model } => (allowed(url)?, token, model),
    };
    let mut bearer = HeaderValue::from_str(&format!("Bearer {token}"))
        .map_err(|_| "The session token isn't valid.".to_string())?;
    bearer.set_sensitive(true);
    let body = serde_json::json!({ "input": texts, "model": model, "inputType": input_type });
    // A client for each request, as the window's own had: it takes the system's proxy of now.
    let client = reqwest::Client::builder()
        .user_agent(concat!("Nyxs/", env!("CARGO_PKG_VERSION")))
        .timeout(TIMEOUT)
        .build()
        .map_err(|e| format!("Couldn't start the HTTP client: {e}"))?;
    let res = client
        .post(url)
        .header(CONTENT_TYPE, "application/json")
        .header(AUTHORIZATION, bearer)
        .body(body.to_string())
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    if !status.is_success() {
        return Err(format!(
            "El backend de embeddings respondió {}. Verifica que /api/embeddings esté disponible \
             o usa el proveedor \"mock\".",
            status.as_u16()
        ));
    }
    let answer = res.bytes().await.map_err(|e| e.to_string())?;
    // Megabytes of numbers for a whole batch: not on a thread others wait on.
    let count = texts.len();
    tauri::async_runtime::spawn_blocking(move || read_answer(&answer, count))
        .await
        .map_err(|e| e.to_string())?
}

/// The token and the project's text only go over https, or to this computer (the tests' server).
fn allowed(url: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(url).map_err(|e| format!("Invalid address {url}: {e}"))?;
    let here = matches!(parsed.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    match parsed.scheme() {
        "https" => Ok(parsed),
        "http" if here => Ok(parsed),
        _ => Err(format!("Nyxs doesn't send text to {url}: use https.")),
    }
}

/// The answer's vectors, only when there is one for each text and all are the same size: one short
/// or empty would be saved as another chunk's, or start the project's index over.
fn read_answer(answer: &[u8], count: usize) -> Result<Vec<Vec<f32>>, String> {
    let vectors = serde_json::from_slice::<Answer>(answer)
        .ok()
        .and_then(|a| {
            a.embeddings
                .or_else(|| a.data.map(|d| d.into_iter().map(|i| i.embedding).collect()))
        })
        .unwrap_or_default();
    let dim = vectors.first().map_or(0, Vec::len);
    let whole = vectors.len() == count
        && dim > 0
        && vectors
            .iter()
            .all(|v| v.len() == dim && v.iter().all(|x| x.is_finite()));
    if whole {
        Ok(vectors)
    } else {
        Err("Respuesta de embeddings con formato inesperado.".into())
    }
}

const MOCK_DIM: usize = 256;

/// How many times each word is in `text`, by the word's hash. An index built by a version where
/// the window did this has the same vectors, so its hash is kept (FNV-1a on 32 bits, its sign
/// dropped).
fn mock(text: &str) -> Vec<f32> {
    let mut v = vec![0.0; MOCK_DIM];
    let lower = text.to_lowercase();
    let words = lower
        .split(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_'))
        .filter(|w| !w.is_empty());
    for word in words {
        let hash = word.bytes().fold(2_166_136_261_u32, |h, b| {
            (h ^ u32::from(b)).wrapping_mul(16_777_619)
        });
        v[(hash as i32).unsigned_abs() as usize % MOCK_DIM] += 1.0;
    }
    v
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex};

    /// A stand-in for the embeddings service on a free port: answers each request with what
    /// `answer` makes of its body, and keeps every request as it came.
    pub struct Fake {
        pub url: String,
        pub got: Arc<Mutex<Vec<String>>>,
    }

    impl Fake {
        pub fn new(answer: impl Fn(&serde_json::Value) -> (u16, String) + Send + 'static) -> Self {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}/api/embeddings", listener.local_addr().unwrap());
            let got: Arc<Mutex<Vec<String>>> = Arc::default();
            let seen = got.clone();
            std::thread::spawn(move || {
                for mut stream in listener.incoming().flatten() {
                    let mut raw = Vec::new();
                    let mut piece = [0u8; 4096];
                    let body_at = loop {
                        let n = stream.read(&mut piece).unwrap_or(0);
                        raw.extend_from_slice(&piece[..n]);
                        let Some(end) = raw.windows(4).position(|w| w == b"\r\n\r\n") else {
                            if n == 0 {
                                break raw.len();
                            }
                            continue;
                        };
                        let head = String::from_utf8_lossy(&raw[..end]).to_lowercase();
                        let len: usize = head
                            .lines()
                            .find_map(|l| l.strip_prefix("content-length: ")?.parse().ok())
                            .unwrap_or(0);
                        if n == 0 || raw.len() >= end + 4 + len {
                            break end + 4;
                        }
                    };
                    let body = serde_json::from_slice(&raw[body_at..]).unwrap_or_default();
                    seen.lock()
                        .unwrap()
                        .push(String::from_utf8_lossy(&raw).into_owned());
                    let (status, text) = answer(&body);
                    let _ = write!(
                        stream,
                        "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}",
                        text.len()
                    );
                }
            });
            Fake { url, got }
        }

        pub fn service(&self) -> Service {
            Service::Backend {
                url: self.url.clone(),
                token: "tok-5f3a".into(),
                model: "embed-1".into(),
            }
        }

        /// The texts of each request.
        pub fn inputs(&self) -> Vec<Vec<String>> {
            let got = self.got.lock().unwrap();
            got.iter()
                .map(|r| {
                    let body = r.split_once("\r\n\r\n").unwrap().1;
                    let body: serde_json::Value = serde_json::from_str(body).unwrap();
                    serde_json::from_value(body["input"].clone()).unwrap()
                })
                .collect()
        }
    }

    fn ask(service: &Service, texts: &[&str]) -> Result<Vec<Vec<f32>>, String> {
        let texts = texts.iter().map(|t| t.to_string()).collect();
        tauri::async_runtime::block_on(embed(service, texts, "passage"))
    }

    #[test]
    fn asks_the_service_as_the_window_did() {
        let fake = Fake::new(|_| (200, r#"{"embeddings":[[1,2],[3,4]],"model":"x"}"#.into()));
        let got = ask(&fake.service(), &["a", "b"]).unwrap();
        assert_eq!(got, [[1.0, 2.0], [3.0, 4.0]]);
        let request = fake.got.lock().unwrap()[0].clone();
        let (head, body) = request.split_once("\r\n\r\n").unwrap();
        let head = head.to_lowercase();
        assert!(head.starts_with("post /api/embeddings "));
        assert!(head.contains("authorization: bearer tok-5f3a"));
        assert!(head.contains("content-type: application/json"));
        let body: serde_json::Value = serde_json::from_str(body).unwrap();
        assert_eq!(
            body,
            serde_json::json!({ "input": ["a", "b"], "model": "embed-1", "inputType": "passage" })
        );
    }

    #[test]
    fn reads_both_formats_and_only_whole_answers() {
        let ok = |a: &str, n| read_answer(a.as_bytes(), n);
        assert_eq!(ok(r#"{"embeddings":[[1,2]]}"#, 1).unwrap(), [[1.0, 2.0]]);
        assert_eq!(
            ok(r#"{"data":[{"embedding":[1,2],"index":0}]}"#, 1).unwrap(),
            [[1.0, 2.0]]
        );
        assert_eq!(
            ok(r#"{"embeddings":null,"data":[{"embedding":[3]}]}"#, 1).unwrap(),
            [[3.0]]
        );
        for (bad, n) in [
            ("{}", 1),
            ("not json", 1),
            (r#"{"embeddings":[]}"#, 1),
            (r#"{"embeddings":[[1,2]]}"#, 2),
            (r#"{"embeddings":[[1,2],[3,4]]}"#, 1),
            (r#"{"embeddings":[[]]}"#, 1),
            (r#"{"embeddings":[[1,2],[3]]}"#, 2),
            (r#"{"embeddings":[[1,null]]}"#, 1),
            (r#"{"embeddings":[[1e300]]}"#, 1),
        ] {
            assert_eq!(
                ok(bad, n).unwrap_err(),
                "Respuesta de embeddings con formato inesperado.",
                "{bad}"
            );
        }
    }

    #[test]
    fn a_failure_never_says_the_token_nor_the_text() {
        // The server repeats what it got: neither is passed on.
        let echo = Fake::new(|body| (503, format!("tok-5f3a {body}")));
        let refused = ask(&echo.service(), &["my text"]).unwrap_err();
        assert_eq!(
            refused,
            "El backend de embeddings respondió 503. Verifica que /api/embeddings esté disponible \
             o usa el proveedor \"mock\"."
        );
        let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/api/embeddings", free.local_addr().unwrap());
        drop(free);
        let service = |url: &str, token: &str| Service::Backend {
            url: url.into(),
            token: token.into(),
            model: "m".into(),
        };
        let gone = ask(&service(&url, "tok-5f3a"), &["my text"]).unwrap_err();
        let invalid = ask(&service(&url, "tok-5f3a\n"), &["my text"]).unwrap_err();
        for e in [gone, invalid] {
            assert!(!e.contains("tok-5f3a") && !e.contains("my text"), "{e}");
        }
    }

    #[test]
    fn text_only_goes_over_https_or_to_this_computer() {
        for ok in [
            "https://api.nyxs.dev/api/embeddings",
            "http://127.0.0.1:4100/api/embeddings",
            "http://localhost:4100/x",
        ] {
            assert!(allowed(ok).is_ok(), "{ok}");
        }
        for bad in [
            "http://api.nyxs.dev/x",
            "http://169.254.169.254/x",
            "ftp://h/x",
            "x",
        ] {
            assert!(allowed(bad).is_err(), "{bad}");
        }
    }

    /// The values are those the window's own version gave, so a `mock` index from before and its
    /// searches still match.
    #[test]
    fn the_mock_gives_the_same_vectors_as_before() {
        let counts = |text: &str| -> Vec<(usize, f32)> {
            mock(text)
                .into_iter()
                .enumerate()
                .filter(|(_, n)| *n > 0.0)
                .collect()
        };
        assert_eq!(counts(""), []);
        assert_eq!(counts("fn login() {}"), [(206, 1.0), (213, 1.0)]);
        assert_eq!(
            counts("Año_2026 İstanbul K x ΣΑΣ"),
            [22, 36, 60, 121, 165, 212].map(|i| (i, 1.0))
        );
        assert_eq!(counts(&"a".repeat(40)), [(179, 1.0)]);
        assert_eq!(
            counts("export const MAX_SIZE = 1; max_size max_size"),
            [(28, 1.0), (59, 3.0), (77, 1.0), (212, 1.0)]
        );
    }
}
