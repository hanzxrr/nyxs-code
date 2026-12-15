//! Finding the Claude Code CLI, its version and login, updating it, and opening a terminal to
//! install it or sign in.

use super::probe::{ensure_fresh_login, SPAWN_REFRESH_MARGIN_MS};
use crate::agent::cli_process::{await_readers, spawn_tied, StreamCapture, EXIT_DRAIN_GRACE};
use crate::agent::*;
use crate::error::CmdError;

const ENV_STRIP: [&str; 3] = ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "ANTHROPIC_API_KEY"];
pub(super) const PROBE_TIMEOUT: Duration = Duration::from_secs(20);
const UPDATE_TIMEOUT: Duration = Duration::from_secs(900);

#[cfg(target_os = "windows")]
const BINARY_NAMES: [&str; 2] = ["claude.exe", "claude.cmd"];
#[cfg(not(target_os = "windows"))]
const BINARY_NAMES: [&str; 1] = ["claude"];

#[cfg(target_os = "windows")]
const PATH_SEPARATOR: char = ';';
#[cfg(not(target_os = "windows"))]
const PATH_SEPARATOR: char = ':';

fn known_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(home) = home_dir() {
        dirs.push(home.join(".local").join("bin"));
        #[cfg(not(target_os = "windows"))]
        {
            dirs.push(home.join(".claude").join("local"));
            dirs.push(home.join(".npm-global").join("bin"));
            dirs.push(home.join(".bun").join("bin"));
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            dirs.push(PathBuf::from(appdata).join("npm"));
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            dirs.push(
                PathBuf::from(local)
                    .join("Microsoft")
                    .join("WinGet")
                    .join("Links"),
            );
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
        dirs.push(PathBuf::from("/usr/bin"));
    }
    dirs
}

pub(crate) fn locate_claude() -> Option<PathBuf> {
    let from_path = login_path()
        .map(|p| {
            p.split(PATH_SEPARATOR)
                .filter(|s| !s.trim().is_empty())
                .map(PathBuf::from)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    from_path
        .into_iter()
        .chain(known_dirs())
        .flat_map(|dir| BINARY_NAMES.iter().map(move |name| dir.join(name)))
        .filter(|candidate| candidate.is_file())
        .find_map(|candidate| runnable(&candidate))
}

/// What to run for a `claude` found on disk: npm's `claude.cmd` only starts its package's
/// `claude.exe` through cmd.exe, so that exe itself, with no cmd in between. When an update cut
/// short left the package without it, it is put back; if it can't be, this install is skipped,
/// as running it only got cmd's "no se reconoce como un comando interno o externo".
fn runnable(candidate: &Path) -> Option<PathBuf> {
    let Some(exe) = npm_package_exe(candidate) else {
        return Some(candidate.to_path_buf());
    };
    if exe.is_file() || restore_npm_exe(&exe) {
        Some(exe)
    } else {
        None
    }
}

/// The `bin\claude.exe` of the package npm's `claude.cmd` shim runs, when it is one.
fn npm_package_exe(shim: &Path) -> Option<PathBuf> {
    if !shim.file_name()?.eq_ignore_ascii_case("claude.cmd") {
        return None;
    }
    let package = shim
        .parent()?
        .join("node_modules")
        .join("@anthropic-ai")
        .join("claude-code");
    package
        .is_dir()
        .then(|| package.join("bin").join("claude.exe"))
}

/// Puts the npm package's `bin\claude.exe` back. `claude update` renames the running exe to
/// `claude.exe.old.<ms>` before npm installs the new version; when npm then fails (another
/// claude.exe still running holds the folder), the package is left without one. The platform
/// package's binary is the one npm's own install links there (install.cjs); else the newest
/// `.old` one is renamed back.
fn restore_npm_exe(exe: &Path) -> bool {
    let (Some(bin), Some(package)) = (exe.parent(), exe.parent().and_then(Path::parent)) else {
        return false;
    };
    let scope = package.parent();
    let platform = ["claude-code-win32-x64", "claude-code-win32-arm64"]
        .iter()
        .flat_map(|name| {
            [
                Some(
                    package
                        .join("node_modules")
                        .join("@anthropic-ai")
                        .join(name),
                ),
                scope.map(|s| s.join(name)),
            ]
        })
        .flatten()
        .map(|dir| dir.join("claude.exe"))
        .find(|p| p.is_file());
    if let Some(src) = platform {
        if std::fs::hard_link(&src, exe).is_ok() {
            return true;
        }
        let partial = exe.with_extension("exe.partial");
        let copied =
            std::fs::copy(&src, &partial).is_ok() && std::fs::rename(&partial, exe).is_ok();
        let _ = std::fs::remove_file(&partial);
        if copied {
            return true;
        }
    }
    let newest_old = std::fs::read_dir(bin)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let stamp = name.strip_prefix("claude.exe.old.")?.parse::<u64>().ok()?;
            Some((stamp, entry.path()))
        })
        .max_by_key(|(stamp, _)| *stamp);
    newest_old.is_some_and(|(_, old)| std::fs::rename(old, exe).is_ok())
}

