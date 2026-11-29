//! Machines reached without SSH, whose standard input and output the helper runs over exactly
//! as over `ssh`: a WSL distro on this PC (host `wsl+<distro>`, through `wsl.exe -d <distro>`)
//! and a host the user defines by a command (host `cmd+<name>`: `docker exec -i web`,
//! `coder ssh dev {cmd}`). Their paths are `ssh://<host>/<path>` like any machine's, so the rest
//! of Nyxs treats them as remote machines.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Mutex;

use serde::Serialize;

pub const WSL_PREFIX: &str = "wsl+";
pub const COMMAND_PREFIX: &str = "cmd+";
/// In a host's command, where the helper's command goes as one argument (an ssh-like tool that
/// hands it to a shell). Without it, `sh -c <command>` is appended (an exec-like tool).
const CMD_SLOT: &str = "{cmd}";

/// How a host is reached.
#[derive(Debug, PartialEq)]
pub enum Transport {
    Ssh,
    Wsl(String),
    /// The command's words; empty when no command of that name is defined.
    Command(Vec<String>),
}

pub fn transport(host: &str) -> Transport {
    if let Some(distro) = host.strip_prefix(WSL_PREFIX) {
        return Transport::Wsl(distro.to_string());
    }
    if let Some(name) = host.strip_prefix(COMMAND_PREFIX) {
        let words = command_hosts()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(name)
            .map(|c| split_words(c))
            .unwrap_or_default();
        return Transport::Command(words);
    }
    Transport::Ssh
}

fn wsl_exe() -> PathBuf {
    #[cfg(windows)]
    {
        if let Ok(root) = std::env::var("SystemRoot") {
            let p = PathBuf::from(root).join(r"System32\wsl.exe");
            if p.is_file() {
                return p;
            }
        }
    }
    PathBuf::from("wsl.exe")
}

/// `words` with `remote` put in: in place of `{cmd}`, or as `sh -c <remote>` after them.
fn with_remote(words: &[String], remote: &str) -> Vec<String> {
    if words.iter().any(|w| w.contains(CMD_SLOT)) {
        return words.iter().map(|w| w.replace(CMD_SLOT, remote)).collect();
    }
    let mut argv = words.to_vec();
    argv.extend(["sh".to_string(), "-c".to_string(), remote.to_string()]);
    argv
}

/// The argv that runs `remote` (a shell command line) on a host that isn't reached over SSH;
/// None for an SSH one. A command host with no definition gets an argv that fails to start
/// with its name in it, so the error says which.
pub fn argv(host: &str, remote: &str) -> Option<Vec<String>> {
    match transport(host) {
        Transport::Ssh => None,
        Transport::Wsl(distro) => Some(vec![
            wsl_exe().to_string_lossy().to_string(),
            "-d".into(),
            distro,
            "-e".into(),
            "sh".into(),
            "-c".into(),
            remote.into(),
        ]),
        Transport::Command(words) if words.is_empty() => {
            Some(vec![format!("(no command is defined for {host})")])
        }
        Transport::Command(words) => Some(with_remote(&words, remote)),
    }
}

pub fn command(host: &str, remote: &str) -> Option<Command> {
    let argv = argv(host, remote)?;
    let mut cmd = Command::new(&argv[0]);
    cmd.args(&argv[1..]);
    super::ssh::hide_window(&mut cmd);
    Some(cmd)
}

/// A terminal's argv in `path` on a host that isn't reached over SSH; None for an SSH one.
/// `docker exec -i` (and podman's) gets `-t` too: a terminal needs one over there.
pub fn terminal_argv(host: &str, path: &str) -> Option<Vec<String>> {
    let shell = format!(
        "cd '{}' 2>/dev/null; exec \"${{SHELL:-/bin/sh}}\" -l",
        path.replace('\'', "'\\''")
    );
    match transport(host) {
        Transport::Ssh => None,
        Transport::Wsl(distro) => Some(vec![
            wsl_exe().to_string_lossy().to_string(),
            "-d".into(),
            distro,
            "--cd".into(),
            path.into(),
        ]),
        Transport::Command(words) if words.is_empty() => argv(host, &shell),
        Transport::Command(mut words) => {
            let tool = words[0].rsplit(['/', '\\']).next().unwrap_or("");
            let tool = tool.trim_end_matches(".exe");
            if matches!(tool, "docker" | "podman")
                && words.get(1).map(String::as_str) == Some("exec")
                && !words
                    .iter()
                    .any(|w| w == "-t" || w == "-it" || w == "-ti" || w == "--tty")
            {
                words.insert(2, "-t".into());
            }
            Some(with_remote(&words, &shell))
        }
    }
}

