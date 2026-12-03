//! The channel's memory: what was made, tried and learned (`memory.json`), and what YouTube's API
//! answered about it (`youtube.json`). Both are the machine's state, so they live in the app's data
//! folder (`project_feature_dir(workspace, "video-channel")`), never in the user's project.
//!
//! They are two files because YouTube's policies (III.D.2, III.E.4) rule the second: it goes when
//! the user disconnects, and when 30 days passed without checking that the permission still holds
//! (`sweep`). Every write of it follows a check, so the file's own date tells.
//!
//! What the files mean belongs to the frontend (`src/lib/video/channelMemory.ts`); here they are
//! only kept whole: atomic writes, one at a time, refused when someone else wrote meanwhile.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::publish::now_ms;

/// Years of videos with their scripts and curves fit many times over.
const MAX_BYTES: usize = 16 * 1024 * 1024;

const FEATURE: &str = "video-channel";

/// How long YouTube's data may stay without checking the permission (30 days), and a day less so a
/// PC that is off that day doesn't keep it longer.
const MAX_UNCHECKED: Duration = Duration::from_secs(29 * 24 * 60 * 60);

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Part {
    Memory,
    Youtube,
}

impl Part {
    fn file_name(self) -> &'static str {
        match self {
            Part::Memory => "memory.json",
            Part::Youtube => "youtube.json",
        }
    }
}

/// One of the files. Revision 0 is "there is none".
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Stored {
    pub revision: u64,
    pub data: Option<Value>,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Channel {
    pub memory: Stored,
    pub youtube: Stored,
}

fn lock() -> &'static Mutex<()> {
    static L: OnceLock<Mutex<()>> = OnceLock::new();
    L.get_or_init(Default::default)
}

fn dir(workspace: &str) -> Result<PathBuf, String> {
    crate::project_paths::project_feature_dir(workspace, FEATURE)
        .ok_or_else(|| "Couldn't find the home folder for the channel's memory.".to_string())
}

fn load(file: &Path) -> Result<Stored, String> {
    let text = match fs::read_to_string(file) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Stored::default()),
        Err(e) => return Err(format!("Couldn't read {}: {e}", file.display())),
    };
    serde_json::from_str(&text).map_err(|e| {
        let name = file.file_name().unwrap_or_default().to_string_lossy();
        let aside = file.with_file_name(format!("{name}.corrupt-{}", now_ms()));
        match fs::rename(file, &aside) {
            Ok(()) => format!(
                "{name} was damaged ({e}); it was kept as {} and a new one starts empty.",
                aside.display()
            ),
            Err(_) => format!("{} is damaged ({e}).", file.display()),
        }
    })
}

fn delete(file: &Path) -> Result<(), String> {
    match fs::remove_file(file) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err(format!("Couldn't delete {}: {e}", file.display()))
        }
        _ => Ok(()),
    }
}

fn unchecked_for(file: &Path, now: SystemTime) -> Option<Duration> {
    let modified = fs::metadata(file).ok()?.modified().ok()?;
    now.duration_since(modified).ok()
}

/// Deletes the YouTube data of every project under `root` that `gone` says, damaged copies set
/// aside included. Answers how many files couldn't be deleted.
fn forget_under(root: &Path, gone: impl Fn(&Path) -> bool) -> usize {
    let _lock = lock().lock().unwrap_or_else(|e| e.into_inner());
    let name = Part::Youtube.file_name();
    let mut left = 0;
    for project in fs::read_dir(root).into_iter().flatten().flatten() {
        let Ok(files) = fs::read_dir(project.path().join(FEATURE)) else {
            continue;
        };
        for f in files.flatten() {
            let mine = f.file_name().to_string_lossy().starts_with(name);
            if mine && gone(&f.path()) && delete(&f.path()).is_err() {
                left += 1;
            }
        }
    }
    left
}

