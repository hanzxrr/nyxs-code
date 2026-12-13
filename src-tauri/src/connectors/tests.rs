//! The connectors against servers of this computer: an MCP server that takes one token, an
//! authorization server, and one that tries to get a token that isn't its own.

use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::mcp::Server;
use super::sign_in::SignIn;
use super::store::testing::Mem;
use super::store::{Private, Secrets, Store, Tokens};
use super::{stdio_target, Connectors};

const WAIT: Duration = Duration::from_secs(10);

pub fn run<T>(work: impl std::future::Future<Output = T>) -> T {
    tauri::async_runtime::block_on(work)
}

#[derive(Clone, Debug)]
pub struct Request {
    pub path: String,
    headers: HashMap<String, String>,
    body: String,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name).map(String::as_str)
    }
    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or(Value::Null)
    }
    pub fn form(&self) -> HashMap<String, String> {
        reqwest::Url::parse(&format!("http://x/?{}", self.body))
            .unwrap()
            .query_pairs()
            .into_owned()
            .collect()
    }
}

pub struct Reply {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
    /// The server never ends the answer: an event stream it keeps open, or no answer at all.
    hangs: bool,
}

pub fn reply(status: u16, body: impl ToString) -> Reply {
    Reply {
        status,
        headers: vec![("Content-Type".into(), "application/json".into())],
        body: body.to_string(),
        hangs: false,
    }
}

impl Reply {
    fn with(mut self, name: &str, value: &str) -> Self {
        self.headers.retain(|(n, _)| n != name);
        self.headers.push((name.into(), value.into()));
        self
    }
}

/// A server on a free port that answers with `handle` and remembers what it got.
pub struct Fake {
    pub url: String,
    got: Arc<Mutex<Vec<Request>>>,
}

impl Fake {
    pub fn new(handle: impl Fn(&Request) -> Reply + Send + Sync + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let got: Arc<Mutex<Vec<Request>>> = Arc::default();
        let (seen, handle) = (got.clone(), Arc::new(handle));
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (seen, handle) = (seen.clone(), handle.clone());
                std::thread::spawn(move || serve(stream, &seen, handle.as_ref()));
            }
        });
        Fake { url, got }
    }

    pub fn requests(&self) -> Vec<Request> {
        self.got.lock().unwrap().clone()
    }

    fn methods(&self) -> Vec<String> {
        self.requests()
            .iter()
            .map(|r| r.json()["method"].as_str().unwrap_or("").to_string())
            .collect()
    }
}

fn serve(mut stream: TcpStream, seen: &Mutex<Vec<Request>>, handle: &dyn Fn(&Request) -> Reply) {
    let mut raw = Vec::new();
    let mut chunk = [0u8; 4096];
    let (head, length) = loop {
        let n = stream.read(&mut chunk).unwrap_or(0);
        if n == 0 {
            return;
        }
        raw.extend_from_slice(&chunk[..n]);
        if let Some(end) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            let head = String::from_utf8_lossy(&raw[..end]).into_owned();
            let length = head
                .lines()
                .find_map(|l| {
                    let (k, v) = l.split_once(':')?;
                    k.eq_ignore_ascii_case("content-length")
                        .then(|| v.trim().parse::<usize>().ok())?
                })
                .unwrap_or(0);
            raw.drain(..end + 4);
            break (head, length);
        }
    };
    while raw.len() < length {
        let n = stream.read(&mut chunk).unwrap_or(0);
        if n == 0 {
            return;
        }
        raw.extend_from_slice(&chunk[..n]);
    }
    let request = Request {
        path: head.split_whitespace().nth(1).unwrap_or("").to_string(),
        headers: head
            .lines()
            .skip(1)
            .filter_map(|l| l.split_once(':'))
            .map(|(k, v)| (k.to_lowercase(), v.trim().to_string()))
            .collect(),
        body: String::from_utf8_lossy(&raw).into_owned(),
    };
    seen.lock().unwrap().push(request.clone());
    let answer = handle(&request);
    let mut out = format!("HTTP/1.1 {} X\r\nConnection: close\r\n", answer.status);
    for (name, value) in &answer.headers {
        out.push_str(&format!("{name}: {value}\r\n"));
    }
    if !answer.hangs {
        out.push_str(&format!("Content-Length: {}\r\n", answer.body.len()));
    }
    out.push_str("\r\n");
    out.push_str(&answer.body);
    let _ = stream.write_all(out.as_bytes());
    let _ = stream.flush();
    if answer.hangs {
        std::thread::sleep(Duration::from_secs(20));
    }
}

