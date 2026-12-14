//! What the app was doing: the jobs that keep its main thread waiting without being a command, and
//! the last things it was asked, so a report says what came before a problem. Only the names the app
//! itself gives them, never what they were about.

use serde::Serialize;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use super::lock;

// ---- Jobs that aren't a command

static JOBS: Mutex<Vec<(u64, &'static str, Instant)>> = Mutex::new(Vec::new());

/// Held while the job runs.
pub struct Job(u64);

impl Drop for Job {
    fn drop(&mut self) {
        lock(&JOBS).retain(|(id, ..)| *id != self.0);
    }
}

/// Notes a job the main thread does or is needed for, from whichever thread asks for it: opening a
/// browser page takes the window's thread for as long as WebView2 needs.
#[must_use = "the job is over when this is dropped"]
pub fn doing(what: &'static str) -> Job {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    note(what);
    lock(&JOBS).push((id, what, Instant::now()));
    Job(id)
}

/// The job that has been going longest.
pub(super) fn current_job() -> Option<&'static str> {
    lock(&JOBS)
        .iter()
        .min_by_key(|(_, _, since)| *since)
        .map(|(_, what, _)| *what)
}

// ---- The last things the app was asked

/// How many different ones are kept, and how many a report tells.
const KEEP: usize = 40;
const TELL: usize = 12;
/// Asked again after this long, it's another time and not the same burst.
const BURST: Duration = Duration::from_secs(30);
/// Asked all the time or by the reports themselves: they say nothing of what the user was doing.
const NOISE: [&str; 6] = [
    "nyxs_log_frontend",
    "nyxs_load_now",
    "nyxs_take_faults",
    "nyxs_trail",
    "nyxs_startup_marks",
    "window_in_front",
];

struct Step {
    what: String,
    last: Instant,
    times: u32,
}

static TRAIL: Mutex<VecDeque<Step>> = Mutex::new(VecDeque::new());

/// One of the last things the app was asked, before a problem.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Past {
    what: String,
    /// How long before, in ms.
    ago: u64,
    times: u32,
}

fn add(trail: &mut VecDeque<Step>, what: &str, now: Instant) {
    let times = trail
        .iter()
        .position(|s| s.what == what)
        .and_then(|i| trail.remove(i))
        .filter(|s| now.saturating_duration_since(s.last) < BURST)
        .map_or(1, |s| s.times.saturating_add(1));
    trail.push_back(Step {
        what: what.to_string(),
        last: now,
        times,
    });
    if trail.len() > KEEP {
        trail.pop_front();
    }
}

fn before(trail: &VecDeque<Step>, when: Instant) -> Vec<Past> {
    trail
        .iter()
        .rev()
        .take(TELL)
        .map(|s| Past {
            what: s.what.clone(),
            ago: when.saturating_duration_since(s.last).as_millis() as u64,
            times: s.times,
        })
        .collect()
}

pub(super) fn note(what: &str) {
    if !NOISE.contains(&what) {
        add(&mut lock(&TRAIL), what, Instant::now());
    }
}

/// The last things asked before `when`, newest first.
pub(super) fn trail_before(when: Instant) -> Vec<Past> {
    before(&lock(&TRAIL), when)
}

/// The last things the app was asked, for an error of the interface's.
#[tauri::command]
pub fn nyxs_trail() -> Vec<Past> {
    trail_before(Instant::now())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_repeats_is_one_step_with_its_times() {
        let t = Instant::now();
        let at = |s: u64| t + Duration::from_secs(s);
        let mut trail = VecDeque::new();
        add(&mut trail, "git_status", t);
        add(&mut trail, "term_write", at(1));
        add(&mut trail, "git_status", at(2));
        add(&mut trail, "term_write", at(3));
        // Long after its burst: counted from one again.
        add(&mut trail, "git_status", at(60));
        let past = |what: &str, ago, times| Past {
            what: what.into(),
            ago,
            times,
        };
        assert_eq!(
            before(&trail, at(61)),
            [past("git_status", 1_000, 1), past("term_write", 58_000, 2)]
        );
        for i in 0..100 {
            add(&mut trail, &format!("c{i}"), at(62));
        }
        assert_eq!(trail.len(), KEEP);
        assert_eq!(before(&trail, at(63)).len(), TELL);
    }

    #[test]
    fn the_job_told_is_the_one_going_longest() {
        let first = doing("first");
        let second = doing("second");
        assert_eq!(current_job(), Some("first"));
        drop(first);
        assert_eq!(current_job(), Some("second"));
        drop(second);
        assert_eq!(current_job(), None);
    }
}
