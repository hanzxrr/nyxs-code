//! The WhatsApp connector: Nyxs links to the user's own WhatsApp as a companion device through
//! `nyxs-whatsapp` (src-tauri/whatsapp, Go + whatsmeow), a helper process that keeps a local copy
//! of their chats so the agent can read them.
//!
//! The helper speaks JSON lines over stdin/stdout: requests with an id get an answer with the same
//! id, and lines without one are events (the pairing QR code, connection changes, sync progress),
//! which go to the page as `whatsapp-event`. Its session and messages live in ~/.nyxs/whatsapp:
//! one account per computer user, never in a project, never on a server.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, SystemTime};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

type Pending = Arc<Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>>;

struct Helper {
    child: Child,
    stdin: ChildStdin,
    pending: Pending,
    bin: PathBuf,
    /// The binary's modified time when this process started from it.
    built: Option<SystemTime>,
}

fn modified(path: &Path) -> Option<SystemTime> {
    std::fs::metadata(path).and_then(|m| m.modified()).ok()
}

impl Helper {
    /// Its binary was rebuilt since it started (`tauri dev` restarts the app on a Rust change, but
    /// the helper is built apart): it runs old code, so the next call starts the new one.
    fn replaced(&self) -> bool {
        modified(&self.bin) != self.built
    }

    fn stop(mut self) {
        // Closing stdin is the helper's cue to disconnect cleanly; the kill is for one that hangs.
        drop(self.stdin);
        let _ = self.child.kill();
        let _ = self.child.wait();
        fail_all(&self.pending, "The WhatsApp helper stopped.");
    }
}

static HELPER: Mutex<Option<Helper>> = Mutex::new(None);
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

/// What the page may ask the helper for. `send` is one reply to an existing chat, which the page
/// only asks for after the user approved it in the chat; the helper enforces the pace.
const METHODS: &[&str] = &[
    "status", "connect", "chats", "messages", "search", "send", "logout",
];
const CALL_TIMEOUT: Duration = Duration::from_secs(60);

fn binary_name() -> &'static str {
    if cfg!(windows) {
        "nyxs-whatsapp.exe"
    } else {
        "nyxs-whatsapp"
    }
}

/// The helper bundled with the app, or the one `npm run whatsapp:build` (or `tauri dev`) just made
/// in the source tree, first while developing since the resource copy can lag behind it.
fn helper_binary(app: &AppHandle) -> Result<PathBuf, String> {
    let name = binary_name();
    let mut candidates = Vec::new();
    if cfg!(debug_assertions) {
        candidates.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("whatsapp")
                .join("dist")
                .join(name),
        );
    }
    if let Ok(res) = app.path().resource_dir() {
        candidates.push(res.join("whatsapp").join("dist").join(name));
    }
    candidates
        .into_iter()
        .find(|p| p.is_file())
        .ok_or_else(|| "This copy of Nyxs has no WhatsApp helper (nyxs-whatsapp).".to_string())
}

fn data_dir() -> Result<PathBuf, String> {
    crate::project_paths::home_dir()
        .map(|h| h.join(".nyxs").join("whatsapp"))
        .ok_or_else(|| "Couldn't determine the user's home directory".to_string())
}

fn fail_all(pending: &Pending, why: &str) {
    let waiting: Vec<_> = pending.lock().unwrap().drain().collect();
    for (_, tx) in waiting {
        let _ = tx.send(Err(why.to_string()));
    }
}