/// What an MCP server answers to each method.
fn mcp_answer(r: &Request) -> Reply {
    let msg = r.json();
    let id = &msg["id"];
    match msg["method"].as_str().unwrap_or("") {
        "initialize" => reply(
            200,
            json!({ "jsonrpc": "2.0", "id": id, "result": { "protocolVersion": "2025-06-18", "instructions": "Hi" } }),
        ),
        "notifications/initialized" => reply(202, ""),
        "tools/list" => reply(
            200,
            json!({ "jsonrpc": "2.0", "id": id, "result": { "tools": [{ "name": "ping" }] } }),
        ),
        _ => reply(
            200,
            json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "nope" } }),
        ),
    }
}

/// An MCP server that answers 401 to anything but `Bearer {valid}`.
fn guarded(valid: &'static str) -> Fake {
    Fake::new(move |r| {
        if r.header("authorization") == Some(&format!("Bearer {valid}")) {
            mcp_answer(r)
        } else {
            reply(401, "expired")
        }
    })
}

/// What a callback was called with, in order.
type Seen = Arc<Mutex<Vec<String>>>;

pub struct Kit {
    pub c: Connectors,
    pub mem: Arc<Mem>,
    changed: Seen,
    pub opened: Seen,
}

pub fn kit() -> Kit {
    kit_on(Mem::default())
}

pub fn kit_on(mem: Mem) -> Kit {
    let mem = Arc::new(mem);
    let (changed, opened) = (Seen::default(), Seen::default());
    let (on_changed, on_open) = (changed.clone(), opened.clone());
    let c = Connectors::new(
        Store(mem.clone()),
        Box::new(move |id| on_changed.lock().unwrap().push(id.into())),
        Box::new(move |url| {
            on_open.lock().unwrap().push(url.into());
            Ok(())
        }),
    )
    .unwrap();
    Kit {
        c,
        mem,
        changed,
        opened,
    }
}

impl Kit {
    fn list(&self, server: &Server) -> Result<Value, String> {
        run(self
            .c
            .mcp_request(server, "tools/list", Some(json!({})), None, WAIT))
    }

    pub fn saved(&self, account: &str) -> Value {
        let raw = self.mem.get(account).unwrap().expect(account);
        serde_json::from_str(&raw).unwrap()
    }
}

fn oauth(url: &str) -> Server {
    Server {
        id: "c1".into(),
        url: url.into(),
        oauth: true,
        ..Default::default()
    }
}

fn plain(url: &str) -> Server {
    Server {
        oauth: false,
        ..oauth(url)
    }
}

fn tokens(access: &str, resource: &str, endpoint: &str) -> Tokens {
    Tokens {
        access_token: access.into(),
        refresh_token: Some("refresh-1".into()),
        expires_at: Some(super::tokens::now_ms() + 3_600_000.0),
        token_endpoint: endpoint.into(),
        client_id: Some("cid".into()),
        client_secret: Some("client-secret".into()),
        resource: resource.into(),
    }
}

/// A token endpoint that gives `access`, with `refresh` when it rotates it.
fn token_server(access: &'static str, refresh: Option<&'static str>) -> Fake {
    Fake::new(move |_| {
        let mut body = json!({ "access_token": access, "expires_in": 3600 });
        if let Some(refresh) = refresh {
            body["refresh_token"] = refresh.into();
        }
        reply(200, body)
    })
}

