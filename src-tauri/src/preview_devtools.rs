//! The built-in browser's DevTools tools that reach past the page's own bridge (WebView2 only):
//! `profile`, a CPU profile of the page or of one of its frames, and `eval` and `console_logs`
//! inside an embedded page of another origin (`frame`).
//!
//! A frame of another site runs in a process of its own, which the page's DevTools session
//! doesn't see. Nyxs asks the browser to attach to each one (`Target.setAutoAttach` with
//! `flatten`, again in every frame it attaches, for the frames inside it) and talks to it as a
//! session of its own (`CallDevToolsProtocolMethodForSession`). It only does so the first time
//! one of these tools asks; attaching runs no code in the page.
//!
//! Two kinds of page carry frames. A website's tab has a webview of its own: its frames are all
//! the sessions under it. A local page (the project's dev server) is an iframe of the app's own
//! webview, at its preview site (`http://nyxspreview.localhost:<port>`): its session is the one
//! at that address, and its frames the sessions under that one, never the app's other iframes.
//!
//! The frame's console comes from the `Console` domain, as the page's does (see preview_cdp.rs),
//! with the messages it logged before as well. `eval` runs with `Runtime.evaluate`, which needs
//! no `Runtime.enable`. The profile is the `Profiler` domain's, summed up by preview_profile.rs;
//! while it records, the page's frames are timed with requestAnimationFrame.

// The session tree is plain logic, tested on every OS, but only WebView2 fills it.
#![cfg_attr(not(windows), allow(dead_code))]

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};

/// Where the DevTools protocol isn't (WebKit on macOS and Linux), these tools say so.
#[cfg(not(windows))]
const UNAVAILABLE: &str = "This needs the DevTools protocol of WebView2, which Nyxs has only on Windows: on macOS and Linux the built-in browser can't record a profile or reach into an embedded page of another origin.";

/// A frame of another site the browser attached to.
#[derive(Clone, Debug, Default, PartialEq)]
struct Session {
    id: String,
    /// The session it is in; empty for one in the webview's page.
    parent: String,
    url: String,
    console_on: bool,
    console: VecDeque<Value>,
}

#[derive(Default)]
struct Tree {
    sessions: Vec<Session>,
    /// Whether the events are listened to and the page's session asked to attach.
    watched: bool,
    /// Per origin of a frame in the page's own process, the last of the page's console
    /// messages (`seq`) its `console_logs` cleared.
    cleared: HashMap<String, u64>,
}

/// As many console messages per frame as the page's bridge keeps.
const MAX_CONSOLE: usize = 500;
const MAX_CONSOLE_CHARS: usize = 2000;

static TREES: Mutex<Option<HashMap<String, Tree>>> = Mutex::new(None);

fn with_tree<R>(label: &str, f: impl FnOnce(&mut Tree) -> R) -> R {
    let mut all = TREES.lock().unwrap_or_else(|e| e.into_inner());
    f(all
        .get_or_insert_with(HashMap::new)
        .entry(label.to_string())
        .or_default())
}

/// Forgets a closed webview's frames.
pub fn forget(label: &str) {
    if let Some(all) = TREES.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        all.remove(label);
    }
}

/// `Target.attachedToTarget` from the session `parent`: a frame is kept (its id returned, to
/// attach to the frames inside it); workers and the rest are left alone.
fn on_attached(tree: &mut Tree, parent: &str, params: &Value) -> Option<String> {
    let info = &params["targetInfo"];
    if info["type"].as_str() != Some("iframe") {
        return None;
    }
    let id = params["sessionId"].as_str()?.to_string();
    tree.sessions.retain(|s| s.id != id);
    tree.sessions.push(Session {
        id: id.clone(),
        parent: parent.to_string(),
        url: info["url"].as_str().unwrap_or("").to_string(),
        ..Default::default()
    });
    Some(id)
}

/// `Target.detachedFromTarget`: the frame went (closed, or navigated to another site), and the
/// frames inside it with it.
fn on_detached(tree: &mut Tree, params: &Value) {
    let Some(id) = params["sessionId"].as_str() else {
        return;
    };
    let mut gone = vec![id.to_string()];
    while let Some(g) = gone.pop() {
        tree.sessions.retain(|s| {
            if s.parent == g {
                gone.push(s.id.clone());
            }
            s.id != g
        });
    }
}