fn spawn(app: &AppHandle) -> Result<Helper, String> {
    let bin = helper_binary(app)?;
    let built = modified(&bin);
    let dir = data_dir()?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    let mut cmd = Command::new(&bin);
    cmd.arg("--data")
        .arg(&dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    crate::agent::hide_console(&mut cmd);
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Couldn't start the WhatsApp helper: {e}"))?;
    let stdin = child
        .stdin
        .take()
        .ok_or("The WhatsApp helper has no stdin")?;
    let stdout = child
        .stdout
        .take()
        .ok_or("The WhatsApp helper has no stdout")?;
    let stderr = child.stderr.take();
    let pending: Pending = Arc::new(Mutex::new(HashMap::new()));

    let reader_pending = pending.clone();
    let reader_app = app.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            let Ok(msg) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if let Some(id) = msg.get("id").and_then(Value::as_u64) {
                if let Some(tx) = reader_pending.lock().unwrap().remove(&id) {
                    let answer = match msg.get("error").and_then(Value::as_str) {
                        Some(e) => Err(e.to_string()),
                        None => Ok(msg.get("result").cloned().unwrap_or(Value::Null)),
                    };
                    let _ = tx.send(answer);
                }
            } else if msg.get("event").is_some() {
                let _ = reader_app.emit("whatsapp-event", msg);
            }
        }
        // The helper is gone (crashed, killed, or stopped): nobody will answer what's waiting.
        fail_all(&reader_pending, "The WhatsApp helper stopped.");
        let _ = reader_app.emit(
            "whatsapp-event",
            json!({ "event": "state", "state": "stopped" }),
        );
    });
    if let Some(stderr) = stderr {
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                log::warn!("whatsapp helper: {line}");
            }
        });
    }
    Ok(Helper {
        child,
        stdin,
        pending,
        bin,
        built,
    })
}

/// Sends one request to the helper, starting it first if it isn't running, and waits for its
/// answer.
fn call(app: &AppHandle, method: &str, params: Value) -> Result<Value, String> {
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = mpsc::channel();
    let pending = {
        let mut guard = HELPER.lock().unwrap();
        let usable = guard
            .as_mut()
            .is_some_and(|h| matches!(h.child.try_wait(), Ok(None)) && !h.replaced());
        if !usable {
            if let Some(old) = guard.take() {
                old.stop();
            }
            *guard = Some(spawn(app)?);
        }
        let helper = guard.as_mut().expect("started above");
        helper.pending.lock().unwrap().insert(id, tx);
        let line = json!({ "id": id, "method": method, "params": params }).to_string() + "\n";
        if let Err(e) = helper
            .stdin
            .write_all(line.as_bytes())
            .and_then(|_| helper.stdin.flush())
        {
            helper.pending.lock().unwrap().remove(&id);
            return Err(format!("Couldn't reach the WhatsApp helper: {e}"));
        }
        helper.pending.clone()
    };
    match rx.recv_timeout(CALL_TIMEOUT) {
        Ok(answer) => answer,
        Err(_) => {
            pending.lock().unwrap().remove(&id);
            Err("The WhatsApp helper didn't answer in time.".to_string())
        }
    }
}

fn stop() {
    if let Some(helper) = HELPER.lock().unwrap().take() {
        helper.stop();
    }
}

/// One request to the helper: `status`, `connect` (pairing sends `qr` events), `chats`,
/// `messages`, `search`, `send` (one approved reply) or `logout`.
#[tauri::command]
pub async fn whatsapp_call(
    app: AppHandle,
    method: String,
    params: Option<Value>,
) -> Result<Value, String> {
    if !METHODS.contains(&method.as_str()) {
        return Err(format!("Unknown WhatsApp method: {method}"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        call(&app, &method, params.unwrap_or_else(|| json!({})))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Stops the helper without unlinking: the device stays paired and reconnects next time.
#[tauri::command]
pub async fn whatsapp_stop() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(stop)
        .await
        .map_err(|e| e.to_string())
}

/// Unlinks this computer from the user's WhatsApp and deletes the session and every message
/// copied here.
#[tauri::command]
pub async fn whatsapp_forget(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let paired = data_dir()
            .map(|d| d.join("session.db").is_file())
            .unwrap_or(false);
        if paired {
            if let Err(e) = call(&app, "logout", json!({})) {
                log::warn!("whatsapp logout: {e}");
            }
        }
        stop();
        let dir = data_dir()?;
        if dir.exists() {
            std::fs::remove_dir_all(&dir)
                .map_err(|e| format!("Couldn't delete {}: {e}", dir.display()))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_known_methods_are_allowed() {
        // One way to send (a single approved reply); nothing that deletes, reacts or broadcasts.
        assert_eq!(
            METHODS,
            &["status", "connect", "chats", "messages", "search", "send", "logout"]
        );
    }
}