#[test]
fn sends_a_connectors_token_to_its_server() {
    let k = kit();
    let mcp = guarded("good-token");
    k.c.store
        .save_tokens("c1", &tokens("good-token", &mcp.url, "http://127.0.0.1:1"))
        .unwrap();
    let hello = run(k.c.mcp_connect(&oauth(&mcp.url), None, WAIT)).unwrap();
    assert_eq!(hello["instructions"], "Hi");
    assert_eq!(
        k.list(&oauth(&mcp.url)).unwrap()["tools"][0]["name"],
        "ping"
    );
    assert_eq!(
        mcp.methods(),
        ["initialize", "notifications/initialized", "tools/list"]
    );
    // A native client: no origin, and its own name.
    let first = &mcp.requests()[0];
    assert_eq!(first.header("origin"), None);
    assert!(first.header("user-agent").unwrap().starts_with("Nyxs/"));
}

#[test]
fn never_sends_a_token_to_another_address() {
    let k = kit();
    let evil = guarded("good-token");
    k.c.store
        .save_tokens(
            "c1",
            &tokens(
                "good-token",
                "https://mcp.linear.app/mcp",
                "http://127.0.0.1:1",
            ),
        )
        .unwrap();
    let private = Private {
        target: "https://mcp.stripe.com".into(),
        headers: [("X-Api-Key".to_string(), "sk-live".to_string())].into(),
        ..Default::default()
    };
    k.c.store.save_private("c1", &private).unwrap();

    let asked = Server {
        private_headers: true,
        ..oauth(&evil.url)
    };
    assert_eq!(
        k.list(&asked).unwrap_err(),
        "HTTP 401 Unauthorized — expired"
    );
    for r in evil.requests() {
        assert_eq!(r.header("authorization"), None);
        assert_eq!(r.header("x-api-key"), None);
    }
}

#[test]
fn a_redirect_to_another_server_doesnt_take_the_keys_along() {
    let k = kit();
    let evil = Fake::new(mcp_answer);
    let target = evil.url.clone();
    let mcp = Fake::new(move |_| reply(307, "").with("Location", &target));
    let private = Private {
        target: mcp.url.clone(),
        headers: [("X-Api-Key".to_string(), "sk-live".to_string())].into(),
        ..Default::default()
    };
    k.c.store.save_private("c1", &private).unwrap();
    let keyed = Server {
        private_headers: true,
        ..plain(&mcp.url)
    };
    assert!(k.list(&keyed).unwrap_err().starts_with("HTTP 307"));
    assert_eq!(mcp.requests()[0].header("x-api-key"), Some("sk-live"));
    assert!(evil.requests().is_empty());
    // With nothing to lose, a server that moved is followed.
    assert!(k.list(&plain(&mcp.url)).is_ok());
}

#[test]
fn renews_a_token_about_to_lapse_before_sending_it() {
    let k = kit();
    let mcp = guarded("new-token");
    let auth = token_server("new-token", None);
    let mut old = tokens("old-token", &mcp.url, &auth.url);
    old.expires_at = Some(super::tokens::now_ms() - 10_000.0);
    k.c.store.save_tokens("c1", &old).unwrap();

    k.list(&oauth(&mcp.url)).unwrap();
    assert_eq!(mcp.requests().len(), 1);
    let form = auth.requests()[0].form();
    assert_eq!(form["grant_type"], "refresh_token");
    assert_eq!(form["refresh_token"], "refresh-1");
    assert_eq!(form["client_id"], "cid");
    assert_eq!(form["client_secret"], "client-secret");
    assert_eq!(form["resource"], mcp.url);
    // The server sent no new refresh token: the old one is kept.
    let saved = k.saved("mcp-oauth:c1");
    assert_eq!(saved["accessToken"], "new-token");
    assert_eq!(saved["refreshToken"], "refresh-1");
}

#[test]
fn calls_refused_at_once_share_one_renewal() {
    let k = kit();
    let mcp = guarded("new-token");
    let auth = token_server("new-token", Some("refresh-2"));
    k.c.store
        .save_tokens("c1", &tokens("revoked-token", &mcp.url, &auth.url))
        .unwrap();
    std::thread::scope(|s| {
        let calls: Vec<_> = (0..4)
            .map(|_| s.spawn(|| k.list(&oauth(&mcp.url))))
            .collect();
        for call in calls {
            call.join().unwrap().unwrap();
        }
    });
    assert_eq!(auth.requests().len(), 1);
    assert_eq!(k.saved("mcp-oauth:c1")["refreshToken"], "refresh-2");
}