pub(super) fn base_command(bin: &Path) -> Command {
    let mut cmd = Command::new(bin);
    apply_login_env(&mut cmd);
    for key in ENV_STRIP {
        cmd.env_remove(key);
    }
    hide_console(&mut cmd);
    #[cfg(not(target_os = "windows"))]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    cmd
}

fn run_probe(bin: &Path, args: &[&str]) -> Option<String> {
    let mut cmd = base_command(bin);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = spawn_tied(&mut cmd).ok()?;
    let out = StreamCapture::start(child.stdout.take()?);
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() < PROBE_TIMEOUT => {
                std::thread::sleep(Duration::from_millis(40))
            }
            _ => {
                kill_tree(&mut child);
                let _ = child.wait();
                return None;
            }
        }
    }
    await_readers([out.reader()], EXIT_DRAIN_GRACE);
    Some(out.take())
}

/// Runs the CLI to completion and returns its output, with stderr preferred when it fails.
/// Unlike `run_probe` the timeout is the caller's, since updating downloads a new binary.
fn run_to_end(bin: &Path, args: &[&str], timeout: Duration) -> Result<String, CmdError> {
    let mut cmd = base_command(bin);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child =
        spawn_tied(&mut cmd).map_err(|e| CmdError::cli_start_failed("Claude Code", e))?;
    let out = StreamCapture::start(child.stdout.take().ok_or("No stdout from Claude Code")?);
    let err = StreamCapture::start(child.stderr.take().ok_or("No stderr from Claude Code")?);
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if start.elapsed() < timeout => std::thread::sleep(Duration::from_millis(80)),
            _ => {
                kill_tree(&mut child);
                let _ = child.wait();
                return Err(CmdError::cli_no_response("Claude Code"));
            }
        }
    };
    await_readers([out.reader(), err.reader()], EXIT_DRAIN_GRACE);
    let (out, err) = (out.take(), err.take());
    if status.success() {
        Ok(out)
    } else if err.trim().is_empty() {
        Err(out.into())
    } else {
        Err(err.into())
    }
}

