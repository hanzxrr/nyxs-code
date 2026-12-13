//! Running the agent's bridge (see agent/preview_agent.js) in a tab's website and its frames.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::AppHandle;

use super::pages::find;

/// The bridge that lets the agent read and drive a page (see agent/preview_agent.js). Local
/// pages get it from the preview proxy; external sites from the webview's start-up script.
pub(super) const AGENT_JS: &str = include_str!("../agent/preview_agent.js");

/// Runs `js` in a tab's external page and returns its value. WebView2 answers "null" when the
/// script throws (a syntax error included).
pub(crate) fn eval_in(
    app: &AppHandle,
    tab: &str,
    js: String,
    wait: Duration,
) -> Result<serde_json::Value, String> {
    let wv = find(app, tab).ok_or("This tab has no website open.")?;
    let _awake = crate::preview_memory::in_use(&wv);
    let (tx, rx) = std::sync::mpsc::channel();
    wv.eval_with_callback(js, move |out| {
        let _ = tx.send(out);
    })
    .map_err(|e| e.to_string())?;
    let raw = rx
        .recv_timeout(wait)
        .map_err(|_| "The page didn't answer.".to_string())?;
    Ok(serde_json::from_str(&raw).unwrap_or(serde_json::Value::Null))
}

/// `call`, with the bridge installed first if this page doesn't have it yet (a webview made
/// before the bridge existed).
fn with_bridge(call: &str) -> String {
    format!("(function(){{if(typeof window.__nyxsAgentRun!=='function'){{{AGENT_JS}\n}}return {call};}})()")
}

const STATUS_JS: &str = "({doc: window.__nyxsDoc || null, url: location.href, state: document.readyState, title: document.title, icon: window.__nyxsIcon ?? null})";

/// Where a tab's website is: its document id (new on every load), address, load state, title
/// and icon (null until the bridge has read it).
#[tauri::command]
pub async fn preview_agent_status(
    app: AppHandle,
    tab: String,
) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        eval_in(&app, &tab, STATUS_JS.into(), Duration::from_secs(5))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Starts or stops the element picker in a tab's website, or takes the element the user
/// clicked (null until they do).
#[tauri::command]
pub async fn preview_pick(
    app: AppHandle,
    tab: String,
    action: String,
) -> Result<serde_json::Value, String> {
    let call = match action.as_str() {
        "start" => "window.__nyxsPickStart()",
        "stop" => "window.__nyxsPickStop()",
        "take" => "window.__nyxsPickTake()",
        _ => return Err(format!("Unknown picker action {action}")),
    };
    let js = with_bridge(call);
    tauri::async_runtime::spawn_blocking(move || eval_in(&app, &tab, js, Duration::from_secs(5)))
        .await
        .map_err(|e| e.to_string())?
}

/// Runs one command of the agent's bridge (snapshot, click, fill, press, scroll, eval,
/// console) in a tab's website and returns its answer, like the local pages' postMessage path.
#[tauri::command]
pub async fn preview_agent_run(
    app: AppHandle,
    tab: String,
    cmd: String,
    args: serde_json::Value,
    timeout_ms: Option<u64>,
) -> Result<String, String> {
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(15_000).clamp(1_000, 120_000));
    tauri::async_runtime::spawn_blocking(move || run_agent(&app, &tab, &cmd, &args, timeout))
        .await
        .map_err(|e| e.to_string())?
}