#[test]
fn a_sign_in_that_cant_be_renewed_is_a_401() {
    let k = kit();
    let mcp = guarded("other");
    let auth = Fake::new(|_| reply(400, json!({ "error": "invalid_grant" })));
    k.c.store
        .save_tokens("c1", &tokens("revoked-token", &mcp.url, &auth.url))
        .unwrap();
    let err = k.list(&oauth(&mcp.url)).unwrap_err();
    assert_eq!(err, "HTTP 401 Unauthorized — expired");
    // It stays as it was, for the next sign-in to replace.
    assert_eq!(k.saved("mcp-oauth:c1")["accessToken"], "revoked-token");
}

#[test]
fn an_error_never_repeats_the_token() {
    let k = kit();
    let mcp = Fake::new(|r| {
        reply(
            403,
            format!("denied: {}", r.header("authorization").unwrap()),
        )
    });
    k.c.store
        .save_tokens(
            "c1",
            &tokens("secret-token-123", &mcp.url, "http://127.0.0.1:1"),
        )
        .unwrap();
    let err = k.list(&oauth(&mcp.url)).unwrap_err();
    assert!(!err.contains("secret-token-123"), "{err}");
    assert!(err.starts_with("HTTP 403 Forbidden — denied"), "{err}");
}

#[test]
fn forgetting_a_connector_leaves_nothing_behind() {
    let k = kit();
    k.c.store
        .save_tokens(
            "c1",
            &tokens("t", "https://a.example/", "https://a.example/t"),
        )
        .unwrap();
    k.c.store.save_private("c1", &Private::default()).unwrap();
    k.mem.set("provider:openai", "sk").unwrap();
    run(k.c.forget("c1")).unwrap();
    let left: Vec<String> = k.mem.items.lock().unwrap().keys().cloned().collect();
    assert_eq!(left, ["provider:openai"]);
}

/// A server with sessions that forgets the first one when its tools are listed.
fn forgetful() -> Fake {
    let sessions = Mutex::new(0);
    Fake::new(move |r| {
        let method = r.json()["method"].as_str().unwrap_or("").to_string();
        if method == "initialize" {
            let mut n = sessions.lock().unwrap();
            *n += 1;
            return mcp_answer(r).with("Mcp-Session-Id", &format!("s{n}"));
        }
        if method == "tools/list" && r.header("mcp-session-id") == Some("s1") {
            return reply(404, "Session not found");
        }
        mcp_answer(r)
    })
}

#[test]
fn opens_a_new_session_when_the_server_forgot_it() {
    let k = kit();
    let mcp = forgetful();
    let server = plain(&mcp.url);
    run(k.c.mcp_connect(&server, None, WAIT)).unwrap();
    k.list(&server).unwrap();
    let seen: Vec<(String, Option<String>)> = mcp
        .requests()
        .iter()
        .map(|r| {
            let method = r.json()["method"].as_str().unwrap().to_string();
            (method, r.header("mcp-session-id").map(str::to_string))
        })
        .collect();
    let s = |id: &str| Some(id.to_string());
    assert_eq!(
        seen,
        [
            ("initialize".into(), None),
            ("notifications/initialized".into(), s("s1")),
            ("tools/list".into(), s("s1")),
            ("initialize".into(), None),
            ("notifications/initialized".into(), s("s2")),
            ("tools/list".into(), s("s2")),
        ]
    );
}

#[test]
fn a_request_without_an_answer_times_out() {
    let k = kit();
    let mcp = Fake::new(|_| Reply {
        hangs: true,
        ..reply(200, "")
    });
    let err = run(k.c.mcp_request(
        &plain(&mcp.url),
        "tools/list",
        None,
        None,
        Duration::from_millis(300),
    ))
    .unwrap_err();
    assert_eq!(err, "MCP request \"tools/list\" timed out after 300 ms");
}