/// One `Console.messageAdded` of a frame: its own `console.*` calls, its uncaught errors and the
/// requests it failed.
fn on_console(tree: &mut Tree, session: &str, params: &Value) {
    let Some(s) = tree.sessions.iter_mut().find(|s| s.id == session) else {
        return;
    };
    let msg = &params["message"];
    let level = match (msg["source"].as_str(), msg["level"].as_str()) {
        (Some("console-api"), Some("warning")) => "warn",
        (Some("console-api"), Some(l @ ("log" | "info" | "error" | "debug"))) => l,
        (Some("console-api"), _) => "log",
        (Some("network"), _) => "network",
        (Some("javascript"), _) => "error",
        _ => return,
    };
    let mut text = msg["text"].as_str().unwrap_or("").to_string();
    if level == "error" && msg["source"].as_str() == Some("javascript") {
        if let Some(url) = msg["url"].as_str().filter(|u| !u.is_empty()) {
            text = format!("{text} ({url}:{})", msg["line"].as_i64().unwrap_or(0));
        }
    }
    if text.chars().count() > MAX_CONSOLE_CHARS {
        text = text.chars().take(MAX_CONSOLE_CHARS).collect::<String>() + "...";
    }
    if s.console.len() >= MAX_CONSOLE {
        s.console.pop_front();
    }
    s.console.push_back(json!({ "level": level, "text": text }));
}

/// The sessions inside `root` ("" for all of them), outermost first.
fn inside(sessions: &[Session], root: &str) -> Vec<Session> {
    if root.is_empty() {
        return sessions.to_vec();
    }
    let mut out: Vec<Session> = Vec::new();
    let mut parents = vec![root.to_string()];
    while let Some(p) = parents.pop() {
        for s in sessions.iter().filter(|s| s.parent == p) {
            parents.push(s.id.clone());
            out.push(s.clone());
        }
    }
    out
}

/// Whether `url` is on the preview site `site` ("http://nyxspreview.localhost:5174").
fn on_site(url: &str, site: &str) -> bool {
    url.strip_prefix(site)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with(['/', '?', '#']))
}

/// The frame among `frames` (id, address) that `wanted` names: part of its address, case
/// aside. Several different addresses matching is an error naming them.
fn pick<T: Clone>(frames: &[(T, String)], wanted: &str) -> Result<(T, String), String> {
    let w = wanted.trim().to_lowercase();
    let hits: Vec<&(T, String)> = frames
        .iter()
        .filter(|(_, url)| url.to_lowercase().contains(&w))
        .collect();
    let list = |of: &[&(T, String)]| {
        of.iter()
            .map(|(_, u)| format!("- {u}"))
            .collect::<Vec<_>>()
            .join("\n")
    };
    match hits.as_slice() {
        [] if frames.is_empty() => Err("This page has no embedded page (iframe) of another origin.".into()),
        [] => Err(format!(
            "No embedded page here has \"{wanted}\" in its address. These do:\n{}",
            list(&frames.iter().collect::<Vec<_>>())
        )),
        [one, rest @ ..] if rest.iter().all(|r| r.1 == one.1) => Ok((*one).clone()),
        many => Err(format!(
            "Several embedded pages have \"{wanted}\" in their address; pass more of the one you mean:\n{}",
            list(many)
        )),
    }
}

/// The origin of an address ("http://127.0.0.1:3000"), or None.
fn origin(url: &str) -> Option<String> {
    let u = tauri::Url::parse(url).ok()?;
    let o = u.origin();
    o.is_tuple().then(|| o.ascii_serialization())
}

/// The messages of a frame in the page's own process among the page's (`{seq, level, text,
/// url}`, see preview_cdp.rs): those logged by a script of the frame's origin, after `after`.
fn same_process_console(recent: &[Value], frame_origin: &str, after: u64) -> VecDeque<Value> {
    recent
        .iter()
        .filter(|m| m["seq"].as_u64().unwrap_or(0) > after)
        .filter(|m| origin(m["url"].as_str().unwrap_or("")).as_deref() == Some(frame_origin))
        .cloned()
        .collect()
}