fn run_agent(
    app: &AppHandle,
    tab: &str,
    cmd: &str,
    args: &serde_json::Value,
    timeout: Duration,
) -> Result<String, String> {
    let _awake = find(app, tab).map(|wv| crate::preview_memory::in_use(&wv));
    // A profile, and eval or the console of a frame, go through the DevTools protocol.
    if crate::preview_devtools::handles(cmd, args) {
        let scope = crate::preview_devtools::Scope::Tab(tab.to_string());
        return crate::preview_devtools::run(app, scope, cmd, args, timeout);
    }
    // The network log and the screen size are the browser's, not the page's.
    if let Some(out) = crate::preview_tools::run(app, tab, cmd, args) {
        return out;
    }
    use crate::preview_frames::Target;
    // A ref of an embedded page of another site ("f12:e5") runs the command in that frame.
    let (target, args) = crate::preview_frames::route(args)?;
    // The page's snapshot and find take in what its frames of other sites have.
    #[cfg(windows)]
    if target == Target::Page
        && matches!(cmd, "snapshot" | "find")
        && args.get("ref").is_none()
        && args.get("selector").is_none()
    {
        if let Some(out) = crate::preview_frames::read_with_frames(app, tab, cmd, &args, timeout)? {
            return Ok(out);
        }
    }
    let out = match run_in(app, tab, target, cmd, &args, timeout)? {
        serde_json::Value::String(s) => s,
        other => other.to_string(),
    };
    // A frame's bridge names its elements as its own: the agent gets them with the frame's
    // prefix, as in the page's snapshot.
    Ok(match target {
        Target::Frame(id) => crate::preview_frames::prefix_refs(&out, id),
        Target::Page => out,
    })
}

/// Where a document's bridge functions are: on the page's window, or in a frame of another
/// site under the name Nyxs gave them there (see preview_frames.rs).
fn bridge_obj(target: crate::preview_frames::Target) -> String {
    match target {
        crate::preview_frames::Target::Page => "window".into(),
        crate::preview_frames::Target::Frame(_) => {
            format!("window[{}]", serde_json::json!(frame_key()))
        }
    }
}

/// The name of a frame's bridge on its window, one per run of the app. Not a secret (the
/// frame's own scripts can list it): it only keeps off the names a site would look for.
fn frame_key() -> &'static str {
    static KEY: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    KEY.get_or_init(|| {
        use std::hash::{BuildHasher, Hasher};
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u128(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0),
        );
        format!("_{:x}", h.finish())
    })
}

/// Runs `js` in the tab's page or in one of its frames.
pub(crate) fn eval_target(
    app: &AppHandle,
    tab: &str,
    target: crate::preview_frames::Target,
    js: String,
    wait: Duration,
) -> Result<serde_json::Value, String> {
    match target {
        crate::preview_frames::Target::Page => eval_in(app, tab, js, wait),
        #[cfg(windows)]
        crate::preview_frames::Target::Frame(id) => {
            let wv = find(app, tab).ok_or("This tab has no website open.")?;
            crate::preview_frames::eval_in_frame(&wv, id, js, wait)
        }
        #[cfg(not(windows))]
        crate::preview_frames::Target::Frame(_) => {
            let _ = (js, wait);
            Err("Embedded pages of other sites are only read on Windows.".into())
        }
    }
}