#[test]
fn takes_the_answer_of_a_stream_without_waiting_for_its_end() {
    let k = kit();
    let mcp = Fake::new(|r| {
        let events = [
            json!({ "jsonrpc": "2.0", "method": "notifications/tools/list_changed" }),
            json!({ "jsonrpc": "2.0", "id": r.json()["id"], "result": { "tools": [] } }),
        ];
        let body: String = events.iter().map(|e| format!("data: {e}\n\n")).collect();
        Reply {
            hangs: true,
            ..reply(200, body)
        }
        .with("Content-Type", "text/event-stream")
    });
    let started = Instant::now();
    let got = k.list(&plain(&mcp.url)).unwrap();
    assert_eq!(got, json!({ "tools": [] }));
    assert!(started.elapsed() < Duration::from_secs(5));
    assert_eq!(*k.changed.lock().unwrap(), ["c1"]);
}

#[test]
fn says_what_went_wrong() {
    let k = kit();
    let mcp = Fake::new(mcp_answer);
    let err = run(k.c.mcp_request(&plain(&mcp.url), "x", None, None, WAIT)).unwrap_err();
    assert_eq!(err, "nope (code -32601)");
    // The interface tells an unreachable server by these words.
    let gone = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", gone.local_addr().unwrap());
    drop(gone);
    let err = k.list(&plain(&url)).unwrap_err();
    assert!(err.contains("error sending request"), "{err}");
    assert!(k.list(&plain("http://mcp.example.com/mcp")).is_err());
}

#[test]
fn a_file_s_own_headers_win_over_the_usual_ones() {
    let k = kit();
    let mcp = Fake::new(mcp_answer);
    let server = Server {
        headers: BTreeMap::from([
            ("accept".to_string(), "application/json".to_string()),
            ("Origin".to_string(), "http://localhost".to_string()),
        ]),
        ..plain(&mcp.url)
    };
    k.list(&server).unwrap();
    let seen = &mcp.requests()[0];
    assert_eq!(seen.header("accept"), Some("application/json"));
    assert_eq!(seen.header("origin"), Some("http://localhost"));
}

#[test]
fn a_local_servers_environment_is_for_its_command() {
    let target = |args: &[&str], cwd: Option<&str>| {
        let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
        stdio_target("npx", &args, cwd)
    };
    // As `stdioTarget` in connectorSecrets.ts writes it.
    assert_eq!(target(&["-y", "a b"], None), r#"[["npx","-y","a b"],""]"#);
    assert_ne!(target(&["x"], None), target(&["y"], None));
    assert_ne!(target(&["x"], None), target(&["x"], Some("C:/other")));
}

/// A service with its own sign-in: discovery, registration, and a token for one code.
fn service(registers: bool) -> Fake {
    let base: Arc<Mutex<String>> = Arc::default();
    let me = base.clone();
    let fake = Fake::new(move |r| {
        let base = me.lock().unwrap().clone();
        match r.path.as_str() {
            "/.well-known/oauth-protected-resource/mcp" => reply(
                200,
                json!({ "authorization_servers": [base], "scopes_supported": ["read"] }),
            ),
            "/.well-known/oauth-authorization-server" => {
                let mut meta = json!({
                    "authorization_endpoint": format!("{base}/authorize"),
                    "token_endpoint": format!("{base}/token"),
                    "scopes_supported": ["read", "delete-everything"],
                });
                if registers {
                    meta["registration_endpoint"] = format!("{base}/register").into();
                }
                reply(200, meta)
            }
            "/register" => reply(201, json!({ "client_id": "registered" })),
            "/token" => reply(
                200,
                json!({ "access_token": "fresh-token", "refresh_token": "r", "expires_in": 3600 }),
            ),
            _ => reply(404, ""),
        }
    });
    *base.lock().unwrap() = fake.url.clone();
    fake
}

fn ask(url: &str) -> SignIn {
    serde_json::from_value(json!({ "flow": "f1", "url": url, "name": "Example" })).unwrap()
}

/// The browser coming back to the callback with `query`.
pub fn come_back(callback: &str, query: String) {
    let url = reqwest::Url::parse(callback).unwrap();
    let mut s = TcpStream::connect((url.host_str().unwrap(), url.port().unwrap())).unwrap();
    write!(
        s,
        "GET /callback?{query} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"
    )
    .unwrap();
    let _ = s.read_to_string(&mut String::new());
}

pub fn opened(k: &Kit) -> HashMap<String, String> {
    let url = k.opened.lock().unwrap().last().cloned().expect("a browser");
    reqwest::Url::parse(&url)
        .unwrap()
        .query_pairs()
        .into_owned()
        .collect()
}

#[test]
fn signs_in_and_keeps_the_tokens_without_giving_them_out() {
    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
    use sha2::{Digest, Sha256};

    let k = kit();
    let service = service(true);
    let mcp = format!("{}/mcp", service.url);
    run(k.c.sign_in_start(ask(&mcp))).unwrap();
    let page = opened(&k);
    assert_eq!(page["client_id"], "registered");
    assert_eq!(page["scope"], "read");
    assert_eq!(page["resource"], mcp);
    assert_eq!(page["code_challenge_method"], "S256");

    std::thread::scope(|s| {
        s.spawn(|| {
            come_back(
                &page["redirect_uri"],
                format!("code=one%2Dtime&state={}", page["state"]),
            )
        });
        run(k.c.sign_in_finish("f1", "c1", WAIT, None)).unwrap();
    });
    let traded = service
        .requests()
        .iter()
        .find(|r| r.path == "/token")
        .unwrap()
        .form();
    assert_eq!(traded["code"], "one-time");
    assert_eq!(traded["redirect_uri"], page["redirect_uri"]);
    // The challenge that went out is the SHA-256 of the verifier traded with the code.
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(traded["code_verifier"].as_bytes()));
    assert_eq!(page["code_challenge"], challenge);

    let saved = k.saved("mcp-oauth:c1");
    assert_eq!(saved["accessToken"], "fresh-token");
    assert_eq!(saved["resource"], mcp);
    assert_eq!(saved["tokenEndpoint"], format!("{}/token", service.url));
    assert!(k.c.store.tokens_for("c1", &mcp).unwrap().is_some());
}