/// The messages `console_logs` returns from a frame's, as the page's bridge returns its own.
fn console_text(log: &mut VecDeque<Value>, args: &Value) -> String {
    let levels: Option<Vec<String>> = args["level"]
        .as_str()
        .filter(|l| !l.is_empty())
        .map(|l| l.split(',').map(|s| s.trim().to_string()).collect());
    let limit = args["limit"]
        .as_u64()
        .unwrap_or(100)
        .clamp(1, MAX_CONSOLE as u64) as usize;
    let picked: Vec<String> = log
        .iter()
        .filter(|m| {
            levels
                .as_ref()
                .is_none_or(|ls| ls.iter().any(|l| m["level"].as_str() == Some(l)))
        })
        .map(|m| {
            format!(
                "[{}] {}",
                m["level"].as_str().unwrap_or("log"),
                m["text"].as_str().unwrap_or("")
            )
        })
        .collect();
    if args["clear"].as_bool() == Some(true) {
        log.clear();
    }
    let text = picked[picked.len().saturating_sub(limit)..].join("\n");
    if text.is_empty() {
        "(no console output)".into()
    } else {
        text
    }
}

/// Turns a value of the page into the text `eval` answers, as the page's bridge does.
const SERIALIZE_JS: &str = r#"function(v){function ser(v){if(v===undefined)return "undefined";if(typeof v==="function")return v.toString().slice(0,300);if(typeof Element!=="undefined"&&v instanceof Element)return v.outerHTML.length>2000?v.outerHTML.slice(0,2000)+"...":v.outerHTML;if(typeof NodeList!=="undefined"&&(v instanceof NodeList||v instanceof HTMLCollection))v=Array.prototype.slice.call(v,0,50).map(ser);try{var seen=new WeakSet();var s=JSON.stringify(v,function(k,x){if(typeof Element!=="undefined"&&x instanceof Element)return "<"+x.tagName.toLowerCase()+">";if(typeof x==="object"&&x!==null){if(seen.has(x))return "[circular]";seen.add(x);}if(typeof x==="bigint")return x.toString();return x;},2);return s===undefined?String(v):s;}catch(e){return String(v);}}return ser(v);}"#;

/// The bodies `eval` tries, as the page's bridge does: an expression first ("document.title"),
/// then statements with a return.
fn eval_bodies(code: &str) -> [String; 2] {
    [format!("return ({code}\n);"), code.to_string()]
}

/// A script that only compiles `body` (so a syntax error shows without running anything).
fn probe_js(body: &str) -> String {
    format!("(function(){{return 1;async function p(){{ {body}\n}}}})()")
}

fn run_js(body: &str) -> String {
    format!("(async function(){{ {body}\n}})().then({SERIALIZE_JS})")
}

/// Starts timing the page's frames under `key`, and the script that stops it and returns
/// `{t0, t}`: when it started and when each frame began, in the page's clock.
fn frames_js(key: &str) -> (String, String) {
    let k = json!(key);
    (
        format!("(function(){{var k={k};if(window[k])return;var t=[],on=true;function nyxsFrameCounter(ts){{if(!on)return;t.push(ts);requestAnimationFrame(nyxsFrameCounter);}}Object.defineProperty(window,k,{{value:{{t:t,t0:performance.now(),stop:function(){{on=false;}}}},configurable:true,enumerable:false}});requestAnimationFrame(nyxsFrameCounter);}})()"),
        format!("(function(){{var k={k};var r=window[k];if(!r)return null;r.stop();delete window[k];return {{t0:r.t0,t:r.t}};}})()"),
    )
}

/// The frame times `{t0, t}` from `frames_js` as ms since it started.
fn frame_times(v: &Value) -> Option<Vec<f64>> {
    let t0 = v["t0"].as_f64()?;
    Some(
        v["t"]
            .as_array()?
            .iter()
            .filter_map(Value::as_f64)
            .map(|t| (t - t0).max(0.0))
            .collect(),
    )
}

/// Which page a tool works on: a website's tab (its webview's page and every frame under it), or
/// the local page at a preview site in the app's own webview.
pub enum Scope {
    Tab(String),
    Local(String),
}

/// Whether a command of a website's tab is one of these tools': `profile`, and `eval` or
/// `console` with a `frame`.
pub fn handles(cmd: &str, args: &Value) -> bool {
    cmd == "profile"
        || (matches!(cmd, "eval" | "console")
            && args["frame"].as_str().is_some_and(|f| !f.trim().is_empty()))
}

/// Runs `profile`, or `eval`/`console` in a frame, on the page `scope` names.
pub fn run(
    app: &tauri::AppHandle,
    scope: Scope,
    cmd: &str,
    args: &Value,
    timeout: Duration,
) -> Result<String, String> {
    #[cfg(windows)]
    {
        win::run(app, scope, cmd, args, timeout)
    }
    #[cfg(not(windows))]
    {
        let _ = (app, scope, cmd, args, timeout);
        Err(UNAVAILABLE.into())
    }
}

