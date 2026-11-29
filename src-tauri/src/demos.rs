//! Recording a demonstration: while the user shows a task on their own screen (and narrates it in
//! the app), a few keyframes and the windows they bring to the front are kept, for the agent to
//! turn into a skill. The frames are machine state, so they live in the project's data folder
//! (`demos/<id>/`), never in the project; a demonstration is deleted once used or discarded, and
//! one left behind (the app closed while recording) after a week.

use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine;
use serde::Serialize;

/// How often the window in front is looked at.
const TICK: Duration = Duration::from_secs(1);
/// How often, at most, the screen is shot to see whether it changed in the same window.
const CHANGE_CHECK_EVERY: Duration = Duration::from_secs(3);
/// A screen that changed in the same window is kept at most this often.
const FRAME_EVERY: Duration = Duration::from_secs(6);
/// Past this many frames only a window coming to the front adds one.
const MAX_CHANGE_FRAMES: usize = 60;
const MAX_FRAMES: usize = 120;
/// A recording left running stops itself here.
const MAX_LENGTH: Duration = Duration::from_secs(20 * 60);
/// A demonstration nobody used or discarded is deleted after this long.
const KEEP_FOR: Duration = Duration::from_secs(7 * 24 * 3600);

/// A window the user brought to the front.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WindowStep {
    pub at_ms: u64,
    pub title: String,
    pub process: String,
}

/// A kept screenshot, `frames/<index>.jpg` in the demonstration's folder.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    pub index: usize,
    pub at_ms: u64,
    pub title: String,
    pub process: String,
    /// Why it was kept: "start", "window" (another window came to the front) or "change" (the
    /// screen changed in the same window).
    pub reason: &'static str,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Demo {
    pub id: String,
    pub duration_ms: u64,
    pub frames: Vec<Frame>,
    pub windows: Vec<WindowStep>,
    /// It reached `MAX_LENGTH` and stopped by itself.
    pub hit_limit: bool,
}

struct Entry {
    dir: PathBuf,
    /// Set while recording: the stop signal and the thread, which answers the recording.
    running: Option<(mpsc::Sender<()>, std::thread::JoinHandle<Demo>)>,
    done: Option<Demo>,
}

static DEMOS: OnceLock<Mutex<HashMap<String, Entry>>> = OnceLock::new();

fn demos() -> std::sync::MutexGuard<'static, HashMap<String, Entry>> {
    DEMOS
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// The window in front, as `(title, process)`.
type Focus = (String, String);

/// Decides which screenshots a recording keeps. Apart from the screen itself so it can be tested.
#[derive(Default)]
struct Sampler {
    window: Option<Focus>,
    last_check: Option<Duration>,
    last_frame: Option<Duration>,
    last_hash: Option<u64>,
    frames: usize,
}

impl Sampler {
    /// Called each tick with the window in front (None: none, or Nyxs itself, which is where the
    /// user starts and stops the recording). Says whether to shoot the screen now and why.
    fn tick(&mut self, now: Duration, focus: Option<&Focus>) -> Option<&'static str> {
        if self.frames >= MAX_FRAMES {
            return None;
        }
        if let Some(f) = focus {
            if self.window.as_ref() != Some(f) {
                self.window = Some(f.clone());
                self.last_check = Some(now);
                return Some(if self.frames == 0 { "start" } else { "window" });
            }
        }
        // Only for a window already seen, not for Nyxs in front.
        focus?;
        let due = |at: Option<Duration>, every: Duration| at.is_none_or(|t| now >= t + every);
        if self.frames >= MAX_CHANGE_FRAMES
            || !due(self.last_check, CHANGE_CHECK_EVERY)
            || !due(self.last_frame, FRAME_EVERY)
        {
            return None;
        }
        self.last_check = Some(now);
        Some("change")
    }

    /// The shot taken for `reason`: whether to keep it. A "change" that looks the same as the
    /// last frame (nothing moved) isn't kept.
    fn keep(&mut self, now: Duration, reason: &str, hash: u64) -> bool {
        if reason == "change" && self.last_hash == Some(hash) {
            return false;
        }
        self.last_hash = Some(hash);
        self.last_frame = Some(now);
        self.frames += 1;
        true
    }
}