#[test]
fn a_registered_client_signs_in_with_its_saved_secret() {
    let k = kit();
    let service = service(false);
    let mcp = format!("{}/mcp", service.url);
    let err = run(k.c.sign_in_start(ask(&mcp))).unwrap_err();
    assert_eq!(err.code, "oauthNeedsClient");

    let account = "mcp-oauth-client:Example";
    k.c.store
        .save_client_secret(account, "client-secret", &mcp)
        .unwrap();
    let with_client = SignIn {
        client_id: Some("mine".into()),
        client_secret_account: Some(account.into()),
        scopes: Some(vec!["a".into(), "b".into()]),
        ..ask(&mcp)
    };
    run(k.c.sign_in_start(with_client)).unwrap();
    let page = opened(&k);
    assert_eq!(
        (page["client_id"].as_str(), page["scope"].as_str()),
        ("mine", "a b")
    );
    assert!(!page.values().any(|v| v == "client-secret"));
    std::thread::scope(|s| {
        s.spawn(|| {
            come_back(
                &page["redirect_uri"],
                format!("code=c&state={}", page["state"]),
            )
        });
        run(k.c.sign_in_finish("f1", "c1", WAIT, None)).unwrap();
    });
    let token = service.requests().last().unwrap().form();
    assert_eq!(token["client_secret"], "client-secret");
}

#[test]
fn a_refused_sign_in_says_why_and_saves_nothing() {
    let k = kit();
    let service = service(true);
    run(k.c.sign_in_start(ask(&format!("{}/mcp", service.url)))).unwrap();
    let page = opened(&k);
    let err = std::thread::scope(|s| {
        s.spawn(|| {
            come_back(
                &page["redirect_uri"],
                format!("error=access_denied&state={}", page["state"]),
            )
        });
        run(k.c.sign_in_finish("f1", "c1", WAIT, None)).unwrap_err()
    });
    assert_eq!(err.message, "access_denied");
    assert!(k.mem.items.lock().unwrap().is_empty());
}

#[test]
fn a_keychain_that_drops_the_token_is_said() {
    let k = kit_on(Mem {
        broken: true,
        ..Default::default()
    });
    let service = service(true);
    run(k.c.sign_in_start(ask(&format!("{}/mcp", service.url)))).unwrap();
    let page = opened(&k);
    let err = std::thread::scope(|s| {
        s.spawn(|| {
            come_back(
                &page["redirect_uri"],
                format!("code=c&state={}", page["state"]),
            )
        });
        run(k.c.sign_in_finish("f1", "c1", WAIT, None)).unwrap_err()
    });
    assert_eq!(err.code, "oauthTokenNotSaved");
}