/// The folders with every project's data, of every account: the YouTube sign-in is one for all.
fn projects_roots() -> Vec<PathBuf> {
    if let Ok(p) = std::env::var("NYXS_PROJECTS_ROOT") {
        if !p.is_empty() {
            return vec![p.into()];
        }
    }
    let Some(base) = crate::project_paths::home_dir().map(|h| h.join(".nyxs")) else {
        return Vec::new();
    };
    let accounts = fs::read_dir(base.join("accounts")).into_iter().flatten();
    std::iter::once(base.join("projects"))
        .chain(accounts.flatten().map(|a| a.path().join("projects")))
        .collect()
}

fn sweep_under(root: &Path, now: SystemTime) -> usize {
    forget_under(root, |f| {
        unchecked_for(f, now).is_some_and(|age| age > MAX_UNCHECKED)
    })
}

pub(super) fn read_in(dir: &Path) -> Result<Channel, String> {
    let _lock = lock().lock().unwrap_or_else(|e| e.into_inner());
    let youtube = dir.join(Part::Youtube.file_name());
    if unchecked_for(&youtube, SystemTime::now()).is_some_and(|age| age > MAX_UNCHECKED) {
        delete(&youtube)?;
    }
    Ok(Channel {
        memory: load(&dir.join(Part::Memory.file_name()))?,
        youtube: load(&youtube)?,
    })
}