/// Runs one bridge command in the tab's page or in one of its frames and returns its answer.
pub(crate) fn run_in(
    app: &AppHandle,
    tab: &str,
    target: crate::preview_frames::Target,
    cmd: &str,
    args: &serde_json::Value,
    timeout: Duration,
) -> Result<serde_json::Value, String> {
    use crate::preview_frames::Target;
    static NEXT: Mutex<u64> = Mutex::new(0);
    let id = {
        let mut n = NEXT.lock().unwrap_or_else(|e| e.into_inner());
        *n += 1;
        serde_json::json!(format!("nyxs-{}", *n)).to_string()
    };
    let short = Duration::from_secs(5);
    let obj = bridge_obj(target);
    let has = |func: &str| format!("({obj} && typeof {obj}.{func}==='function')");
    // The page normally has the bridge from its start-up script, so the call goes alone; only a
    // page without it gets the whole bridge sent along. A frame gets it the first time.
    let started = |call: String, func: &str| -> Result<bool, String> {
        let direct = format!("{} ? {call} : 'missing'", has(func));
        match eval_target(app, tab, target, direct, short)?.as_str() {
            Some("missing") => {
                let install = match target {
                    Target::Page => with_bridge(&call),
                    Target::Frame(_) => format!(
                        "(function(){{if(!{}){{window.__nyxsFrame={};{AGENT_JS}\n}}return {call};}})()",
                        has("__nyxsAgentRun"),
                        serde_json::json!(frame_key())
                    ),
                };
                eval_target(app, tab, target, install, short).map(|v| v.as_str() == Some("started"))
            }
            other => Ok(other == Some("started")),
        }
    };
    // Where actions go through the DevTools protocol, the bridge asks for real input and hears
    // about the page's requests and console from here (see preview_cdp.rs): what started since
    // this command and is still running, for its wait, and what it hasn't been told of.
    let label = find(app, tab)
        .map(|wv| wv.label().to_string())
        .unwrap_or_default();
    let since = Instant::now();
    let host = || match target {
        Target::Page => host_state(&label, since),
        Target::Frame(frame) => frame_host(&label, frame),
    };
    let ok = if cmd == "eval" {
        // The code goes in this script itself, not through eval(), so the site's CSP allows it.
        // An expression first ("document.title"), then statements with a return.
        let code = args
            .get("expression")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let run =
            |body: String| format!("{obj}.__nyxsAgentRunFn({id}, async function(){{ {body}\n }})");
        started(run(format!("return ({code}\n);")), "__nyxsAgentRunFn")?
            || started(run(code.to_string()), "__nyxsAgentRunFn")?
    } else {
        started(
            format!(
                "{obj}.__nyxsAgentRun({id}, {}, {}, {})",
                serde_json::json!(cmd),
                args,
                host()
            ),
            "__nyxsAgentRun",
        )?
    };
    if !ok {
        return Err(if cmd == "eval" {
            "The code didn't run: it has a syntax error.".into()
        } else {
            "The page didn't take the command.".into()
        });
    }

    let begun = Instant::now();
    let deadline = begun + timeout;
    // Most commands finish within a few milliseconds (a snapshot) or once the page settles
    // (an action, ~100 ms), so ask soon and then less often. Each ask also runs the bridge's
    // settle check, which a hidden page's timers would run only once a second; that wait ends
    // within 2 s, so past it (a wait_for, a long eval) asking every 250 ms is enough.
    let mut wait = Duration::from_millis(8);
    loop {
        std::thread::sleep(wait);
        let most = if begun.elapsed() < Duration::from_secs(2) {
            Duration::from_millis(80)
        } else {
            Duration::from_millis(250)
        };
        wait = (wait * 2).min(most);
        let take = format!(
            "{} ? {obj}.__nyxsAgentTake({id}, {}) : {{missing: true, url: location.href}}",
            has("__nyxsAgentTake"),
            host()
        );
        // A page that is navigating doesn't answer for a moment; keep asking.
        if let Ok(v) = eval_target(app, tab, target, take, short) {
            // The bridge has the element ready and asks for the click or the keys: they go in
            // as real input, and it carries on (with its own events if this failed).
            if let Some(input) = v.get("input").filter(|i| i.is_object()) {
                let done = match target {
                    Target::Page => dispatch_input(app, tab, input),
                    Target::Frame(frame) => frame_input(app, tab, &label, frame, input),
                };
                if let Err(e) = &done {
                    log::warn!("preview input through DevTools failed: {e}");
                }
                let js = format!(
                    "{obj} && {obj}.__nyxsAgentInputDone && {obj}.__nyxsAgentInputDone({id}, {})",
                    done.is_ok()
                );
                let _ = eval_target(app, tab, target, js, short);
                wait = Duration::from_millis(8);
                continue;
            }
            if v.get("missing").and_then(|m| m.as_bool()) == Some(true) {
                let url = v["url"].as_str().unwrap_or("").to_string();
                if target != Target::Page {
                    return Ok(format!("Done. The embedded page navigated to {url}.").into());
                }
                let url = wait_loaded(app, tab, deadline).unwrap_or(url);
                return Ok(format!("Done. The page navigated to {url}.").into());
            }
            if v.get("pending").is_none() && v.is_object() {
                if v.get("ok").and_then(|o| o.as_bool()) == Some(true) {
                    return Ok(v["result"].clone());
                }
                return Err(v["error"]
                    .as_str()
                    .unwrap_or("The command failed.")
                    .to_string());
            }
        }
        if Instant::now() >= deadline {
            return Err(format!(
                "The page didn't answer within {} s. It may be busy.",
                timeout.as_secs()
            ));
        }
    }
}

