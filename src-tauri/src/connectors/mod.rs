//! The user's connectors (remote MCP servers such as Gmail or Linear) and their YouTube channel
//! (`youtube.rs`): their tokens, their sign-in and every request that carries one.
//!
//! The interface never reads a token or key once it's saved: it names a connector and what to
//! ask it, and gets the answer. Each secret is kept with the address it was given for and is
//! only sent there (`store.rs`), so when the interface names another address the request goes
//! with nothing of the user's in it.

mod address;
mod mcp;
mod net;
mod sign_in;
mod store;
#[cfg(test)]
mod tests;
mod tokens;
mod youtube;

use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;

use reqwest::header::{HeaderMap, ACCEPT};
use serde::Serialize;
use serde_json::Value;
use tauri::async_runtime::Mutex as AsyncMutex;
use tauri::{AppHandle, Emitter};

use crate::agent::CallbackPage;
use crate::error::CmdError;
use mcp::Server;
use sign_in::{Flow, SignIn};
pub use store::is_reserved;
use store::{Keychain, Private, Store, Tokens};
use youtube::YouTube;

/// The GitHub connector's server, whose token is also good for GitHub's own API.
const GITHUB_MCP: &str = "https://api.githubcopilot.com/mcp/";
const GITHUB_API: &str = "https://api.github.com";
const GITHUB_TIMEOUT: Duration = Duration::from_secs(60);
/// What the app asks GitHub: who the user is, and their repositories.
const GITHUB_PATHS: [&str; 4] = ["/user", "/user/repos", "/user/orgs", "/search/repositories"];

type OpenBrowser = dyn Fn(&str) -> Result<(), CmdError> + Send + Sync;

pub struct Connectors {
    store: Store,
    net: net::Net,
    next_id: AtomicI64,
    /// The session each server gave, by `Server::session_key`.
    sessions: Mutex<HashMap<String, String>>,
    /// One lock per connector, held while its tokens change.
    gates: Mutex<HashMap<String, Arc<AsyncMutex<()>>>>,
    flows: Mutex<HashMap<String, Flow>>,
    /// Told when a server says its tool list changed.
    on_tools_changed: Box<dyn Fn(&str) + Send + Sync>,
    open_browser: Box<OpenBrowser>,
    github_mcp: String,
    github_api: String,
    youtube: YouTube,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Runs what blocks (the keychain, waiting for the browser) off the async threads.
async fn on_pool<T, E>(work: impl FnOnce() -> Result<T, E> + Send + 'static) -> Result<T, E>
where
    T: Send + 'static,
    E: From<String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .unwrap_or_else(|e| Err(format!("The connector's task failed: {e}").into()))
}

impl Connectors {
    fn new(
        store: Store,
        on_tools_changed: Box<dyn Fn(&str) + Send + Sync>,
        open_browser: Box<OpenBrowser>,
    ) -> Result<Self, String> {
        Ok(Connectors {
            store,
            net: net::Net::new()?,
            next_id: AtomicI64::new(1),
            sessions: Mutex::default(),
            gates: Mutex::default(),
            flows: Mutex::default(),
            on_tools_changed,
            open_browser,
            github_mcp: GITHUB_MCP.into(),
            github_api: GITHUB_API.into(),
            youtube: YouTube::default(),
        })
    }

    fn next_id(&self) -> i64 {
        self.next_id.fetch_add(1, Ordering::Relaxed)
    }

    fn sessions(&self) -> MutexGuard<'_, HashMap<String, String>> {
        lock(&self.sessions)
    }

    fn flows(&self) -> MutexGuard<'_, HashMap<String, Flow>> {
        lock(&self.flows)
    }

    fn gate(&self, id: &str) -> Arc<AsyncMutex<()>> {
        lock(&self.gates).entry(id.to_string()).or_default().clone()
    }

    fn drop_sessions(&self, id: &str) {
        self.sessions().retain(|key, _| !mcp::session_of(key, id));
    }

    /// Forgets a connector's tokens and keys, once no renewal can save them again.
    async fn forget(&self, id: &str) -> Result<(), String> {
        let gate = self.gate(id);
        let _held = gate.lock().await;
        self.drop_sessions(id);
        let (store, id) = (self.store.clone(), id.to_string());
        on_pool(move || store.forget(&id)).await
    }

    /// Reads `path` of GitHub's API with the GitHub connector's token.
    async fn github(&self, id: &str, path: &str) -> Result<GithubAnswer, String> {
        let base = reqwest::Url::parse(&self.github_api).map_err(|e| e.to_string())?;
        let url = base.join(path).map_err(|e| e.to_string())?;
        if url.origin() != base.origin() || !GITHUB_PATHS.contains(&url.path()) {
            return Err(format!("Nyxs doesn't read {path} from GitHub"));
        }
        let mcp = self.github_mcp.as_str();
        let token = self
            .access_token(id, mcp)
            .await?
            .ok_or("GitHub isn't connected")?;
        let mut res = self.github_get(&url, &token).await?;
        if res.status().as_u16() == 401 {
            if let Some(renewed) = self.renew(id, mcp, &token).await? {
                res = self.github_get(&url, &renewed).await?;
            }
        }
        if !res.status().is_success() {
            return Err(format!("GitHub answered {}", res.status().as_u16()));
        }
        let next = res
            .headers()
            .get("link")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|l| l.contains("rel=\"next\""));
        let body = net::body(res).await.map_err(|e| e.to_string())?;
        let data = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
        Ok(GithubAnswer { data, next })
    }

    async fn github_get(
        &self,
        url: &reqwest::Url,
        token: &str,
    ) -> Result<reqwest::Response, String> {
        let mut headers = HeaderMap::new();
        net::bearer(&mut headers, token)?;
        self.net
            .strict
            .get(url.clone())
            .timeout(GITHUB_TIMEOUT)
            .header(ACCEPT, "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .headers(headers)
            .send()
            .await
            .map_err(|e| e.to_string())
    }
}