fn own_process_names() -> Vec<String> {
    let Ok(exe) = std::env::current_exe() else {
        return Vec::new();
    };
    [exe.file_name(), exe.file_stem()]
        .into_iter()
        .flatten()
        .map(|n| n.to_string_lossy().to_lowercase())
        .collect()
}

/// The window in front, and the display it's on (by its centre).
fn focus_now(own: &[String]) -> (Option<Focus>, usize) {
    let Ok(windows) = crate::computer::user_windows() else {
        return (None, 0);
    };
    let Some(w) = windows.into_iter().find(|w| w.focused) else {
        return (None, 0);
    };
    if own.contains(&w.process.to_lowercase()) {
        return (None, 0);
    }
    let (cx, cy) = (w.x + w.width / 2, w.y + w.height / 2);
    let display = crate::computer::user_displays()
        .ok()
        .and_then(|ds| {
            ds.into_iter().find(|d| {
                cx >= d.x && cy >= d.y && cx < d.x + d.width as i32 && cy < d.y + d.height as i32
            })
        })
        .map_or(0, |d| d.index);
    (Some((w.title, w.process)), display)
}

/// Shoots `display` into `dir/frames/<index>.jpg`; answers the picture's hash.
fn shoot(dir: &Path, index: usize, display: usize) -> Result<u64, String> {
    let shot = crate::computer::user_screenshot(display)?;
    let jpeg = base64::engine::general_purpose::STANDARD
        .decode(shot.data)
        .map_err(|e| e.to_string())?;
    let mut h = DefaultHasher::new();
    jpeg.hash(&mut h);
    std::fs::write(frame_path(dir, index), &jpeg).map_err(|e| e.to_string())?;
    Ok(h.finish())
}

fn frame_path(dir: &Path, index: usize) -> PathBuf {
    dir.join("frames").join(format!("{index:04}.jpg"))
}

fn record(dir: PathBuf, id: String, stop: mpsc::Receiver<()>) -> Demo {
    let own = own_process_names();
    let started = Instant::now();
    let mut sampler = Sampler::default();
    let mut frames = Vec::new();
    let mut windows = Vec::new();
    let mut hit_limit = false;
    let mut in_front: Option<Focus> = None;
    loop {
        let now = started.elapsed();
        if now >= MAX_LENGTH {
            hit_limit = true;
            break;
        }
        let (focus, display) = focus_now(&own);
        if let Some(f) = focus.as_ref().filter(|f| in_front.as_ref() != Some(*f)) {
            in_front = Some(f.clone());
            windows.push(WindowStep {
                at_ms: now.as_millis() as u64,
                title: f.0.clone(),
                process: f.1.clone(),
            });
        }
        let reason = sampler.tick(now, focus.as_ref());
        if let (Some(reason), Some((title, process))) = (reason, focus) {
            let index = frames.len();
            match shoot(&dir, index, display) {
                Ok(hash) if sampler.keep(now, reason, hash) => frames.push(Frame {
                    index,
                    at_ms: now.as_millis() as u64,
                    title,
                    process,
                    reason,
                }),
                Ok(_) => {
                    let _ = std::fs::remove_file(frame_path(&dir, index));
                }
                Err(e) => log::warn!("[demo] couldn't shoot the screen: {e}"),
            }
        }
        match stop.recv_timeout(TICK) {
            Err(RecvTimeoutError::Timeout) => {}
            _ => break,
        }
    }
    Demo {
        id,
        duration_ms: started.elapsed().as_millis() as u64,
        frames,
        windows,
        hit_limit,
    }
}