/// What a frame's bridge is told with each call: it may ask for real clicks once Nyxs knows
/// where its `<iframe>` is, never for keys (see preview_frames.rs). The page's requests and
/// console are the page's, not the frame's.
fn frame_host(label: &str, frame: u32) -> String {
    serde_json::json!({
        "trusted": crate::preview_cdp::AVAILABLE
            && crate::preview_frames::place_of(label, frame).is_some(),
        "keys": false,
        "inflight": 0,
        "net": [],
    })
    .to_string()
}

/// A real input a frame's bridge asks for. Only a click, at the point of the page the
/// documents around the frame give for it (none when the point is outside the frame or
/// something covers the frame there). Text and keys would go to whatever has the focus when
/// they arrive, which the page around the frame could have taken: the bridge types itself.
fn frame_input(
    app: &AppHandle,
    tab: &str,
    label: &str,
    frame: u32,
    input: &serde_json::Value,
) -> Result<(), String> {
    use crate::preview_frames::Target;
    if input.get("kind").and_then(|k| k.as_str()) != Some("click") {
        return Err("Keys and typed text don't go into an embedded page as real input.".into());
    }
    let coord = |k: &str| {
        input
            .get(k)
            .and_then(|v| v.as_f64())
            .filter(|v| v.is_finite())
    };
    let (Some(mut x), Some(mut y)) = (coord("x"), coord("y")) else {
        return Err("A click needs x and y.".into());
    };
    let mut at = Target::Frame(frame);
    // A frame inside a frame of another site is placed in that one first, then up to the page.
    for _ in 0..8 {
        let Target::Frame(f) = at else {
            return dispatch_input(
                app,
                tab,
                &serde_json::json!({ "kind": "click", "x": x, "y": y }),
            );
        };
        let (reader, slot) = crate::preview_frames::place_of(label, f)
            .ok_or("Nyxs doesn't know where this embedded page is yet: take a snapshot first.")?;
        let obj = bridge_obj(reader);
        let js = format!(
            "({obj} && typeof {obj}.__nyxsFramePoint==='function') ? {obj}.__nyxsFramePoint({}, {x}, {y}) : null",
            serde_json::json!(slot)
        );
        let p = eval_target(app, tab, reader, js, Duration::from_secs(5))?;
        let (Some(px), Some(py)) = (p["x"].as_f64(), p["y"].as_f64()) else {
            return Err(
                "The point isn't on the embedded page there: it's outside it or covered.".into(),
            );
        };
        (x, y, at) = (px, py, reader);
    }
    Err("The embedded page is nested too deep.".into())
}

/// What the page's bridge is told with each call (see `run_in`).
fn host_state(label: &str, since: Instant) -> String {
    let (inflight, net, console) = crate::preview_cdp::with_net(label, |n| {
        (n.running_since(since), n.take_failures(), n.take_console())
    });
    serde_json::json!({
        "trusted": crate::preview_cdp::AVAILABLE,
        "inflight": inflight,
        "net": net,
        "console": console,
    })
    .to_string()
}

/// Dispatches one input the bridge asked for as real input (see `preview_cdp::input_calls`).
fn dispatch_input(app: &AppHandle, tab: &str, input: &serde_json::Value) -> Result<(), String> {
    #[cfg(windows)]
    {
        let wv = find(app, tab).ok_or("This tab has no website open.")?;
        for (method, params) in crate::preview_cdp::input_calls(input)? {
            crate::preview_cdp::call(&wv, method, &params, Duration::from_secs(5))?;
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (app, tab, input);
        Err("Real input needs WebView2.".into())
    }
}

/// Waits for the tab's new document to finish loading and returns its address.
fn wait_loaded(app: &AppHandle, tab: &str, deadline: Instant) -> Option<String> {
    loop {
        if let Ok(v) = eval_in(app, tab, STATUS_JS.into(), Duration::from_secs(5)) {
            if v["state"] == "complete" {
                return v["url"].as_str().map(str::to_string);
            }
        }
        if Instant::now() >= deadline {
            return None;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}