/// What went wrong, in words for the user, from what `wsl.exe` or a host's command printed.
pub fn explain_failure(host: &str, stderr: &str) -> Option<String> {
    let s = stderr.to_lowercase().replace('\0', "");
    match transport(host) {
        Transport::Ssh => None,
        Transport::Wsl(distro) => {
            if s.contains("no distribution") || s.contains("wsl_e_distro_not_found") {
                Some(format!(
                    "WSL has no distro named {distro}. `wsl -l` lists the ones installed."
                ))
            } else if s.contains("not installed")
                || s.contains("wsl_e_wsl_optional_component_required")
            {
                Some("WSL isn't installed on this PC (`wsl --install` installs it).".into())
            } else {
                None
            }
        }
        Transport::Command(words) if words.is_empty() => Some(format!(
            "No command is defined for {host}. Add the machine again with its command."
        )),
        Transport::Command(_) => None,
    }
}

/// The WSL distros on this PC (`wsl.exe -l -q`), the default first. None outside Windows or
/// without WSL.
pub fn wsl_distros() -> Vec<String> {
    if !cfg!(windows) {
        return Vec::new();
    }
    let mut cmd = Command::new(wsl_exe());
    cmd.args(["-l", "-q"]);
    super::ssh::hide_window(&mut cmd);
    match cmd.output() {
        Ok(out) if out.status.success() => parse_distros(&out.stdout),
        _ => Vec::new(),
    }
}

/// `wsl -l -q` writes UTF-16 (little endian) on Windows, one distro per line.
fn parse_distros(raw: &[u8]) -> Vec<String> {
    let text = if raw.len() >= 2
        && raw.iter().skip(1).step_by(2).filter(|b| **b == 0).count() * 2 >= raw.len() / 2
    {
        let units: Vec<u16> = raw
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_le_bytes(*c))
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(raw).to_string()
    };
    text.trim_start_matches('\u{feff}')
        .lines()
        .map(|l| l.trim().trim_matches('\0').to_string())
        .filter(|l| !l.is_empty() && super::uri::valid_host(l))
        .collect()
}

/// A shell-like split of a command line: spaces separate words, '…' and "…" keep them together.
fn split_words(line: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut cur = String::new();
    let mut quote: Option<char> = None;
    let mut started = false;
    for c in line.chars() {
        match quote {
            Some(q) if c == q => quote = None,
            Some(_) => cur.push(c),
            None if c == '\'' || c == '"' => {
                quote = Some(c);
                started = true;
            }
            None if c.is_whitespace() => {
                if started || !cur.is_empty() {
                    words.push(std::mem::take(&mut cur));
                    started = false;
                }
            }
            None => cur.push(c),
        }
    }
    if started || !cur.is_empty() {
        words.push(cur);
    }
    words
}

fn hosts_file() -> PathBuf {
    let home =
        std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap_or_default();
    PathBuf::from(home)
        .join(".nyxs")
        .join("remote")
        .join("command-hosts.json")
}

fn command_hosts() -> &'static Mutex<BTreeMap<String, String>> {
    static H: std::sync::OnceLock<Mutex<BTreeMap<String, String>>> = std::sync::OnceLock::new();
    H.get_or_init(|| {
        let map = std::fs::read_to_string(hosts_file())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        Mutex::new(map)
    })
}

