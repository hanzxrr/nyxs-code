use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use super::server::{LspServer, ServerState};

type Key = (String, String);

static SERVERS: OnceLock<Mutex<HashMap<Key, Arc<LspServer>>>> = OnceLock::new();
/// One lock per server being started, so a slow or stuck start (up to the 60 s `initialize`
/// timeout) holds back only calls for that same server, not every language and folder.
static STARTING: OnceLock<Mutex<HashMap<Key, Arc<Mutex<()>>>>> = OnceLock::new();
/// Servers that failed to start, and when: tried again only after `RETRY_AFTER`, instead of
/// every Edit waiting for the same failure again.
static FAILED: OnceLock<Mutex<HashMap<Key, (Instant, String)>>> = OnceLock::new();
/// Servers closed for being idle, kept only so the next one for that folder and language opens
/// the files they had open (like a restart after a crash).
static RESTING: OnceLock<Mutex<HashMap<Key, Arc<LspServer>>>> = OnceLock::new();

/// tsserver or rust-analyzer can hold 0.5 to 2 GB for a project, so one nobody asked anything
/// for this long is closed. `ensure` starts it again on the next edit, hover or lookup.
const IDLE: Duration = Duration::from_secs(15 * 60);
const IDLE_CHECK_EVERY: Duration = Duration::from_secs(60);

#[cfg(not(test))]
const RETRY_AFTER: Duration = Duration::from_secs(60);
#[cfg(test)]
const RETRY_AFTER: Duration = Duration::from_millis(300);

/// A server that isn't installed yet isn't a failure to remember: installing it comes next.
const NOT_INSTALLED: &str = "LSP_NOT_INSTALLED:";

fn servers() -> &'static Mutex<HashMap<Key, Arc<LspServer>>> {
    SERVERS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn failed() -> &'static Mutex<HashMap<Key, (Instant, String)>> {
    FAILED.get_or_init(|| Mutex::new(HashMap::new()))
}

fn start_lock(key: &Key) -> Arc<Mutex<()>> {
    let mut locks = STARTING
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    locks.entry(key.clone()).or_default().clone()
}

fn resting() -> std::sync::MutexGuard<'static, HashMap<Key, Arc<LspServer>>> {
    RESTING
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// Touched under the map's lock, so the idle watch never closes a server a caller just took.
fn live(key: &Key) -> Option<Arc<LspServer>> {
    let map = servers().lock().ok()?;
    let server = map
        .get(key)
        .filter(|s| !matches!(s.state(), ServerState::Crashed(_)))?;
    server.touch();
    Some(server.clone())
}

/// The keys of what was last used `idle` ago or longer.
fn idle_keys<V>(all: &HashMap<Key, V>, used: impl Fn(&V) -> Instant, idle: Duration) -> Vec<Key> {
    all.iter()
        .filter(|(_, v)| used(v).elapsed() >= idle)
        .map(|(k, _)| k.clone())
        .collect()
}

/// Closes the servers left idle, from a thread that lasts while any is running.
fn watch_idle() {
    static WATCHING: AtomicBool = AtomicBool::new(false);
    if WATCHING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(|| loop {
        std::thread::sleep(IDLE_CHECK_EVERY);
        let (idle, done) = {
            let mut map = servers().lock().unwrap_or_else(|e| e.into_inner());
            let keys = idle_keys(&map, |s| s.last_used(), IDLE);
            let mut resting = resting();
            let idle: Vec<(Key, Arc<LspServer>)> = keys
                .into_iter()
                .filter_map(|k| map.remove(&k).map(|s| (k, s)))
                .inspect(|(k, s)| {
                    // Before the map is let go, so a start right after reopens its files.
                    resting.insert(k.clone(), s.clone());
                })
                .collect();
            let done = map.is_empty();
            if done {
                // Said with the map held: whoever lists one next starts another watch.
                WATCHING.store(false, Ordering::SeqCst);
            }
            (idle, done)
        };
        for (key, server) in idle {
            log::info!("lsp: closing the idle {} server of {}", key.1, key.0);
            server.shutdown();
        }
        if done {
            return;
        }
    });
}

fn recent_failure(key: &Key) -> Option<String> {
    let mut map = failed().lock().unwrap_or_else(|e| e.into_inner());
    match map.get(key) {
        Some((at, msg)) if at.elapsed() < RETRY_AFTER => Some(msg.clone()),
        Some(_) => {
            map.remove(key);
            None
        }
        None => None,
    }
}

pub fn ensure(workspace: &str, language: &str) -> Result<Arc<LspServer>, String> {
    let key = (workspace.to_string(), language.to_string());
    if let Some(server) = live(&key) {
        return Ok(server);
    }
    ensure_with(&key, || LspServer::spawn(workspace, language))
}