/// Updates the CLI with its own updater, returning what it printed.
#[tauri::command]
pub async fn claude_code_update() -> Result<String, CmdError> {
    tauri::async_runtime::spawn_blocking(|| {
        let bin = locate_claude().ok_or_else(|| CmdError::cli_not_installed("Claude Code"))?;
        ensure_fresh_login(SPAWN_REFRESH_MARGIN_MS);
        run_to_end(&bin, &["update"], UPDATE_TIMEOUT)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeCodeStatus {
    installed: bool,
    path: Option<String>,
    version: Option<String>,
    logged_in: bool,
    auth: Option<serde_json::Value>,
}

fn status_blocking() -> ClaudeCodeStatus {
    let Some(bin) = locate_claude() else {
        return ClaudeCodeStatus {
            installed: false,
            path: None,
            version: None,
            logged_in: false,
            auth: None,
        };
    };
    let version = run_probe(&bin, &["--version"])
        .and_then(|out| out.split_whitespace().next().map(str::to_string));
    let auth = run_probe(&bin, &["auth", "status", "--json"])
        .and_then(|out| serde_json::from_str::<serde_json::Value>(out.trim()).ok());
    let logged_in = auth
        .as_ref()
        .and_then(|a| a.get("loggedIn"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    ClaudeCodeStatus {
        installed: true,
        path: Some(bin.to_string_lossy().into_owned()),
        version,
        logged_in,
        auth,
    }
}

#[tauri::command]
pub async fn claude_code_status() -> Result<ClaudeCodeStatus, String> {
    tauri::async_runtime::spawn_blocking(status_blocking)
        .await
        .map_err(|e| e.to_string())
}

#[cfg(target_os = "windows")]
fn terminal_script(action: &str, bin: Option<&Path>) -> Option<String> {
    match (action, bin) {
        ("login", Some(bin)) => {
            let quoted = bin.to_string_lossy().replace('\'', "''");
            Some(format!("& '{quoted}' auth login"))
        }
        _ => None,
    }
}

#[cfg(not(target_os = "windows"))]
fn terminal_script(action: &str, bin: Option<&Path>) -> Option<String> {
    match (action, bin) {
        ("login", Some(bin)) => {
            let quoted = bin.to_string_lossy().replace('\'', "'\\''");
            Some(format!("'{quoted}' auth login"))
        }
        _ => None,
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn open_terminal(script: &str) -> Result<(), CmdError> {
    use std::os::windows::process::CommandExt;
    const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;
    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoExit", "-NoLogo", "-Command", script]);
    cmd.creation_flags(CREATE_NEW_CONSOLE);
    cmd.spawn()
        .map(|_| ())
        .map_err(CmdError::terminal_open_failed)
}

/// Opens Terminal on a throwaway `.command` file instead of scripting it with AppleScript:
/// the signed (hardened runtime) app has no Apple Events entitlement, so macOS refused
/// `osascript … tell application "Terminal"` without asking (-1743) while the spawn still
/// succeeded, and the sign-in never opened. Opening a document needs no such permission, and
/// `open` reports a failure.
#[cfg(target_os = "macos")]
pub(crate) fn open_terminal(script: &str) -> Result<(), CmdError> {
    use std::os::unix::fs::PermissionsExt;
    let file = std::env::temp_dir().join(format!(
        "nyxs-{}-{}.command",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default()
    ));
    std::fs::write(&file, command_file(script, login_path().as_deref()))
        .map_err(CmdError::terminal_open_failed)?;
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o700))
        .map_err(CmdError::terminal_open_failed)?;
    let status = Command::new("/usr/bin/open")
        .args(["-a", "Terminal"])
        .arg(&file)
        .status()
        .map_err(CmdError::terminal_open_failed)?;
    if status.success() {
        Ok(())
    } else {
        let _ = std::fs::remove_file(&file);
        Err(CmdError::terminal_open_failed(format!(
            "open exited with {status}"
        )))
    }
}

/// The `.command` file Terminal runs: it deletes itself, runs `script` with the PATH Nyxs found
/// the CLI with (Terminal starts it outside the login shell, where Homebrew's node may be
/// missing), then leaves the user's own shell open, as a typed command would.
#[cfg(any(target_os = "macos", test))]
fn command_file(script: &str, path: Option<&str>) -> String {
    let mut out = String::from("#!/bin/sh\nrm -f \"$0\"\n");
    if let Some(path) = path.filter(|p| !p.is_empty()) {
        out.push_str(&format!("export PATH='{}'\n", path.replace('\'', "'\\''")));
    }
    out.push_str(script);
    out.push_str("\nexec \"${SHELL:-/bin/zsh}\" -l\n");
    out
}

#[cfg(all(unix, not(target_os = "macos")))]
pub(crate) fn open_terminal(script: &str) -> Result<(), CmdError> {
    let full = format!("{script}; exec bash");
    let terminals: [(&str, &[&str]); 7] = [
        ("x-terminal-emulator", &["-e"]),
        ("gnome-terminal", &["--"]),
        ("konsole", &["-e"]),
        ("xfce4-terminal", &["-x"]),
        ("kitty", &[]),
        ("alacritty", &["-e"]),
        ("xterm", &["-e"]),
    ];
    for (term, prefix) in terminals {
        let mut cmd = Command::new(term);
        cmd.args(prefix).args(["bash", "-lc", &full]);
        if cmd.spawn().is_ok() {
            return Ok(());
        }
    }
    Err(CmdError::terminal_not_found())
}

#[tauri::command(async)]
pub fn claude_code_open_terminal(action: String) -> Result<(), CmdError> {
    let bin = locate_claude();
    if action == "login" && bin.is_none() {
        return Err(CmdError::cli_not_installed("Claude Code"));
    }
    let script = terminal_script(&action, bin.as_deref())
        .ok_or_else(|| format!("Unknown action: {action}"))?;
    open_terminal(&script)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_mac_terminal_file_runs_the_sign_in_with_the_cli_path_and_cleans_up() {
        let file = command_file(
            "'/opt/my bin/claude' auth login",
            Some("/opt/homebrew/bin:/it's"),
        );
        assert_eq!(
            file,
            "#!/bin/sh\nrm -f \"$0\"\nexport PATH='/opt/homebrew/bin:/it'\\''s'\n'/opt/my bin/claude' auth login\nexec \"${SHELL:-/bin/zsh}\" -l\n"
        );
        assert!(!command_file("x", None).contains("PATH"));
    }

    #[test]
    fn probing_and_updating_return_once_the_cli_exits_though_a_grandchild_keeps_its_pipes() {
        let (bin, args) = super::super::super::cli_process::exits_leaving_a_grandchild();
        let started = Instant::now();
        assert!(run_probe(&bin, &args).unwrap().contains("hi"));
        assert!(run_to_end(&bin, &args, PROBE_TIMEOUT)
            .unwrap()
            .contains("hi"));
        assert!(
            started.elapsed() < super::super::super::cli_process::GRANDCHILD_LIMIT,
            "waited for the grandchild"
        );
    }

    /// An npm prefix as `npm install -g @anthropic-ai/claude-code` leaves it on Windows.
    struct NpmPrefix(PathBuf);
    impl NpmPrefix {
        fn new(tag: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("nyxs-npm-{tag}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(dir.join("node_modules/@anthropic-ai/claude-code/bin"))
                .unwrap();
            std::fs::write(dir.join("claude.cmd"), "@ECHO off\n").unwrap();
            NpmPrefix(dir)
        }
        fn shim(&self) -> PathBuf {
            self.0.join("claude.cmd")
        }
        fn bin(&self) -> PathBuf {
            self.0.join("node_modules/@anthropic-ai/claude-code/bin")
        }
        fn platform(&self) -> PathBuf {
            self.0.join(
                "node_modules/@anthropic-ai/claude-code/node_modules/@anthropic-ai/claude-code-win32-x64",
            )
        }
    }
    impl Drop for NpmPrefix {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn npms_shim_runs_its_exe_directly() {
        let npm = NpmPrefix::new("direct");
        std::fs::write(npm.bin().join("claude.exe"), "exe").unwrap();
        assert_eq!(runnable(&npm.shim()), Some(npm.bin().join("claude.exe")));
        let other = npm.0.join("claude.exe");
        std::fs::write(&other, "native").unwrap();
        assert_eq!(runnable(&other), Some(other.clone()));
    }

    #[test]
    fn an_exe_an_update_left_out_is_put_back_from_the_platform_package() {
        let npm = NpmPrefix::new("platform");
        std::fs::create_dir_all(npm.platform()).unwrap();
        std::fs::write(npm.platform().join("claude.exe"), "2.1.347").unwrap();
        std::fs::write(npm.bin().join("claude.exe.old.1797365797042"), "older").unwrap();
        assert_eq!(runnable(&npm.shim()), Some(npm.bin().join("claude.exe")));
        assert_eq!(
            std::fs::read_to_string(npm.bin().join("claude.exe")).unwrap(),
            "2.1.347"
        );
    }

    #[test]
    fn without_the_platform_package_the_newest_old_exe_is_renamed_back() {
        let npm = NpmPrefix::new("old");
        std::fs::write(npm.bin().join("claude.exe.old.100"), "first").unwrap();
        std::fs::write(npm.bin().join("claude.exe.old.200"), "last").unwrap();
        assert_eq!(runnable(&npm.shim()), Some(npm.bin().join("claude.exe")));
        assert_eq!(
            std::fs::read_to_string(npm.bin().join("claude.exe")).unwrap(),
            "last"
        );
        assert!(!npm.bin().join("claude.exe.old.200").exists());
    }

    #[test]
    fn a_shim_with_nothing_to_run_is_skipped() {
        let npm = NpmPrefix::new("empty");
        assert_eq!(runnable(&npm.shim()), None);
    }
}
