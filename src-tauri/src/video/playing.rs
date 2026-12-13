//! Tells the computer's other video jobs that the user is playing a video, so what draws in the
//! background waits (`nyxs/lib/playerPriority.mjs`). One small file per window, beside `heavy.lock`,
//! which the window refreshes every few seconds: a window that closes or hangs stops counting by
//! itself, and so does a process that is gone.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::json;

use super::runtime;

/// Beside the installed app's runtimes also in a development build: it's the same computer, and the
/// scripts look there (`sharedRoot` in `nyxs/lib/marks.mjs`).
fn root() -> Result<PathBuf, String> {
    Ok(shared(runtime::root()?))
}

fn shared(root: PathBuf) -> PathBuf {
    if root.file_name().is_some_and(|n| n == "video-runtime-dev") {
        root.with_file_name("video-runtime")
    } else {
        root
    }
}

fn mark(root: &Path, window: &str) -> PathBuf {
    let window: String = window
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    root.join(format!("playing-{}-{window}.json", std::process::id()))
}

/// `since` is when the window started playing (ms since the epoch); `None`, that it stopped.
pub fn set(window: &str, since: Option<f64>) -> Result<(), String> {
    set_in(&root()?, window, since)
}

fn set_in(root: &Path, window: &str, since: Option<f64>) -> Result<(), String> {
    let file = mark(root, window);
    let fail = |e: std::io::Error| format!("Couldn't update {}: {e}", file.display());
    match since {
        Some(since) => {
            fs::create_dir_all(root).map_err(fail)?;
            let text = json!({ "pid": std::process::id(), "since": since }).to_string();
            crate::agent::text_io::write_atomic(&file, text.as_bytes()).map_err(fail)
        }
        None => match fs::remove_file(&file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(fail(e)),
            _ => Ok(()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_window_has_its_mark_and_a_pause_removes_only_its_own() {
        let root = std::env::temp_dir().join(format!("nyxs-playing-{}", std::process::id()));
        set_in(&root, "main", Some(1000.0)).unwrap();
        set_in(&root, "chat/2", Some(2000.0)).unwrap();
        let read = |w| fs::read_to_string(mark(&root, w)).ok();
        let first: serde_json::Value = serde_json::from_str(&read("main").unwrap()).unwrap();
        assert_eq!(first["pid"], std::process::id());
        assert_eq!(first["since"], 1000.0);
        set_in(&root, "main", None).unwrap();
        set_in(&root, "main", None).unwrap();
        assert!(read("main").is_none());
        assert!(read("chat/2").is_some());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_development_build_shares_the_installed_one_s_folder() {
        let home = PathBuf::from("home");
        assert_eq!(
            shared(home.join("video-runtime-dev")),
            home.join("video-runtime")
        );
        assert_eq!(shared(home.join("elsewhere")), home.join("elsewhere"));
    }
}