/// Starts the server for `key` with `spawn` unless another call is already starting it (then
/// waits for that one) or it failed a moment ago (then answers that failure at once).
fn ensure_with<F>(key: &Key, spawn: F) -> Result<Arc<LspServer>, String>
where
    F: FnOnce() -> Result<Arc<LspServer>, String>,
{
    if let Some(msg) = recent_failure(key) {
        return Err(msg);
    }
    let lock = start_lock(key);
    let _starting = lock.lock().unwrap_or_else(|e| e.into_inner());
    // The call that held the lock may have started it meanwhile.
    if let Some(server) = live(key) {
        return Ok(server);
    }
    if let Some(msg) = recent_failure(key) {
        return Err(msg);
    }
    let result = spawn();
    match &result {
        // Listed before the lock is let go, so a call waiting on it finds it instead of
        // starting a second one.
        Ok(server) => {
            let previous = servers().lock().ok().and_then(|mut map| {
                let crashed = map.insert(key.clone(), server.clone());
                let rested = resting().remove(key);
                crashed.or(rested)
            });
            // A restart after a crash or an idle close: the new server gets the files the old
            // one had open.
            if let Some(previous) = previous {
                server.reopen_from(&previous);
            }
            watch_idle();
        }
        Err(msg) if !msg.starts_with(NOT_INSTALLED) => {
            if let Ok(mut map) = failed().lock() {
                map.insert(key.clone(), (Instant::now(), msg.clone()));
            }
        }
        Err(_) => {}
    }
    result
}

/// Forgets the start failures of `language` (or of every language): after installing a server,
/// the next call should try it right away.
pub fn forget_failures(language: Option<&str>) {
    if let Ok(mut map) = failed().lock() {
        map.retain(|(_, lang), _| language.is_some_and(|l| l != lang));
    }
}

pub fn get(workspace: &str, language: &str) -> Option<Arc<LspServer>> {
    let key = (workspace.to_string(), language.to_string());
    let server = servers().lock().ok()?.get(&key).cloned()?;
    server.touch();
    Some(server)
}

pub fn dispose_workspace(workspace: &str) -> u32 {
    let to_kill: Vec<Arc<LspServer>> = {
        let mut map = match servers().lock() {
            Ok(m) => m,
            Err(_) => return 0,
        };
        let keys: Vec<Key> = map
            .keys()
            .filter(|(ws, _)| ws == workspace)
            .cloned()
            .collect();
        keys.into_iter().filter_map(|k| map.remove(&k)).collect()
    };
    if let Ok(mut map) = failed().lock() {
        map.retain(|(ws, _), _| ws != workspace);
    }
    resting().retain(|(ws, _), _| ws != workspace);
    let n = to_kill.len() as u32;
    for server in to_kill {
        server.shutdown();
    }
    n
}

pub fn dispose_all() -> u32 {
    let to_kill: Vec<Arc<LspServer>> = {
        let mut map = match servers().lock() {
            Ok(m) => m,
            Err(_) => return 0,
        };
        map.drain().map(|(_, v)| v).collect()
    };
    forget_failures(None);
    resting().clear();
    let n = to_kill.len() as u32;
    for server in to_kill {
        server.shutdown();
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::mpsc;

    fn key(tag: &str) -> Key {
        (format!("E:/registry-test-{tag}"), "rust".to_string())
    }

    #[test]
    fn a_failed_start_is_answered_at_once_until_it_may_be_tried_again() {
        let k = key("cooldown");
        let tries = AtomicUsize::new(0);
        let spawn = || -> Result<Arc<LspServer>, String> {
            tries.fetch_add(1, Ordering::SeqCst);
            Err("initialize timed out".into())
        };
        assert!(ensure_with(&k, spawn).is_err());
        assert_eq!(
            ensure_with(&k, spawn).err(),
            Some("initialize timed out".to_string())
        );
        assert_eq!(tries.load(Ordering::SeqCst), 1);
        std::thread::sleep(RETRY_AFTER + Duration::from_millis(50));
        assert!(ensure_with(&k, spawn).is_err());
        assert_eq!(tries.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn only_what_nobody_used_for_the_idle_time_is_closed() {
        let ago = |d: Duration| Instant::now().checked_sub(d);
        // A PC just started has no instant that old.
        let (Some(old), Some(recent)) = (ago(IDLE), ago(IDLE / 2)) else {
            return;
        };
        let all = HashMap::from([(key("old"), old), (key("recent"), recent)]);
        assert_eq!(idle_keys(&all, |at| *at, IDLE), vec![key("old")]);
    }

    #[test]
    fn a_server_that_isnt_installed_is_tried_again_right_away() {
        let k = key("missing");
        let tries = AtomicUsize::new(0);
        let spawn = || -> Result<Arc<LspServer>, String> {
            tries.fetch_add(1, Ordering::SeqCst);
            Err(format!("{NOT_INSTALLED}rust"))
        };
        let _ = ensure_with(&k, spawn);
        let _ = ensure_with(&k, spawn);
        assert_eq!(tries.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn a_stuck_start_doesnt_hold_back_other_servers() {
        let (release, wait) = mpsc::channel::<()>();
        let stuck = key("stuck");
        let blocker = std::thread::spawn(move || {
            ensure_with(&stuck, || -> Result<Arc<LspServer>, String> {
                let _ = wait.recv_timeout(Duration::from_secs(5));
                Err("gave up".into())
            })
        });
        std::thread::sleep(Duration::from_millis(50));
        let started = Instant::now();
        let other = ensure_with(&key("other"), || -> Result<Arc<LspServer>, String> {
            Err(format!("{NOT_INSTALLED}rust"))
        });
        let waited = started.elapsed();
        let _ = release.send(());
        let _ = blocker.join();
        assert!(other.is_err());
        assert!(waited < Duration::from_secs(1), "waited {waited:?}");
    }
}