/// Writes a part read at `revision`, and answers its new one. `None` deletes it.
pub(super) fn write_in(
    dir: &Path,
    part: Part,
    revision: u64,
    data: Option<Value>,
) -> Result<u64, String> {
    let _lock = lock().lock().unwrap_or_else(|e| e.into_inner());
    let file = dir.join(part.file_name());
    if load(&file)?.revision != revision {
        return Err("channel-changed: it was written meanwhile. Read it again.".into());
    }
    let Some(data) = data else {
        return delete(&file).map(|()| 0);
    };
    if !data.is_object() {
        return Err("The channel's memory must be an object.".into());
    }
    let next = revision + 1;
    let text = serde_json::to_string(&json!({ "revision": next, "data": data }))
        .map_err(|e| e.to_string())?;
    if text.len() > MAX_BYTES {
        return Err("The channel's memory is too big to save.".into());
    }
    fs::create_dir_all(dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    crate::agent::text_io::write_atomic(&file, text.as_bytes())
        .map_err(|e| format!("Couldn't write {}: {e}", file.display()))?;
    Ok(next)
}

#[tauri::command(async)]
pub async fn video_channel_read(workspace: String) -> Result<Channel, String> {
    super::blocking(move || read_in(&dir(&workspace)?)).await
}

#[tauri::command(async)]
pub async fn video_channel_write(
    workspace: String,
    part: Part,
    revision: u64,
    data: Option<Value>,
) -> Result<u64, String> {
    super::blocking(move || write_in(&dir(&workspace)?, part, revision, data)).await
}

/// Deletes what YouTube's API answered, of every project: the user disconnected, or Google says
/// the permission is gone.
#[tauri::command(async)]
pub async fn video_channel_forget_youtube() -> Result<(), String> {
    super::blocking(|| {
        let left: usize = projects_roots()
            .iter()
            .map(|r| forget_under(r, |_| true))
            .sum();
        match left {
            0 => Ok(()),
            n => Err(format!("{n} file(s) of YouTube data couldn't be deleted.")),
        }
    })
    .await
}

/// At startup: deletes YouTube's data that nobody checked in a month, also of projects not opened
/// since.
pub fn sweep_channel_data() {
    std::thread::spawn(|| {
        let now = SystemTime::now();
        for root in projects_roots() {
            sweep_under(&root, now);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::video::media::new_id;

    /// A folder removed even when the test fails.
    struct Temp(PathBuf);

    impl Temp {
        fn new() -> Self {
            Self(std::env::temp_dir().join(new_id("nyxs-channel")))
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn starts_empty_and_creates_nothing_by_reading() {
        let t = Temp::new();
        assert_eq!(read_in(&t.0).unwrap(), Channel::default());
        assert!(!t.0.exists());
    }

    #[test]
    fn keeps_each_part_on_its_own() {
        let t = Temp::new();
        let r = write_in(&t.0, Part::Memory, 0, Some(json!({"videos": [1]}))).unwrap();
        assert_eq!(r, 1);
        write_in(&t.0, Part::Youtube, 0, Some(json!({"a": 1}))).unwrap();
        assert_eq!(write_in(&t.0, Part::Youtube, 1, None).unwrap(), 0);
        let c = read_in(&t.0).unwrap();
        assert_eq!(c.memory.data, Some(json!({"videos": [1]})));
        assert_eq!(c.youtube, Stored::default());
        // Deleting what isn't there is fine.
        assert_eq!(write_in(&t.0, Part::Youtube, 0, None).unwrap(), 0);
    }

    #[test]
    fn refuses_a_write_over_one_it_did_not_read() {
        let t = Temp::new();
        write_in(&t.0, Part::Memory, 0, Some(json!({"n": 1}))).unwrap();
        let err = write_in(&t.0, Part::Memory, 0, Some(json!({"n": 2}))).unwrap_err();
        assert!(err.starts_with("channel-changed"), "{err}");
        assert!(write_in(&t.0, Part::Memory, 0, None).is_err());
        assert_eq!(read_in(&t.0).unwrap().memory.data, Some(json!({"n": 1})));
        assert!(write_in(&t.0, Part::Memory, 1, Some(json!([]))).is_err());
    }

    #[test]
    fn sets_a_damaged_file_aside_instead_of_writing_over_it() {
        let t = Temp::new();
        fs::create_dir_all(&t.0).unwrap();
        fs::write(t.0.join("memory.json"), "{oops").unwrap();
        assert!(write_in(&t.0, Part::Memory, 0, Some(json!({})))
            .unwrap_err()
            .contains("damaged"));
        let kept = fs::read_dir(&t.0).unwrap().flatten().any(|e| {
            e.file_name()
                .to_string_lossy()
                .starts_with("memory.json.corrupt-")
        });
        assert!(kept);
        assert_eq!(read_in(&t.0).unwrap(), Channel::default());
    }

    #[test]
    fn forgets_only_youtube_data_and_only_when_it_is_time() {
        let t = Temp::new();
        let a = t.0.join("project-a").join(FEATURE);
        let b = t.0.join("project-b").join(FEATURE);
        for d in [&a, &b] {
            write_in(d, Part::Memory, 0, Some(json!({"m": 1}))).unwrap();
            write_in(d, Part::Youtube, 0, Some(json!({"y": 1}))).unwrap();
        }
        fs::write(b.join("youtube.json.corrupt-1"), "x").unwrap();
        let day = Duration::from_secs(24 * 60 * 60);
        assert_eq!(sweep_under(&t.0, SystemTime::now() + day * 28), 0);
        assert!(read_in(&a).unwrap().youtube.data.is_some());
        sweep_under(&t.0, SystemTime::now() + day * 31);
        assert!(!b.join("youtube.json.corrupt-1").exists());
        for d in [&a, &b] {
            let c = read_in(d).unwrap();
            assert_eq!(c.youtube, Stored::default());
            assert!(c.memory.data.is_some());
        }
        write_in(&a, Part::Youtube, 0, Some(json!({"y": 1}))).unwrap();
        assert_eq!(forget_under(&t.0, |_| true), 0);
        assert_eq!(read_in(&a).unwrap().youtube, Stored::default());
    }

    #[test]
    fn reading_drops_youtube_data_nobody_checked_in_a_month() {
        let t = Temp::new();
        write_in(&t.0, Part::Youtube, 0, Some(json!({"y": 1}))).unwrap();
        let old = SystemTime::now() - Duration::from_secs(31 * 24 * 60 * 60);
        fs::File::options()
            .write(true)
            .open(t.0.join("youtube.json"))
            .unwrap()
            .set_modified(old)
            .unwrap();
        assert_eq!(read_in(&t.0).unwrap().youtube, Stored::default());
    }
}