fn write_hosts(map: &BTreeMap<String, String>) -> Result<(), String> {
    let path = hosts_file();
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

/// A name for a command host: letters, digits and `-`, from what the user called it.
fn host_name(name: &str, command: &str) -> String {
    let from = if name.trim().is_empty() {
        command
    } else {
        name
    };
    let mut out = String::new();
    for c in from.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    let out = out
        .trim_end_matches('-')
        .chars()
        .take(40)
        .collect::<String>();
    if out.is_empty() {
        "host".into()
    } else {
        out
    }
}

#[derive(Serialize)]
pub struct CommandHost {
    host: String,
    command: String,
}

/// Saves a host reached by `command` and returns its host (`cmd+<name>`). A host of that name
/// keeps it and gets the new command; its connection, if open, is closed.
pub fn save_command_host(name: &str, command: &str) -> Result<String, String> {
    let command = command.trim();
    let words = split_words(command);
    if words.is_empty() {
        return Err("Write the command that opens a shell's input and output on the machine, such as docker exec -i my-container.".into());
    }
    if words[0].starts_with('-') {
        return Err("The command must start with the program to run.".into());
    }
    let key = host_name(name, command);
    let host = format!("{COMMAND_PREFIX}{key}");
    let mut map = command_hosts().lock().unwrap_or_else(|e| e.into_inner());
    let before = map.insert(key, command.to_string());
    write_hosts(&map)?;
    drop(map);
    if before.is_some_and(|b| b != command) {
        super::disconnect(&host);
    }
    Ok(host)
}

pub fn remove_command_host(host: &str) {
    let Some(name) = host.strip_prefix(COMMAND_PREFIX) else {
        return;
    };
    let mut map = command_hosts().lock().unwrap_or_else(|e| e.into_inner());
    if map.remove(name).is_some() {
        let _ = write_hosts(&map);
    }
}

pub fn list_command_hosts() -> Vec<CommandHost> {
    command_hosts()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .map(|(name, command)| CommandHost {
            host: format!("{COMMAND_PREFIX}{name}"),
            command: command.clone(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_host_says_how_it_is_reached() {
        assert_eq!(transport("me@vps"), Transport::Ssh);
        assert_eq!(transport("wsl+Ubuntu"), Transport::Wsl("Ubuntu".into()));
        assert_eq!(
            transport("cmd+nyxs-test-missing"),
            Transport::Command(vec![])
        );
    }

    #[test]
    fn wsl_runs_the_helper_through_its_shell() {
        let argv = argv("wsl+Ubuntu", "\"$HOME/x\" serve").unwrap();
        assert_eq!(
            &argv[1..],
            ["-d", "Ubuntu", "-e", "sh", "-c", "\"$HOME/x\" serve"]
        );
        let term = terminal_argv("wsl+Ubuntu", "/home/me/app").unwrap();
        assert_eq!(&term[1..], ["-d", "Ubuntu", "--cd", "/home/me/app"]);
    }

    #[test]
    fn a_command_host_gets_sh_c_or_fills_its_slot() {
        let docker = split_words("docker exec -i web");
        assert_eq!(
            with_remote(&docker, "ls"),
            ["docker", "exec", "-i", "web", "sh", "-c", "ls"]
        );
        let coder = split_words("coder ssh dev {cmd}");
        assert_eq!(
            with_remote(&coder, "ls -a"),
            ["coder", "ssh", "dev", "ls -a"]
        );
        assert_eq!(
            split_words(r#"podman exec -i "my box" ''"#),
            ["podman", "exec", "-i", "my box", ""]
        );
    }

    #[test]
    fn reads_the_distros_wsl_lists_in_utf16() {
        let utf16: Vec<u8> = "\u{feff}Ubuntu\r\ndocker-desktop\r\n\r\n"
            .encode_utf16()
            .flat_map(|u| u.to_le_bytes())
            .collect();
        assert_eq!(parse_distros(&utf16), ["Ubuntu", "docker-desktop"]);
        assert_eq!(parse_distros(b"Debian\n"), ["Debian"]);
    }

    #[test]
    fn names_a_command_host_from_what_the_user_wrote() {
        assert_eq!(
            host_name("Mi contenedor", "docker exec -i web"),
            "mi-contenedor"
        );
        assert_eq!(host_name(" ", "docker exec -i web"), "docker-exec-i-web");
        assert_eq!(host_name("***", ""), "host");
    }
}