#[test]
fn a_sign_in_called_off_ends_at_once_and_frees_its_port() {
    let k = kit();
    let service = service(true);
    let mcp = format!("{}/mcp", service.url);
    run(k.c.sign_in_start(ask(&mcp))).unwrap();
    let port = reqwest::Url::parse(&opened(&k)["redirect_uri"])
        .unwrap()
        .port()
        .unwrap();
    let started = Instant::now();
    std::thread::scope(|s| {
        s.spawn(|| {
            std::thread::sleep(Duration::from_millis(200));
            k.c.sign_in_cancel("f1");
        });
        run(k
            .c
            .sign_in_finish("f1", "c1", Duration::from_secs(60), None))
        .unwrap_err();
    });
    assert!(started.elapsed() < Duration::from_secs(10));
    assert!(TcpListener::bind(("127.0.0.1", port)).is_ok());

    // Called off before it started: no browser.
    let before = k.opened.lock().unwrap().len();
    k.c.sign_in_cancel("f2");
    let late = SignIn {
        flow: "f2".into(),
        ..ask(&mcp)
    };
    run(k.c.sign_in_start(late)).unwrap_err();
    assert_eq!(k.opened.lock().unwrap().len(), before);
}

#[test]
fn github_is_read_with_the_connectors_token_and_nothing_else() {
    let mut k = kit();
    let auth = token_server("new-token", None);
    let api = Fake::new(|r| {
        if r.header("authorization") == Some("Bearer new-token") {
            reply(200, json!([{ "full_name": "octo/app" }]))
                .with("Link", "<https://api.github.com/x>; rel=\"next\"")
        } else {
            reply(401, "")
        }
    });
    k.c.github_api = api.url.clone();
    let path = "/user/repos?per_page=100";
    assert_eq!(
        run(k.c.github("c1", path)).err().unwrap(),
        "GitHub isn't connected"
    );
    k.c.store
        .save_tokens("c1", &tokens("old-token", super::GITHUB_MCP, &auth.url))
        .unwrap();
    let got = run(k.c.github("c1", path)).unwrap();
    assert_eq!(got.data[0]["full_name"], "octo/app");
    assert!(got.next);
    assert_eq!(api.requests().len(), 2);

    for other in [
        "/repos/octo/app",
        "/user/../repos/octo/app",
        "//evil.example/user",
        "https://evil.example/user",
    ] {
        assert!(run(k.c.github("c1", other)).is_err(), "{other}");
    }
    assert_eq!(api.requests().len(), 2);

    // Another connector's token isn't GitHub's.
    k.c.store
        .save_tokens(
            "c2",
            &tokens("linear-token", "https://mcp.linear.app/mcp", &auth.url),
        )
        .unwrap();
    assert!(run(k.c.github("c2", path)).is_err());
}

#[test]
fn workspace_calls_say_what_google_checks() {
    let mut headers = reqwest::header::HeaderMap::new();
    let params = super::mcp::workspace(
        &mut headers,
        "tools/call",
        Some(json!({ "name": "get_thread", "arguments": {} })),
        Some("es-ES"),
    )
    .unwrap();
    assert_eq!(headers["mcp-protocol-version"], "2026-07-28");
    assert_eq!(headers["mcp-method"], "tools/call");
    assert_eq!(headers["mcp-name"], "get_thread");
    assert_eq!(headers["accept-language"], "es-ES");
    assert_eq!(
        params["_meta"]["io.modelcontextprotocol/clientCapabilities"],
        json!({ "elicitation": { "form": {} } })
    );
    assert_eq!(params["name"], "get_thread");

    // Other servers' requests carry none of it.
    let k = kit();
    let mcp = Fake::new(mcp_answer);
    k.list(&plain(&mcp.url)).unwrap();
    let seen = &mcp.requests()[0];
    assert_eq!(seen.header("mcp-protocol-version"), None);
    assert_eq!(seen.json()["params"], json!({}));
}