#[derive(Serialize)]
pub struct GithubAnswer {
    data: Value,
    /// There are more results than these.
    next: bool,
}

fn connectors(app: &AppHandle) -> Result<&'static Connectors, String> {
    static CONNECTORS: OnceLock<Result<Connectors, String>> = OnceLock::new();
    CONNECTORS
        .get_or_init(|| {
            let events = app.clone();
            Connectors::new(
                Store(Arc::new(Keychain(app.clone()))),
                // The same event the stdio host sends (`mcp_host.rs`).
                Box::new(move |id| {
                    let _ = events.emit("mcp-tools-changed", serde_json::json!({ "id": id }));
                }),
                Box::new(|url| crate::agent::agent_open_external(url.to_string())),
            )
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// Connects to a remote MCP server and returns its `initialize` result.
#[tauri::command]
pub async fn mcp_http_connect(
    app: AppHandle,
    server: Server,
    language: Option<String>,
    timeout_ms: u64,
) -> Result<Value, String> {
    let timeout = Duration::from_millis(timeout_ms);
    connectors(&app)?
        .mcp_connect(&server, language.as_deref(), timeout)
        .await
}

/// Sends one request to a remote MCP server and returns its result.
#[tauri::command]
pub async fn mcp_http_request(
    app: AppHandle,
    server: Server,
    method: String,
    params: Option<Value>,
    language: Option<String>,
    timeout_ms: u64,
) -> Result<Value, String> {
    let timeout = Duration::from_millis(timeout_ms);
    connectors(&app)?
        .mcp_request(&server, &method, params, language.as_deref(), timeout)
        .await
}

/// Opens the browser on a connector's sign-in page.
#[tauri::command]
pub async fn connector_sign_in_start(app: AppHandle, sign_in: SignIn) -> Result<(), CmdError> {
    connectors(&app)?.sign_in_start(sign_in).await
}

/// Waits for the browser to come back from `flow` and keeps the tokens as connector `id`'s.
#[tauri::command]
pub async fn connector_sign_in_finish(
    app: AppHandle,
    flow: String,
    id: String,
    wait_ms: u64,
    page: Option<CallbackPage>,
) -> Result<(), CmdError> {
    connectors(&app)?
        .sign_in_finish(&flow, &id, Duration::from_millis(wait_ms), page)
        .await
}

#[tauri::command]
pub fn connector_sign_in_cancel(app: AppHandle, flow: String) -> Result<(), String> {
    connectors(&app)?.sign_in_cancel(&flow);
    Ok(())
}

/// Whether connector `id` is signed in to `url`.
#[tauri::command(async)]
pub fn connector_signed_in(app: AppHandle, id: String, url: String) -> Result<bool, String> {
    Ok(connectors(&app)?.store.tokens_for(&id, &url)?.is_some())
}

/// Takes in the token an earlier version kept with the connector itself.
#[tauri::command(async)]
pub fn connector_adopt_token(
    app: AppHandle,
    id: String,
    url: String,
    token: String,
) -> Result<(), String> {
    connectors(&app)?.store.adopt_token(&id, &url, &token)
}

/// Keeps what the user typed for a connector that may be a key, for `target` only: its address,
/// or for a local server its command (`stdio_target`).
#[tauri::command(async)]
pub fn connector_save_private(
    app: AppHandle,
    id: String,
    target: String,
    headers: Option<BTreeMap<String, String>>,
    env: Option<BTreeMap<String, String>>,
    client_secret: Option<String>,
) -> Result<(), String> {
    connectors(&app)?.store.save_private(
        &id,
        &Private {
            target,
            headers: headers.unwrap_or_default(),
            env: env.unwrap_or_default(),
            client_secret,
        },
    )
}

/// The environment saved for the local server `id`, if it was typed for this command.
pub fn private_env(
    app: &AppHandle,
    id: &str,
    command: &str,
    args: &[String],
    cwd: Option<&str>,
) -> Result<BTreeMap<String, String>, String> {
    let target = stdio_target(command, args, cwd);
    let found = connectors(app)?.store.private_for(id, &target)?;
    Ok(found.map(|p| p.env).unwrap_or_default())
}

/// What a local server's environment is kept for; `stdioTarget` in `connectorSecrets.ts` writes
/// the same text.
fn stdio_target(command: &str, args: &[String], cwd: Option<&str>) -> String {
    let mut line = vec![command];
    line.extend(args.iter().map(String::as_str));
    serde_json::json!([line, cwd.unwrap_or_default()]).to_string()
}

/// Forgets a removed connector's tokens and keys.
#[tauri::command]
pub async fn connector_forget(app: AppHandle, id: String) -> Result<(), String> {
    connectors(&app)?.forget(&id).await
}

/// Keeps the secret of an OAuth client the user registered, for the connector at `url`.
#[tauri::command(async)]
pub fn connector_save_client_secret(
    app: AppHandle,
    account: String,
    secret: String,
    url: String,
) -> Result<(), String> {
    connectors(&app)?
        .store
        .save_client_secret(&account, &secret, &url)
}

#[tauri::command(async)]
pub fn connector_has_client_secret(app: AppHandle, account: String) -> Result<bool, String> {
    connectors(&app)?.store.has_client_secret(&account)
}

/// Reads GitHub's API with the GitHub connector's sign-in.
#[tauri::command]
pub async fn connector_github(
    app: AppHandle,
    id: String,
    path: String,
) -> Result<GithubAnswer, String> {
    connectors(&app)?.github(&id, &path).await
}

/// Whether the user's YouTube channel is connected.
#[tauri::command]
pub async fn youtube_connected(app: AppHandle) -> Result<bool, CmdError> {
    connectors(&app)?.youtube_connected().await
}

/// Whether the user let Nyxs read the channel's results.
#[tauri::command]
pub async fn youtube_can_read(app: AppHandle) -> Result<bool, CmdError> {
    connectors(&app)?.youtube_can_read().await
}

/// Signs in to YouTube with the user's own Google client; `connector_sign_in_cancel` calls it off.
#[tauri::command]
pub async fn youtube_connect(
    app: AppHandle,
    flow: String,
    client_id: String,
    client_secret: String,
    page: Option<CallbackPage>,
) -> Result<youtube::Channel, CmdError> {
    connectors(&app)?
        .youtube_connect(&flow, client_id, client_secret, page)
        .await
}

/// The channel videos go to; with `reading`, asked with the token that only looks.
#[tauri::command]
pub async fn youtube_channel(app: AppHandle, reading: bool) -> Result<youtube::Channel, CmdError> {
    connectors(&app)?.youtube_channel(reading).await
}

/// Makes sure the sign-in can upload now, renewing it if it's about to lapse.
#[tauri::command]
pub async fn youtube_ready(app: AppHandle) -> Result<(), CmdError> {
    connectors(&app)?.youtube_full_token().await.map(|_| ())
}

/// Reads YouTube's numbers with the token that only looks.
#[tauri::command]
pub async fn youtube_read(
    app: AppHandle,
    report: youtube::Report,
    params: BTreeMap<String, String>,
) -> Result<youtube::Answer, CmdError> {
    connectors(&app)?.youtube_read(report, &params).await
}

#[derive(Serialize)]
pub struct Disconnected {
    /// False when Google couldn't be told: the user can take the access back in their account.
    told: bool,
    /// False when what was read from YouTube couldn't all be deleted.
    forgotten: bool,
}

/// Forgets the sign-in here, deletes what was read with it and takes the access back at Google.
#[tauri::command]
pub async fn youtube_disconnect(app: AppHandle) -> Result<Disconnected, CmdError> {
    let c = connectors(&app)?;
    let token = c.youtube_forget().await?;
    let forgotten = crate::video::video_channel_forget_youtube().await.is_ok();
    let told = match token {
        Some(token) => c.youtube_revoke(&token).await,
        None => true,
    };
    Ok(Disconnected { told, forgotten })
}

/// The token to upload a video with (`video_publish_upload`).
pub async fn youtube_upload_token(app: &AppHandle) -> Result<String, CmdError> {
    connectors(app)?
        .youtube_full_token()
        .await
        .map_err(|e| match e.code {
            "signInExpired" | "notConnected" => CmdError::publish_sign_in(),
            _ => CmdError::publish_network(&e.message),
        })
}