/// The webview `scope`'s page is in, with the DevTools sessions to read it in: the page's own
/// first ("" for a tab's), then every frame of another site under it. Windows only.
#[cfg(windows)]
pub fn page_sessions(
    app: &tauri::AppHandle,
    scope: &Scope,
) -> Result<(tauri::Webview, Vec<String>), String> {
    win::page_sessions(app, scope)
}

/// `run` for the local page at the preview site `site`, shown in the app's own webview.
#[tauri::command]
pub async fn preview_local_devtools(
    app: tauri::AppHandle,
    site: String,
    cmd: String,
    args: Value,
    timeout_ms: Option<u64>,
) -> Result<String, String> {
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(15_000).clamp(1_000, 120_000));
    tauri::async_runtime::spawn_blocking(move || {
        run(&app, Scope::Local(site), &cmd, &args, timeout)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(windows)]
mod win {
    use super::*;
    use crate::preview_cdp::call_in;
    use std::time::Instant;
    use tauri::Manager;

    const SHORT: Duration = Duration::from_secs(5);

    /// Listens to the webview's attach, detach and console events (once) and asks its page's
    /// session to attach to its frames. Waits until the frames the page has are attached, the
    /// ones inside them too, or a moment has passed.
    fn attach(wv: &tauri::Webview) -> Result<(), String> {
        let label = wv.label().to_string();
        if with_tree(&label, |t| std::mem::replace(&mut t.watched, true)) {
            return Ok(());
        }
        listen(wv);
        let asked = call_in(wv, "", "Target.setAutoAttach", &auto_attach(), SHORT);
        if let Err(e) = asked {
            with_tree(&label, |t| t.watched = false);
            return Err(format!(
                "The browser didn't attach to the page's frames: {e}"
            ));
        }
        let started = Instant::now();
        let mut last = usize::MAX;
        while started.elapsed() < Duration::from_millis(1500) {
            std::thread::sleep(Duration::from_millis(120));
            let now = with_tree(&label, |t| t.sessions.len());
            if now == last {
                break;
            }
            last = now;
        }
        Ok(())
    }

    fn auto_attach() -> Value {
        json!({ "autoAttach": true, "waitForDebuggerOnStart": false, "flatten": true })
    }

    fn listen(wv: &tauri::Webview) {
        use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_11;
        use webview2_com::{
            CallDevToolsProtocolMethodCompletedHandler, DevToolsProtocolEventReceivedEventHandler,
        };
        use windows_core::{Interface, HSTRING};
        let label = wv.label().to_string();
        let _ = wv.with_webview(move |pw| unsafe {
            let Ok(core) = pw.controller().CoreWebView2() else {
                return;
            };
            for name in [
                "Target.attachedToTarget",
                "Target.detachedFromTarget",
                "Console.messageAdded",
            ] {
                let Ok(receiver) = core.GetDevToolsProtocolEventReceiver(&HSTRING::from(name))
                else {
                    continue;
                };
                let label = label.clone();
                let mut token = Default::default();
                let _ = receiver.add_DevToolsProtocolEventReceived(
                    &DevToolsProtocolEventReceivedEventHandler::create(Box::new(
                        move |sender, args| {
                            let Some(args) = args else { return Ok(()) };
                            let session = crate::preview_cdp::event_session(&args);
                            // The page's own console is preview_cdp.rs's.
                            if name == "Console.messageAdded" && session.is_empty() {
                                return Ok(());
                            }
                            let mut raw = windows_core::PWSTR::null();
                            if args.ParameterObjectAsJson(&mut raw).is_err() {
                                return Ok(());
                            }
                            let Ok(params) =
                                serde_json::from_str::<Value>(&webview2_com::take_pwstr(raw))
                            else {
                                return Ok(());
                            };
                            let attached = with_tree(&label, |t| match name {
                                "Target.attachedToTarget" => on_attached(t, &session, &params),
                                "Target.detachedFromTarget" => {
                                    on_detached(t, &params);
                                    None
                                }
                                _ => {
                                    on_console(t, &session, &params);
                                    None
                                }
                            });
                            // The frames inside a frame are its session's to attach.
                            if let (Some(child), Some(core)) = (attached, sender) {
                                if let Ok(core) = core.cast::<ICoreWebView2_11>() {
                                    let done = CallDevToolsProtocolMethodCompletedHandler::create(
                                        Box::new(|_, _| Ok(())),
                                    );
                                    let _ = core.CallDevToolsProtocolMethodForSession(
                                        &HSTRING::from(child),
                                        &HSTRING::from("Target.setAutoAttach"),
                                        &HSTRING::from(auto_attach().to_string()),
                                        &done,
                                    );
                                }
                            }
                            Ok(())
                        },
                    )),
                    &mut token,
                );
            }
        });
    }

    /// Runs `js` in a session's page and returns its value (`await`ed with `wait`).
    fn evaluate(
        wv: &tauri::Webview,
        session: &str,
        js: &str,
        wait: bool,
        timeout: Duration,
    ) -> Result<Value, String> {
        let out = call_in(
            wv,
            session,
            "Runtime.evaluate",
            &json!({ "expression": js, "returnByValue": true, "awaitPromise": wait }),
            timeout,
        )?;
        if let Some(e) = out.get("exceptionDetails") {
            let why = e["exception"]["description"]
                .as_str()
                .or(e["text"].as_str())
                .unwrap_or("it threw");
            return Err(why.to_string());
        }
        Ok(out["result"]["value"].clone())
    }

    /// The frames under `root` ("" for all), each with its current address. A frame that
    /// doesn't answer is left out (it is going away).
    fn frames(wv: &tauri::Webview, root: &str) -> Vec<(String, String)> {
        let label = wv.label().to_string();
        let list = with_tree(&label, |t| inside(&t.sessions, root));
        let mut out = Vec::new();
        for s in list {
            let Ok(Value::String(url)) =
                evaluate(wv, &s.id, "location.href", false, Duration::from_secs(2))
            else {
                continue;
            };
            with_tree(&label, |t| {
                if let Some(x) = t.sessions.iter_mut().find(|x| x.id == s.id) {
                    x.url = url.clone();
                }
            });
            out.push((s.id, url));
        }
        out
    }

    /// The webview a scope's page is in, its page's session ("" for the webview's own), and its
    /// address.
    fn page_of(
        app: &tauri::AppHandle,
        scope: &Scope,
    ) -> Result<(tauri::Webview, String, String), String> {
        match scope {
            Scope::Tab(tab) => {
                let wv = crate::preview_webview::find(app, tab)
                    .ok_or("This tab has no website open.")?;
                let url = evaluate(&wv, "", "location.href", false, SHORT)?
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                attach(&wv)?;
                Ok((wv, String::new(), url))
            }
            Scope::Local(site) => {
                let wv = app
                    .get_webview("main")
                    .ok_or("The app's window isn't open.")?;
                attach(&wv)?;
                // The app's other iframes (chat visuals, artifacts) are of other sites: only
                // the preview site's own page counts. The newest, if two tabs show the same one.
                let page = frames(&wv, "")
                    .into_iter()
                    .rev()
                    .find(|(_, url)| on_site(url, site))
                    .ok_or("The local page doesn't run apart from the app, so the browser can't reach it on its own. Reload it and try again.")?;
                Ok((wv, page.0, page.1))
            }
        }
    }

    pub fn page_sessions(
        app: &tauri::AppHandle,
        scope: &Scope,
    ) -> Result<(tauri::Webview, Vec<String>), String> {
        let (wv, page, _) = page_of(app, scope)?;
        let label = wv.label().to_string();
        let under = with_tree(&label, |t| inside(&t.sessions, &page));
        let mut sessions = vec![page];
        sessions.extend(under.into_iter().map(|s| s.id));
        Ok((wv, sessions))
    }

    /// An embedded page the agent named.
    struct Frame {
        url: String,
        /// Its DevTools session when it runs apart from the page (another site); None when it
        /// shares the page's process, and so its thread.
        session: Option<String>,
        /// Its id among WebView2's frames (websites' tabs), to run scripts in it.
        wv2: Option<u32>,
    }

    /// The frame `wanted` names under the page: part of its address, or a frame ref of a
    /// website's snapshot ("f3", "f3:e12").
    fn frame_of(
        scope: &Scope,
        wv: &tauri::Webview,
        page: &str,
        wanted: &str,
    ) -> Result<Frame, String> {
        let apart = frames(wv, page);
        let Scope::Tab(_) = scope else {
            let (id, url) = pick(&apart, wanted)?;
            return Ok(Frame {
                url,
                session: Some(id),
                wv2: None,
            });
        };
        // A website's frames are all in WebView2's list, those of its own site (in its process)
        // too; the ones apart also have a session.
        let all = crate::preview_frames::frame_urls(wv);
        if all.is_empty() && !apart.is_empty() {
            let (id, url) = pick(&apart, wanted)?;
            return Ok(Frame {
                url,
                session: Some(id),
                wv2: None,
            });
        }
        let (id, url) = match crate::preview_frames::split_ref(&format!("{}:e0", wanted.trim())).0 {
            crate::preview_frames::Target::Frame(id) => {
                all.into_iter().find(|(f, _)| *f == id).ok_or(format!(
                    "There is no embedded page f{id} any more: take a new snapshot."
                ))?
            }
            crate::preview_frames::Target::Page => pick(&all, wanted)?,
        };
        let session = apart.into_iter().find(|(_, u)| *u == url).map(|(s, _)| s);
        Ok(Frame {
            url,
            session,
            wv2: Some(id),
        })
    }

    pub fn run(
        app: &tauri::AppHandle,
        scope: Scope,
        cmd: &str,
        args: &Value,
        timeout: Duration,
    ) -> Result<String, String> {
        let (wv, page, page_url) = page_of(app, &scope)?;
        let frame = match args["frame"].as_str().filter(|f| !f.trim().is_empty()) {
            Some(w) => Some(frame_of(&scope, &wv, &page, w)?),
            None => None,
        };
        let code = args["expression"].as_str().unwrap_or("");
        match (cmd, &frame) {
            // In a website's frame scripts go in through WebView2, as the frame's bridge does.
            ("eval", Some(Frame { wv2: Some(id), .. })) => {
                let Scope::Tab(tab) = &scope else {
                    return Err("That embedded page can't be reached.".into());
                };
                let target = crate::preview_frames::Target::Frame(*id);
                let out = crate::preview_webview::run_in(
                    app,
                    tab,
                    target,
                    "eval",
                    &json!({ "expression": code }),
                    timeout,
                )?;
                Ok(match out {
                    Value::String(s) => s,
                    other => other.to_string(),
                })
            }
            (
                "eval",
                Some(Frame {
                    session: Some(s), ..
                }),
            ) => eval(&wv, s, code, timeout),
            ("eval", None) => eval(&wv, &page, code, timeout),
            (
                "console",
                Some(Frame {
                    session: Some(s), ..
                }),
            ) => console(&wv, s, args),
            ("console", Some(f)) => same_process(&wv, f, args),
            ("profile", _) => {
                let (session, what) = match &frame {
                    None => (page.clone(), format!("the page {page_url}")),
                    Some(Frame { url, session: Some(s), .. }) => (s.clone(), format!("the embedded page {url}")),
                    Some(Frame { url, .. }) => (
                        page.clone(),
                        format!("the embedded page {url}, which shares the page's process and thread (it is of the page's own site), so this is that whole thread: the page {page_url} and its frames"),
                    ),
                };
                let seconds = args["seconds"].as_f64().unwrap_or(5.0).clamp(1.0, 30.0);
                profile(&wv, &session, &what, Duration::from_secs_f64(seconds))
            }
            _ => Err(
                "That embedded page can't be reached. Take a new snapshot and try again.".into(),
            ),
        }
    }

    /// `console_logs` of a frame in the page's own process: the page's console messages that a
    /// script of the frame's origin logged.
    fn same_process(wv: &tauri::Webview, frame: &Frame, args: &Value) -> Result<String, String> {
        let o = origin(&frame.url).ok_or("That embedded page has no origin of its own: its messages are in the page's console_logs.")?;
        let label = wv.label().to_string();
        let recent = crate::preview_cdp::with_net(&label, |n| n.recent_console());
        let after = with_tree(&label, |t| t.cleared.get(&o).copied().unwrap_or(0));
        let mut log = same_process_console(&recent, &o, after);
        let text = console_text(&mut log, args);
        if args["clear"].as_bool() == Some(true) {
            let last = recent
                .iter()
                .filter_map(|m| m["seq"].as_u64())
                .max()
                .unwrap_or(after);
            with_tree(&label, |t| t.cleared.insert(o, last));
        }
        Ok(format!("{text}\n\n(This embedded page shares the page's process, so its messages are told apart by the address of the script that logged them: one from code with no file of its own, such as eval's, shows only in the page's console_logs.)"))
    }

    fn eval(
        wv: &tauri::Webview,
        session: &str,
        code: &str,
        timeout: Duration,
    ) -> Result<String, String> {
        let [expr, statements] = eval_bodies(code);
        let body = if evaluate(wv, session, &probe_js(&expr), false, SHORT).is_ok() {
            expr
        } else if let Err(e) = evaluate(wv, session, &probe_js(&statements), false, SHORT) {
            return Err(format!("The code didn't run: it has a syntax error ({e})."));
        } else {
            statements
        };
        match evaluate(wv, session, &run_js(&body), true, timeout)? {
            Value::String(s) => Ok(s),
            other => Ok(other.to_string()),
        }
    }

    fn console(wv: &tauri::Webview, session: &str, args: &Value) -> Result<String, String> {
        let label = wv.label().to_string();
        let first = with_tree(&label, |t| {
            t.sessions
                .iter_mut()
                .find(|s| s.id == session)
                .map(|s| !std::mem::replace(&mut s.console_on, true))
        })
        .ok_or("That embedded page went away. Try again.")?;
        if first {
            if let Err(e) = call_in(wv, session, "Console.enable", &json!({}), SHORT) {
                with_tree(&label, |t| {
                    if let Some(s) = t.sessions.iter_mut().find(|s| s.id == session) {
                        s.console_on = false;
                    }
                });
                return Err(format!("The embedded page's console couldn't be read: {e}"));
            }
            // What it logged before comes right after, as events.
            std::thread::sleep(Duration::from_millis(250));
        }
        let text = with_tree(&label, |t| {
            t.sessions
                .iter_mut()
                .find(|s| s.id == session)
                .map(|s| console_text(&mut s.console, args))
        })
        .ok_or("That embedded page went away. Try again.")?;
        Ok(if first {
            format!("{text}\n\n(Its console is followed from now on; this includes what it logged before.)")
        } else {
            text
        })
    }

    fn profile(
        wv: &tauri::Webview,
        session: &str,
        what: &str,
        length: Duration,
    ) -> Result<String, String> {
        let call = |m: &str, p: Value| call_in(wv, session, m, &p, SHORT);
        call("Profiler.enable", json!({}))?;
        let _ = call("Profiler.setSamplingInterval", json!({ "interval": 500 }));
        if let Err(e) = call("Profiler.start", json!({})) {
            let _ = call("Profiler.disable", json!({}));
            return Err(format!("The profile didn't start: {e}"));
        }
        let key = format!(
            "_{:x}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        );
        let (start_frames, stop_frames) = frames_js(&key);
        let timing = evaluate(wv, session, &start_frames, false, SHORT).is_ok();
        std::thread::sleep(length);
        let frames = timing
            .then(|| evaluate(wv, session, &stop_frames, false, SHORT).ok())
            .flatten()
            .and_then(|v| frame_times(&v));
        let stopped = call_in(
            wv,
            session,
            "Profiler.stop",
            &json!({}),
            Duration::from_secs(30),
        );
        let _ = call("Profiler.disable", json!({}));
        let out = stopped.map_err(|e| format!("The profile didn't stop: {e}"))?;
        crate::preview_profile::summarize(&out["profile"], what, frames.as_deref())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn attached(tree: &mut Tree, parent: &str, id: &str, kind: &str, url: &str) -> Option<String> {
        on_attached(
            tree,
            parent,
            &json!({ "sessionId": id, "targetInfo": { "type": kind, "url": url } }),
        )
    }

    #[test]
    fn keeps_the_tree_of_frames_and_drops_a_gone_ones_inner_frames() {
        let mut t = Tree::default();
        assert_eq!(
            attached(
                &mut t,
                "",
                "A",
                "iframe",
                "http://nyxspreview.localhost:5174/"
            ),
            Some("A".into())
        );
        assert_eq!(
            attached(&mut t, "A", "B", "iframe", "http://127.0.0.1:3000/player"),
            Some("B".into())
        );
        assert_eq!(attached(&mut t, "", "W", "worker", "http://x/w.js"), None);
        attached(&mut t, "", "C", "iframe", "http://tauri.localhost/visual");
        let under_a: Vec<String> = inside(&t.sessions, "A").into_iter().map(|s| s.id).collect();
        assert_eq!(under_a, vec!["B"]);
        assert_eq!(inside(&t.sessions, "").len(), 3);
        on_detached(&mut t, &json!({ "sessionId": "A" }));
        let left: Vec<String> = t.sessions.iter().map(|s| s.id.clone()).collect();
        assert_eq!(left, vec!["C"]);
    }

    #[test]
    fn tells_the_local_pages_site_from_others() {
        let site = "http://nyxspreview.localhost:5174";
        assert!(on_site(
            "http://nyxspreview.localhost:5174/index.html",
            site
        ));
        assert!(on_site(site, site));
        assert!(!on_site("http://nyxspreview.localhost:51740/", site));
        assert!(!on_site("http://tauri.localhost/", site));
    }

    #[test]
    fn picks_a_frame_by_part_of_its_address() {
        let frames = vec![
            ("A".to_string(), "http://127.0.0.1:3000/player".to_string()),
            ("B".to_string(), "https://js.stripe.com/v3/card".to_string()),
            ("C".to_string(), "https://js.stripe.com/v3/cvc".to_string()),
        ];
        assert_eq!(pick(&frames, "3000").unwrap().0, "A");
        assert_eq!(pick(&frames, "CVC").unwrap().0, "C");
        let many = pick(&frames, "stripe").unwrap_err();
        assert!(
            many.contains("Several") && many.contains("/card") && many.contains("/cvc"),
            "{many}"
        );
        let none = pick(&frames, "youtube").unwrap_err();
        assert!(none.contains("http://127.0.0.1:3000/player"), "{none}");
        assert!(pick::<String>(&[], "x")
            .unwrap_err()
            .contains("no embedded page"));
    }

    #[test]
    fn reads_a_frames_console_like_the_bridge() {
        let mut t = Tree::default();
        attached(&mut t, "", "A", "iframe", "http://127.0.0.1:3000/");
        let msg = |source: &str, level: &str, text: &str| json!({ "message": { "source": source, "level": level, "text": text, "url": "http://127.0.0.1:3000/app.js", "line": 7 } });
        on_console(&mut t, "A", &msg("console-api", "log", "ready"));
        on_console(&mut t, "A", &msg("console-api", "warning", "slow"));
        on_console(
            &mut t,
            "A",
            &msg("javascript", "error", "Uncaught TypeError: x"),
        );
        on_console(&mut t, "A", &msg("network", "error", "GET /a 404"));
        on_console(&mut t, "A", &msg("rendering", "info", "ignored"));
        on_console(&mut t, "nobody", &msg("console-api", "log", "lost"));
        let log = &mut t.sessions[0].console;
        assert_eq!(
            console_text(log, &json!({})),
            "[log] ready\n[warn] slow\n[error] Uncaught TypeError: x (http://127.0.0.1:3000/app.js:7)\n[network] GET /a 404"
        );
        assert_eq!(
            console_text(log, &json!({ "level": "warn,network", "limit": 1 })),
            "[network] GET /a 404"
        );
        console_text(log, &json!({ "clear": true }));
        assert_eq!(console_text(log, &json!({})), "(no console output)");
    }

    #[test]
    fn tells_a_same_process_frames_messages_by_their_scripts_origin() {
        let m = |seq: u64, url: &str, text: &str| json!({ "seq": seq, "level": "log", "text": text, "url": url });
        let recent = vec![
            m(1, "http://127.0.0.1:38940/", "page"),
            m(2, "http://127.0.0.1:38929/assets/player.js", "player 1"),
            m(3, "", "eval"),
            m(4, "http://127.0.0.1:38929/assets/player.js?v=2", "player 2"),
        ];
        let o = origin("http://127.0.0.1:38929/?x=1").unwrap();
        assert_eq!(o, "http://127.0.0.1:38929");
        let mut log = same_process_console(&recent, &o, 0);
        assert_eq!(
            console_text(&mut log, &json!({})),
            "[log] player 1\n[log] player 2"
        );
        let mut after = same_process_console(&recent, &o, 2);
        assert_eq!(console_text(&mut after, &json!({})), "[log] player 2");
        assert!(origin("about:blank").is_none());
    }

    #[test]
    fn takes_frame_times_from_their_start() {
        let v = json!({ "t0": 1000.0, "t": [999.0, 1016.5, 1033.0] });
        assert_eq!(frame_times(&v).unwrap(), vec![0.0, 16.5, 33.0]);
        assert!(frame_times(&Value::Null).is_none());
    }

    #[test]
    fn knows_which_commands_are_its_own() {
        assert!(handles("profile", &json!({})));
        assert!(handles("eval", &json!({ "frame": "3000" })));
        assert!(!handles("eval", &json!({ "frame": " " })));
        assert!(!handles("console", &json!({})));
        assert!(!handles("snapshot", &json!({ "frame": "x" })));
    }
}