/// Deletes demonstrations older than `KEEP_FOR` (left behind when the app closed mid-way).
fn prune(root: &Path) {
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for e in entries.flatten() {
        let old = e
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > KEEP_FOR);
        if old {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
}

/// Starts recording the user's screen for `workspace`. Fails at once where the screen can't be
/// shot (another system, or no permission on macOS) instead of recording nothing.
#[tauri::command(async)]
pub fn demo_start(workspace: String) -> Result<String, String> {
    let root = crate::project_paths::project_feature_dir(&workspace, "demos")
        .ok_or("This project has no data folder for demonstrations.")?;
    prune(&root);
    crate::computer::user_screenshot(0)?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    let id = format!("demo-{stamp}");
    let dir = root.join(&id);
    std::fs::create_dir_all(dir.join("frames")).map_err(|e| e.to_string())?;
    let (stop, stopped) = mpsc::channel();
    let thread = {
        let (dir, id) = (dir.clone(), id.clone());
        std::thread::spawn(move || record(dir, id, stopped))
    };
    demos().insert(
        id.clone(),
        Entry {
            dir,
            running: Some((stop, thread)),
            done: None,
        },
    );
    Ok(id)
}

/// Stops a recording (or answers the one that already stopped by itself).
#[tauri::command(async)]
pub fn demo_stop(id: String) -> Result<Demo, String> {
    let running = {
        let mut all = demos();
        let entry = all.get_mut(&id).ok_or("No such demonstration.")?;
        if let Some(done) = &entry.done {
            return Ok(done.clone());
        }
        entry.running.take()
    };
    let (stop, thread) = running.ok_or("The demonstration is already stopping.")?;
    let _ = stop.send(());
    let demo = thread
        .join()
        .map_err(|_| "The recording stopped with an error.".to_string())?;
    if let Some(entry) = demos().get_mut(&id) {
        entry.done = Some(demo.clone());
    }
    Ok(demo)
}

/// A kept frame, base64 JPEG.
#[tauri::command(async)]
pub fn demo_frame(id: String, index: usize) -> Result<String, String> {
    let dir = demos()
        .get(&id)
        .map(|e| e.dir.clone())
        .ok_or("No such demonstration.")?;
    let bytes = std::fs::read(frame_path(&dir, index)).map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// Stops it if it's still recording and deletes its frames: once the agent has them, or when the
/// user throws it away.
#[tauri::command(async)]
pub fn demo_discard(id: String) {
    let Some(entry) = demos().remove(&id) else {
        return;
    };
    if let Some((stop, thread)) = entry.running {
        let _ = stop.send(());
        let _ = thread.join();
    }
    let _ = std::fs::remove_dir_all(&entry.dir);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn focus(title: &str) -> Focus {
        (title.into(), "app.exe".into())
    }

    fn secs(s: u64) -> Duration {
        Duration::from_secs(s)
    }

    #[test]
    fn a_window_coming_to_the_front_is_always_shot() {
        let mut s = Sampler::default();
        assert_eq!(s.tick(secs(0), Some(&focus("a"))), Some("start"));
        assert!(s.keep(secs(0), "start", 1));
        assert_eq!(s.tick(secs(1), Some(&focus("b"))), Some("window"));
        // The same picture as the last frame is still kept: it's another window.
        assert!(s.keep(secs(1), "window", 1));
    }

    #[test]
    fn the_same_window_is_shot_now_and_then_and_kept_only_if_it_changed() {
        let mut s = Sampler::default();
        s.tick(secs(0), Some(&focus("a")));
        s.keep(secs(0), "start", 1);
        assert_eq!(s.tick(secs(2), Some(&focus("a"))), None, "too soon");
        assert_eq!(s.tick(secs(6), Some(&focus("a"))), Some("change"));
        assert!(!s.keep(secs(6), "change", 1), "nothing moved");
        assert_eq!(
            s.tick(secs(7), Some(&focus("a"))),
            None,
            "checked a moment ago"
        );
        assert_eq!(s.tick(secs(9), Some(&focus("a"))), Some("change"));
        assert!(s.keep(secs(9), "change", 2));
        assert_eq!(
            s.tick(secs(12), Some(&focus("a"))),
            None,
            "a frame a moment ago"
        );
    }

    #[test]
    fn nyxs_in_front_adds_nothing_and_coming_back_isnt_a_new_window() {
        let mut s = Sampler::default();
        s.tick(secs(0), Some(&focus("a")));
        s.keep(secs(0), "start", 1);
        assert_eq!(s.tick(secs(10), None), None);
        assert_eq!(s.tick(secs(11), Some(&focus("a"))), Some("change"));
    }

    #[test]
    fn past_the_cap_only_new_windows_count() {
        let mut s = Sampler::default();
        for i in 0..MAX_CHANGE_FRAMES {
            let f = focus(&format!("w{i}"));
            assert!(s.tick(secs(i as u64 * 10), Some(&f)).is_some());
            s.keep(secs(i as u64 * 10), "window", i as u64);
        }
        let last = focus(&format!("w{}", MAX_CHANGE_FRAMES - 1));
        assert_eq!(s.tick(secs(10_000), Some(&last)), None);
        assert_eq!(s.tick(secs(10_001), Some(&focus("new"))), Some("window"));
    }
}
