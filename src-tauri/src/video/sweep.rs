//! Clears what making a video leaves behind. The cache's own sweeps (old bundles, review files,
//! frames) only run when that project builds or reviews again, so a finished video kept gigabytes
//! for good: a channel of three shorts had 2.3 GB on 2026-12-04. Listing the projects sweeps every
//! cache now, and a video sent to YouTube loses its cache and its `drafts/` folder.

use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

use super::{manage, project};

const HOUR: Duration = Duration::from_secs(60 * 60);
const DAY: Duration = Duration::from_secs(24 * 60 * 60);
const SWEEP_EVERY: Duration = HOUR;
/// What a render or a check running right now may be using.
const IN_USE: Duration = Duration::from_secs(10 * 60);
/// The project's folder for drafts, tests and pictures made to decide: never a finished file.
pub const DRAFTS_DIR: &str = "drafts";

/// How old each part of a project's cache may get before a sweep removes it. Everything there is
/// made again when it's needed.
const KEEP: [(&str, Duration); 5] = [
    ("bundles", Duration::from_secs(2 * 24 * 60 * 60)),
    ("frames", Duration::from_secs(2 * 24 * 60 * 60)),
    ("review", DAY),
    ("scene-preview", Duration::from_secs(14 * 24 * 60 * 60)),
    ("stills", Duration::from_secs(7 * 24 * 60 * 60)),
];

fn age(path: &Path, now: SystemTime) -> Option<Duration> {
    let modified = fs::metadata(path).and_then(|m| m.modified()).ok()?;
    now.duration_since(modified).ok()
}

fn remove(path: &Path) {
    let gone = if path.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    };
    if let Err(e) = gone {
        log::info!("video: couldn't sweep {}: {e}", path.display());
    }
}

/// Removes what in one project's cache is older than its part allows (`keep` gives the limit).
fn sweep_cache(cache: &Path, now: SystemTime, keep: impl Fn(Duration) -> Duration) {
    for (part, limit) in KEEP {
        let Ok(entries) = fs::read_dir(cache.join(part)) else {
            continue;
        };
        for e in entries.flatten() {
            if age(&e.path(), now).is_some_and(|a| a > keep(limit)) {
                remove(&e.path());
            }
        }
    }
}

/// Every project's cache in the workspace, at most once an hour.
pub fn sweep_workspace(workspace: &str) {
    static LAST: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();
    {
        let mut last = LAST
            .get_or_init(Default::default)
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if last
            .get(workspace)
            .is_some_and(|t| t.elapsed() < SWEEP_EVERY)
        {
            return;
        }
        last.insert(workspace.to_string(), Instant::now());
    }
    let Some(root) = crate::project_paths::project_feature_dir(workspace, "video") else {
        return;
    };
    let Ok(projects) = fs::read_dir(&root) else {
        return;
    };
    let now = SystemTime::now();
    for p in projects.flatten().filter(|e| e.path().is_dir()) {
        sweep_cache(&p.path(), now, |limit| limit);
    }
}

/// A video went to YouTube: its cache goes (but what was used in the last minutes, in case another
/// render runs), and its `drafts/` folder goes to the OS trash, so it can still be brought back.
pub fn after_publish(workspace: &str, slug: &str) {
    if let Ok(cache) = project::cache_dir(workspace, slug) {
        sweep_cache(&cache, SystemTime::now(), |_| IN_USE);
    }
    let Ok(dir) = project::project_dir(workspace, slug) else {
        return;
    };
    let drafts = dir.join(DRAFTS_DIR);
    if drafts.is_dir() {
        if let Err(e) = manage::trash_with_retries(&drafts) {
            log::info!("video: couldn't trash {}: {e}", drafts.display());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    struct Temp(PathBuf);

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn temp() -> Temp {
        let dir = std::env::temp_dir().join(super::super::media::new_id("nyxs-sweep"));
        fs::create_dir_all(&dir).unwrap();
        Temp(dir)
    }

    fn put(cache: &Path, part: &str, name: &str) -> PathBuf {
        let p = cache.join(part).join(name);
        fs::create_dir_all(&p).unwrap();
        fs::write(p.join("index.html"), "x").unwrap();
        p
    }

    #[test]
    fn sweeps_each_part_of_a_cache_by_its_own_age() {
        let tmp = temp();
        let cache = &tmp.0;
        let bundle = put(cache, "bundles", "a1");
        let frames = put(cache, "frames", "f1");
        let review = cache.join("review").join("sheet.jpg");
        fs::create_dir_all(review.parent().unwrap()).unwrap();
        fs::write(&review, "x").unwrap();
        let player = put(cache, "player", "p1");
        let poster = cache.join("poster.png");
        fs::write(&poster, "x").unwrap();

        // A day and a half later: only the review is old enough.
        let later = SystemTime::now() + DAY + DAY / 2;
        sweep_cache(cache, later, |limit| limit);
        assert!(!review.exists());
        assert!(bundle.exists() && frames.exists());

        // Three days later: bundles and frames go; the player and the poster are never swept.
        sweep_cache(cache, SystemTime::now() + 3 * DAY, |limit| limit);
        assert!(!bundle.exists() && !frames.exists());
        assert!(player.exists() && poster.exists());
    }

    #[test]
    fn after_a_publish_only_what_is_in_use_stays() {
        let tmp = temp();
        let cache = &tmp.0;
        let fresh = put(cache, "bundles", "now");
        sweep_cache(cache, SystemTime::now(), |_| IN_USE);
        assert!(fresh.exists());
        sweep_cache(cache, SystemTime::now() + 2 * IN_USE, |_| IN_USE);
        assert!(!fresh.exists());
    }
}
