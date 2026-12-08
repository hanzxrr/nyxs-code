//! Keeping Codex's ChatGPT sign-in fresh, the way `ensure_fresh_login` keeps Claude's. Codex
//! renews its access token about two days before it expires, in whichever process needs it
//! first, and every renewal rotates the refresh token. Nyxs starts many short Codex processes
//! (a turn, the model list, the plan limits) and ends them as soon as it has its answer: one
//! ended after OpenAI rotated the token but before Codex saved the new one leaves `auth.json`
//! with a spent token, and Codex then answers "Your access token could not be refreshed.
//! Please log out and sign in again." So when a renewal is near, Nyxs renews first, in one
//! process it lets finish, while no other Nyxs (the installed app and the one in development
//! share the sign-in) does the same.

use super::cli_process::spawn_tied;
use super::login_lock::{login_lock_path, FileLock};
use super::*;
use serde_json::{json, Value};

/// Codex renews eight days after the last renewal, on a ten-day token: Nyxs renews from seven
/// days on (three days left), so the short processes it starts never have to.
const RENEW_WITHIN_MS: i64 = 3 * 24 * 60 * 60 * 1000;
/// Another Nyxs renewing holds the lock this long at most (its request's timeout and exit).
const LOCK_WAIT: Duration = Duration::from_secs(100);
const RENEW_TIMEOUT: Duration = Duration::from_secs(60);
const EXIT_GRACE: Duration = Duration::from_secs(30);
const ACCOUNT_READ_ID: i64 = 2;

static RENEWING: Mutex<()> = Mutex::new(());

pub(crate) fn codex_home() -> Result<PathBuf, String> {
    Ok(std::env::var_os("CODEX_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or(home_dir()?.join(".codex")))
}

/// When a JWT expires (its `exp` claim), in ms. Only read, never trusted: it's Codex's own token.
pub(crate) fn jwt_expiry_ms(jwt: &str) -> Option<i64> {
    use base64::Engine;
    let payload = jwt.split('.').nth(1)?.trim_end_matches('=');
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload)
        .ok()?;
    let claims: Value = serde_json::from_slice(&bytes).ok()?;
    claims.get("exp")?.as_i64().map(|s| s * 1000)
}

/// When the access token of a ChatGPT sign-in (Codex's `auth.json`) expires. None for an API
/// key or a token that isn't a JWT.
pub(crate) fn codex_access_expiry_ms(auth: &Value) -> Option<i64> {
    jwt_expiry_ms(auth.get("tokens")?.get("access_token")?.as_str()?)
}

/// Whether Codex would renew this sign-in soon: a ChatGPT one, renewable, whose access token
/// has less than `RENEW_WITHIN_MS` left.
fn renewal_due(auth: &Value, now_ms: i64) -> bool {
    let renewable = auth
        .get("tokens")
        .and_then(|t| t.get("refresh_token"))
        .and_then(Value::as_str)
        .is_some_and(|t| !t.is_empty());
    renewable && codex_access_expiry_ms(auth).is_some_and(|exp| exp - now_ms < RENEW_WITHIN_MS)
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn live_renewal_due() -> bool {
    let Ok(home) = codex_home() else {
        return false;
    };
    fs::read(home.join("auth.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .is_some_and(|auth| renewal_due(&auth, now_ms()))
}

/// Renews Codex's sign-in when a renewal is near, before Nyxs starts a Codex process.
/// `command` builds the `codex` command (its environment as Nyxs runs it).
pub(crate) fn ensure_fresh_codex_login(command: impl FnOnce() -> Command) {
    if !live_renewal_due() {
        return;
    }
    let _guard = RENEWING.lock().unwrap_or_else(|e| e.into_inner());
    // Without the lock (another Nyxs stuck), the check below still keeps it to one renewal
    // per change of the file.
    let _lock = login_lock_path("codex")
        .ok()
        .and_then(|path| FileLock::acquire(&path, LOCK_WAIT));
    // Whoever held the lock may have just renewed it.
    if !live_renewal_due() {
        return;
    }
    let _ = renew(command());
}

/// One `codex app-server` that asks for a renewal (`account/read` with `refreshToken`, which
/// renews before it answers), then is left to exit on its own once its input closes.
fn renew(mut cmd: Command) -> Result<(), String> {
    cmd.arg("app-server")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = spawn_tied(&mut cmd).map_err(|e| e.to_string())?;
    let mut stdin = child.stdin.take().ok_or("No stdin from Codex")?;
    let stdout = child.stdout.take().ok_or("No stdout from Codex")?;
    let (tx, rx) = std::sync::mpsc::channel::<i64>();
    // Keeps draining stdout until Codex exits: a closed pipe could break it while it saves.
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(id) = serde_json::from_str::<Value>(&line)
                .ok()
                .and_then(|msg| msg.get("id").and_then(Value::as_i64))
            {
                let _ = tx.send(id);
            }
        }
    });
    let initialize = json!({ "id": 1, "method": "initialize", "params": { "clientInfo": {
        "name": "nyxs", "title": "Nyxs", "version": env!("CARGO_PKG_VERSION") } } });
    let deadline = Instant::now() + RENEW_TIMEOUT;
    let answered = |want: i64| loop {
        let left = deadline.saturating_duration_since(Instant::now());
        match rx.recv_timeout(left) {
            Ok(id) if id == want => break true,
            Ok(_) => {}
            Err(_) => break false,
        }
    };
    let asked = writeln!(stdin, "{initialize}").and_then(|_| stdin.flush()).is_ok()
        && answered(1)
        && writeln!(stdin, "{}", json!({ "method": "initialized", "params": {} }))
            .and_then(|_| {
                writeln!(
                    stdin,
                    "{}",
                    json!({ "id": ACCOUNT_READ_ID, "method": "account/read", "params": { "refreshToken": true } })
                )
            })
            .and_then(|_| stdin.flush())
            .is_ok()
        && answered(ACCOUNT_READ_ID);
    drop(stdin);
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() < EXIT_GRACE => {
                std::thread::sleep(Duration::from_millis(100))
            }
            _ => {
                kill_tree(&mut child);
                let _ = child.wait();
                break;
            }
        }
    }
    if asked {
        Ok(())
    } else {
        Err("Codex didn't answer the renewal".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;

    fn jwt(claims: Value) -> String {
        let body = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(claims.to_string());
        format!("e30.{body}.sig")
    }

    fn auth(exp_s: i64, refresh: &str) -> Value {
        json!({ "auth_mode": "chatgpt", "tokens": {
            "access_token": jwt(json!({ "exp": exp_s })),
            "refresh_token": refresh,
        } })
    }

    #[test]
    fn renews_only_a_chatgpt_sign_in_close_to_expiring() {
        let day = 24 * 60 * 60;
        let now_s = 1_800_000_000;
        let now = now_s * 1000;
        // Fresh (ten days left), and close (two days left, or already expired).
        assert!(!renewal_due(&auth(now_s + 10 * day, "rt"), now));
        assert!(renewal_due(&auth(now_s + 2 * day, "rt"), now));
        assert!(renewal_due(&auth(now_s - day, "rt"), now));
        // Nothing to renew with, an API key, or a token that isn't a JWT.
        assert!(!renewal_due(&auth(now_s - day, ""), now));
        assert!(!renewal_due(&json!({ "OPENAI_API_KEY": "sk-x" }), now));
        assert!(!renewal_due(
            &json!({ "tokens": { "access_token": "opaque", "refresh_token": "rt" } }),
            now
        ));
    }
}
