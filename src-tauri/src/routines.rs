//! The clock of the scheduled tasks (`~/.nyxs/routines.json`) and of the threads' reminders. It ran
//! on a timer of the window, which the system slows down while it's hidden and which a reload
//! stops. The window still runs the tasks (a turn is the app's own code): here is decided which are
//! due, and each run is given out once.
//!
//! What each task has run is in a ledger of its own (`~/.nyxs/scheduler/runs.json`), read and
//! written under a lock that every Nyxs on this PC takes. Its stamps in routines.json are copies:
//! that file is written by the form, by agents and by hand, so a version read before a run used to
//! be saved over it, and the task ran again.
//!
//! A window only gets the tasks it can run (`Models`): one with no model set up used to take them
//! and leave an empty session. The rest stay due, for another Nyxs or for when it has one.
//!
//! A run goes: due → handed to the window (`routines_take`) → started (`routines_started`). One
//! handed to a page that went before starting it is given out again, or counts as missed.

use crate::agent::{text_io, FileLock};
use crate::cron::{minute_of, Cron};
use chrono::{DateTime, Duration, Local, TimeZone};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock};

/// A run this late (a busy window, a short sleep) still just runs; later than this it's missed, and
/// goes by the user's choice.
const LATE_GRACE_MS: i64 = 10 * 60_000;
const DAY_MS: i64 = 24 * 60 * 60_000;
/// How long a reminder already shown is remembered.
const KEEP_REMINDERS_MS: i64 = 30 * DAY_MS;
/// The longest the clock goes without looking. Short, so that a PC back from sleep (which doesn't
/// count in a thread's sleep) catches up soon.
const MAX_WAIT: std::time::Duration = std::time::Duration::from_secs(15);
const LOCK_WAIT: std::time::Duration = std::time::Duration::from_secs(5);

/// Where a task is with its schedule.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
struct Slot {
    /// The expressions `next` comes from: a task whose schedule changed starts over.
    schedule: String,
    /// The run it waits for, Unix ms. In the past, it's due.
    next: Option<i64>,
    /// When it last ran, or the last run settled without running.
    last: Option<i64>,
}

/// A run given to the window that hasn't said it started.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Handed {
    run_id: String,
    task: String,
    at: i64,
    /// The process and the page it was given to.
    pid: u32,
    page: String,
}

/// A run waiting for the user to say whether it goes ahead (the "ask" policy).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Missed {
    task: String,
    at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
struct Ledger {
    tasks: BTreeMap<String, Slot>,
    handed: Vec<Handed>,
    missed: Vec<Missed>,
    /// The reminders already shown, `<thread>:<time>`, and when.
    reminders: BTreeMap<String, i64>,
}

/// One run as the window gets it.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    run_id: String,
    task: Value,
    at: i64,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Taken {
    /// To start now.
    run: Vec<Run>,
    /// Waiting for the user's answer.
    missed: Vec<Run>,
}

/// The models of the window that asks, as it would run a task (`startChatWithPrompt` in App.tsx).
#[derive(Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Models {
    /// The ones on offer, and whether each can be used (its provider has its key).
    offered: BTreeMap<String, bool>,
    /// Whether the selected one can: what runs a task without a model, or whose model is no
    /// longer on offer.
    selected: bool,
}

impl Models {
    fn can_run(&self, task: &Map<String, Value>) -> bool {
        task.get("model")
            .and_then(Value::as_str)
            .and_then(|m| self.offered.get(m))
            .copied()
            .unwrap_or(self.selected)
    }
}

/// Who asks for the runs: this process, the page its window has loaded and its models.
struct Caller<'a> {
    pid: u32,
    page: &'a str,
    models: &'a Models,
}

// ---- The files

fn lock<T>(m: &'static Mutex<T>) -> MutexGuard<'static, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn scheduler_dir(nyxs: &Path) -> PathBuf {
    nyxs.join("scheduler")
}

/// routines.json. Only a missing or empty file reads as no tasks: one that can't be read or isn't
/// what it should be is an error, and stays as it is.
fn read_routines(path: &Path) -> Result<Map<String, Value>, String> {
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Map::new()),
        Err(e) => return Err(format!("Couldn't read {}: {e}", path.display())),
    };
    let text = String::from_utf8_lossy(&bytes);
    let text = text.trim_start_matches('\u{feff}').trim();
    if text.is_empty() {
        return Ok(Map::new());
    }
    match serde_json::from_str(text) {
        Ok(Value::Object(map)) => Ok(map),
        Ok(_) => Err(format!("{} isn't a JSON object", path.display())),
        Err(e) => Err(format!("{} isn't valid JSON: {e}", path.display())),
    }
}

/// The ledger. One that isn't valid is set aside: the stamps in routines.json start the next one,
/// so nothing that already ran runs again.
fn read_ledger(path: &Path) -> Result<Ledger, String> {
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Ledger::default()),
        Err(e) => return Err(format!("Couldn't read {}: {e}", path.display())),
    };
    match serde_json::from_slice(&bytes) {
        Ok(ledger) => Ok(ledger),
        Err(e) => {
            let aside = path.with_extension("json.corrupt");
            std::fs::rename(path, &aside).map_err(|e| {
                format!(
                    "{} isn't valid and couldn't be set aside: {e}",
                    path.display()
                )
            })?;
            log::warn!(
                "[routines] {} didn't parse ({e}); moved to {}",
                path.display(),
                aside.display()
            );
            Ok(Ledger::default())
        }
    }
}

/// Runs `change` on the tasks and the ledger with no other Nyxs touching them, and writes what
/// changed. The ledger goes first: if it can't be written there's no answer, so a run is never
/// given out without a note of it.
fn with_files<T>(
    nyxs: &Path,
    change: impl FnOnce(&mut Map<String, Value>, &mut Ledger) -> T,
) -> Result<T, String> {
    static LOCAL: Mutex<()> = Mutex::new(());
    let _local = lock(&LOCAL);
    let dir = scheduler_dir(nyxs);
    let _shared = FileLock::acquire(&dir.join(".lock"), LOCK_WAIT)
        .ok_or("Another Nyxs holds the scheduled tasks")?;
    let routines_path = nyxs.join("routines.json");
    // An agent's edit of the file goes before or after, not in between.
    let edits = text_io::edit_lock(&routines_path.to_string_lossy());
    let _edits = edits.lock().unwrap_or_else(|e| e.into_inner());

    let ledger_path = dir.join("runs.json");
    let routines_before = read_routines(&routines_path)?;
    let ledger_before = read_ledger(&ledger_path)?;
    let (mut routines, mut ledger) = (routines_before.clone(), ledger_before.clone());
    let out = change(&mut routines, &mut ledger);
    if ledger != ledger_before {
        let json = serde_json::to_vec_pretty(&ledger).map_err(|e| e.to_string())?;
        text_io::write_atomic(&ledger_path, &json)
            .map_err(|e| format!("Couldn't save {}: {e}", ledger_path.display()))?;
    }
    if routines != routines_before {
        let mut json = serde_json::to_vec_pretty(&routines).map_err(|e| e.to_string())?;
        json.push(b'\n');
        text_io::write_atomic(&routines_path, &json)
            .map_err(|e| format!("Couldn't save {}: {e}", routines_path.display()))?;
    }
    Ok(out)
}

// ---- The tasks

fn tasks_of(routines: &Map<String, Value>) -> impl Iterator<Item = &Map<String, Value>> {
    routines
        .get("tasks")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_object)
}

fn id_of(task: &Map<String, Value>) -> &str {
    task.get("id").and_then(Value::as_str).unwrap_or_default()
}

fn enabled(task: &Map<String, Value>) -> bool {
    task.get("enabled").and_then(Value::as_bool) == Some(true)
}

fn ms(task: &Map<String, Value>, key: &str) -> Option<i64> {
    task.get(key).and_then(Value::as_f64).map(|n| n as i64)
}

/// The task's expressions: `cron` and the form's extra ones.
fn crons_of(task: &Map<String, Value>) -> Vec<String> {
    task.get("cron")
        .into_iter()
        .chain(
            task.get("extraCrons")
                .and_then(Value::as_array)
                .into_iter()
                .flatten(),
        )
        .filter_map(Value::as_str)
        .map(str::trim)
        .filter(|c| !c.is_empty())
        .map(String::from)
        .collect()
}

/// The soonest run of any of the expressions, at `from` or later.
fn next_run<Tz: TimeZone>(crons: &[String], from: &DateTime<Tz>) -> Option<i64> {
    crons
        .iter()
        .filter_map(|c| Cron::parse(c)?.next(from))
        .map(|at| at.timestamp_millis())
        .min()
}

fn at_ms<Tz: TimeZone>(tz: &DateTime<Tz>, ms: i64) -> Option<DateTime<Tz>> {
    Some(DateTime::from_timestamp_millis(ms)?.with_timezone(&tz.timezone()))
}

/// The first run from the minute `now` is in that isn't one already settled (`last`).
fn upcoming<Tz: TimeZone>(crons: &[String], now: &DateTime<Tz>, last: Option<i64>) -> Option<i64> {
    let from = minute_of(now);
    let next = next_run(crons, &from)?;
    if last.is_some_and(|l| next <= l) {
        return next_run(crons, &(from + Duration::minutes(1)));
    }
    Some(next)
}

/// Brings a task's slot up to `now`. A run whose time came stays in `next` until it's taken.
fn refreshed<Tz: TimeZone>(
    task: &Map<String, Value>,
    slot: Option<&Slot>,
    now: &DateTime<Tz>,
) -> Slot {
    let crons = crons_of(task);
    let schedule = crons.join(" | ");
    let now_ms = now.timestamp_millis();
    // The file's too: a Nyxs from before the ledger may be running the same tasks. One well ahead
    // comes from a clock that was wrong, and would hold the task until then.
    let last = slot
        .and_then(|s| s.last)
        .max(ms(task, "lastRunAt"))
        .filter(|l| *l <= now_ms + DAY_MS);
    let next = if enabled(task) {
        let waiting = match slot {
            Some(s) if s.schedule == schedule => s.next,
            Some(_) => None,
            // The first time this task is seen here: its file says what it was waiting for.
            None => ms(task, "nextRunAt"),
        };
        waiting
            .filter(|n| *n <= now_ms && last.is_none_or(|l| *n > l))
            .or_else(|| upcoming(&crons, now, last))
    } else {
        None
    };
    Slot {
        schedule,
        next,
        last,
    }
}

/// Brings every task's slot up to `now` and copies its next run to routines.json, where the
/// Scheduled page and older versions read it.
fn refresh<Tz: TimeZone>(
    routines: &mut Map<String, Value>,
    ledger: &mut Ledger,
    now: &DateTime<Tz>,
) {
    let mut slots = BTreeMap::new();
    for task in routines
        .get_mut("tasks")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
        .filter_map(Value::as_object_mut)
    {
        let id = id_of(task).to_string();
        if id.is_empty() {
            continue;
        }
        let slot = refreshed(task, ledger.tasks.get(&id), now);
        set_stamp(task, "nextRunAt", slot.next);
        slots.insert(id, slot);
    }
    ledger.tasks = slots;
    let on: Vec<String> = tasks_of(routines)
        .filter(|t| enabled(t))
        .map(|t| id_of(t).to_string())
        .collect();
    ledger.missed.retain(|m| on.contains(&m.task));
}

fn set_stamp(task: &mut Map<String, Value>, key: &str, value: Option<i64>) {
    if ms(task, key) == value {
        return;
    }
    match value {
        Some(v) => task.insert(key.into(), v.into()),
        None => task.remove(key),
    };
}

fn run_id(task: &str, at: i64) -> String {
    format!("{task}@{at}")
}

/// What became of a run whose time came.
#[derive(Debug, PartialEq)]
enum Fate {
    Run,
    Ask,
    Skip,
}

fn fate(at: i64, now: i64, policy: &str) -> Fate {
    match policy {
        _ if now - at <= LATE_GRACE_MS => Fate::Run,
        "run" => Fate::Run,
        "skip" => Fate::Skip,
        _ => Fate::Ask,
    }
}

/// Settles every run whose time came and the caller can run: the ones to start now are noted as
/// handed to it, so nobody else gets them. The others stay due.
fn take<Tz: TimeZone>(
    routines: &mut Map<String, Value>,
    ledger: &mut Ledger,
    now: &DateTime<Tz>,
    caller: &Caller,
    owner_gone: impl Fn(u32) -> bool,
) -> Taken {
    refresh(routines, ledger, now);
    let now_ms = now.timestamp_millis();
    let policy = routines
        .get("missedRuns")
        .and_then(Value::as_str)
        .unwrap_or("ask")
        .to_string();
    let mut run: Vec<(String, i64)> = Vec::new();
    let mut ask: Vec<(String, i64)> = Vec::new();
    let mut settle = |id: &str, at: i64| match fate(at, now_ms, &policy) {
        Fate::Run => {
            if !run.iter().any(|(r, _)| r == id) {
                run.push((id.into(), at));
            }
            true
        }
        Fate::Ask => {
            ask.push((id.into(), at));
            false
        }
        Fate::Skip => false,
    };

    for task in routines
        .get_mut("tasks")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
        .filter_map(Value::as_object_mut)
        .filter(|t| caller.models.can_run(t))
    {
        let id = id_of(task).to_string();
        let Some(slot) = ledger.tasks.get_mut(&id) else {
            continue;
        };
        let Some(first) = slot.next.filter(|n| *n <= now_ms) else {
            continue;
        };
        // A task of every few minutes may have several behind: its latest one runs, once.
        let crons = crons_of(task);
        let at = at_ms(now, (now_ms - LATE_GRACE_MS).max(first))
            .and_then(|from| next_run(&crons, &from))
            .filter(|at| *at <= now_ms)
            .unwrap_or(first);
        let ran = settle(&id, at);
        slot.last = Some(if ran { now_ms } else { at });
        slot.next = next_run(&crons, &(minute_of(now) + Duration::minutes(1)));
        if ran {
            set_stamp(task, "lastRunAt", Some(now_ms));
        }
        set_stamp(task, "nextRunAt", slot.next);
    }

    // Runs given to a page that reloaded, or to a Nyxs that ended, before they started. One that
    // can't run here waits where it is.
    let runnable: Vec<String> = tasks_of(routines)
        .filter(|t| enabled(t) && caller.models.can_run(t))
        .map(|t| id_of(t).to_string())
        .collect();
    let on = |id: &str| tasks_of(routines).any(|t| id_of(t) == id && enabled(t));
    let (lost, held): (Vec<Handed>, Vec<Handed>) = std::mem::take(&mut ledger.handed)
        .into_iter()
        .partition(|h| {
            let gone = if h.pid == caller.pid {
                h.page != caller.page
            } else {
                owner_gone(h.pid)
            };
            gone && (runnable.contains(&h.task) || !on(&h.task))
        });
    ledger.handed = held;
    for h in lost.iter().filter(|h| runnable.contains(&h.task)) {
        settle(&h.task, h.at);
    }

    for (task, at) in ask {
        if !ledger.missed.iter().any(|m| m.task == task) {
            ledger.missed.push(Missed { task, at });
        }
    }
    Taken {
        run: hand(routines, ledger, run, caller),
        missed: ledger
            .missed
            .iter()
            .filter(|m| runnable.contains(&m.task))
            .filter_map(|m| run_of(routines, &m.task, m.at))
            .collect(),
    }
}

/// The run as the window gets it, with the task as it is now; None when it's gone.
fn run_of(routines: &Map<String, Value>, id: &str, at: i64) -> Option<Run> {
    let task = tasks_of(routines).find(|t| id_of(t) == id)?;
    Some(Run {
        run_id: run_id(id, at),
        task: Value::Object(task.clone()),
        at,
    })
}

fn hand(
    routines: &Map<String, Value>,
    ledger: &mut Ledger,
    runs: Vec<(String, i64)>,
    caller: &Caller,
) -> Vec<Run> {
    runs.into_iter()
        .filter_map(|(id, at)| {
            let run = run_of(routines, &id, at)?;
            ledger.handed.push(Handed {
                run_id: run.run_id.clone(),
                task: id,
                at,
                pid: caller.pid,
                page: caller.page.into(),
            });
            Some(run)
        })
        .collect()
}

/// The user's answer about missed runs. Only the ones still waiting count: another window may have
/// answered first. One whose model was taken away meanwhile goes on waiting.
fn answer(
    routines: &Map<String, Value>,
    ledger: &mut Ledger,
    run_ids: &[String],
    run: bool,
    caller: &Caller,
) -> Vec<Run> {
    let (answered, waiting): (Vec<Missed>, Vec<Missed>) = std::mem::take(&mut ledger.missed)
        .into_iter()
        .partition(|m| {
            let can = || tasks_of(routines).any(|t| id_of(t) == m.task && caller.models.can_run(t));
            run_ids.contains(&run_id(&m.task, m.at)) && (!run || can())
        });
    ledger.missed = waiting;
    if !run {
        return Vec::new();
    }
    let runs = answered.into_iter().map(|m| (m.task, m.at)).collect();
    hand(routines, ledger, runs, caller)
}

/// Whether two versions of a task are the same for the user, its stamps aside.
fn same_task(a: &Value, b: &Value) -> bool {
    let bare = |v: &Value| {
        let mut v = v.clone();
        if let Some(task) = v.as_object_mut() {
            task.remove("lastRunAt");
            task.remove("nextRunAt");
        }
        v
    };
    bare(a) == bare(b)
}

/// Applies what the app changed from `base` (what it had read) to `next` on the file as it is now,
/// so a task an agent added meanwhile, or the stamps of a run, aren't undone.
fn merge_edits(
    routines: &mut Map<String, Value>,
    base: &Map<String, Value>,
    next: &Map<String, Value>,
) {
    let list = |m: &Map<String, Value>| -> Vec<Value> {
        m.get("tasks")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    };
    let id = |v: &Value| v.get("id").and_then(Value::as_str).map(String::from);
    let (before, after) = (list(base), list(next));
    let find =
        |tasks: &[Value], wanted: &Option<String>| tasks.iter().find(|t| id(t) == *wanted).cloned();

    let mut tasks = list(routines);
    tasks.retain(|t| find(&before, &id(t)).is_none() || find(&after, &id(t)).is_some());
    let mut added = Vec::new();
    for task in after {
        let old = find(&before, &id(&task));
        if old.as_ref().is_some_and(|old| same_task(old, &task)) {
            continue;
        }
        match tasks.iter_mut().find(|t| id(t) == id(&task)) {
            Some(current) => {
                let stamp = current.get("lastRunAt").cloned();
                *current = task;
                if let (Some(map), Some(stamp)) = (current.as_object_mut(), stamp) {
                    map.insert("lastRunAt".into(), stamp);
                }
            }
            None => added.push(task),
        }
    }
    added.append(&mut tasks);
    routines.insert("tasks".into(), Value::Array(added));

    for key in base.keys().chain(next.keys()) {
        if key == "tasks" || base.get(key) == next.get(key) {
            continue;
        }
        match next.get(key) {
            Some(v) => routines.insert(key.clone(), v.clone()),
            None => routines.remove(key),
        };
    }
}

/// Notes a reminder as shown. False when it already was, here or in another Nyxs.
fn claim_reminder(ledger: &mut Ledger, key: String, now: i64) -> bool {
    ledger
        .reminders
        .retain(|_, shown| now - *shown <= KEEP_REMINDERS_MS);
    if ledger.reminders.contains_key(&key) {
        return false;
    }
    ledger.reminders.insert(key, now);
    true
}

// ---- This process

fn nyxs_dir() -> Result<PathBuf, String> {
    crate::project_paths::nyxs_dir().ok_or_else(|| "Couldn't find the home folder".into())
}

fn owner_path(nyxs: &Path, pid: u32) -> PathBuf {
    scheduler_dir(nyxs).join(format!("{pid}.owner"))
}

/// Held while this process runs, so the others can tell its runs from those of one that ended.
fn hold_owner(nyxs: &Path) {
    static OWNER: OnceLock<Option<FileLock>> = OnceLock::new();
    OWNER.get_or_init(|| {
        FileLock::acquire(
            &owner_path(nyxs, std::process::id()),
            std::time::Duration::ZERO,
        )
    });
}

/// Whether the Nyxs with this id ended: nobody holds its lock. The file goes with it.
fn owner_gone(nyxs: &Path, pid: u32) -> bool {
    let path = owner_path(nyxs, pid);
    if path.exists() && FileLock::acquire(&path, std::time::Duration::ZERO).is_none() {
        return false;
    }
    let _ = std::fs::remove_file(path);
    true
}

/// The times of the reminders still to come, as the window last sent them.
static REMINDERS: Mutex<Vec<i64>> = Mutex::new(Vec::new());

/// What a look found: whether a task is due, and the earliest run still to come.
struct Looked {
    due: bool,
    next: Option<i64>,
}

/// Looks at the tasks: sets the PC's wake for the next one and says whether any is due.
fn look(nyxs: &Path) -> Result<Looked, String> {
    if !nyxs.join("routines.json").exists() {
        return Ok(Looked {
            due: false,
            next: None,
        });
    }
    let now = Local::now();
    with_files(nyxs, |routines, ledger| {
        refresh(routines, ledger, &now);
        let now = now.timestamp_millis();
        let next = || ledger.tasks.values().filter_map(|s| s.next);
        let upcoming = next().filter(|n| *n > now).min();
        let wake = (routines.get("wakeToRun").and_then(Value::as_bool) == Some(true))
            .then_some(upcoming)
            .flatten();
        if let Err(e) = crate::wake_timer::set(wake.and_then(|at| u64::try_from(at).ok())) {
            log::warn!("[routines] couldn't set the PC's wake: {e}");
        }
        Looked {
            due: next().any(|n| n <= now),
            next: upcoming,
        }
    })
}

type Stamp = Option<(u64, Option<std::time::SystemTime>)>;

fn stamp(path: &Path) -> Stamp {
    let meta = std::fs::metadata(path).ok()?;
    Some((meta.len(), meta.modified().ok()))
}

/// The two files as a look left them, and the earliest run it found.
#[derive(Clone, PartialEq, Debug)]
struct Seen {
    files: (Stamp, Stamp),
    next: Option<i64>,
    at: i64,
}

/// Even with nothing changed, the tasks are read again this often: a write that landed between
/// a look and its reading of the files' stamps would otherwise wait for the next change.
const LOOK_AT_LEAST_EVERY_MS: i64 = 5 * 60_000;

/// Whether looking again would find what `seen` did: neither file changed, the run it found
/// hasn't come, and the last full look is recent.
fn nothing_new(seen: Option<&Seen>, files: &(Stamp, Stamp), now: i64) -> bool {
    seen.is_some_and(|s| {
        s.files == *files && s.next.is_none_or(|n| n > now) && now - s.at < LOOK_AT_LEAST_EVERY_MS
    })
}

/// Starts the clock. It only tells the window that something is due, again and again until the
/// window takes it: a page still loading, or one that just reloaded, gets it as soon as it asks.
pub fn start(app: tauri::AppHandle) {
    let started = std::thread::Builder::new()
        .name("nyxs-clock".into())
        .spawn(move || {
            let Ok(nyxs) = nyxs_dir() else {
                log::warn!("[routines] no home folder: scheduled tasks don't run");
                return;
            };
            let mut failing = String::new();
            let routines_path = nyxs.join("routines.json");
            let ledger_path = scheduler_dir(&nyxs).join("runs.json");
            let files = || (stamp(&routines_path), stamp(&ledger_path));
            // Reading and parsing both files (under their locks) every 15 s found the same, most
            // of the time, for days: now they're read when one changes or a run comes.
            let mut seen: Option<Seen> = None;
            loop {
                if !nothing_new(seen.as_ref(), &files(), Local::now().timestamp_millis()) {
                    seen = None;
                    match look(&nyxs) {
                        Ok(found) => {
                            failing.clear();
                            if found.due {
                                tell(&app, "routines:due");
                            } else {
                                // After the look, which may have written them.
                                seen = Some(Seen {
                                    files: files(),
                                    next: found.next,
                                    at: Local::now().timestamp_millis(),
                                });
                            }
                        }
                        Err(e) if e != failing => {
                            log::warn!("[routines] {e}");
                            failing = e;
                        }
                        Err(_) => {}
                    }
                }
                let now = Local::now();
                if lock(&REMINDERS)
                    .iter()
                    .any(|at| *at <= now.timestamp_millis())
                {
                    tell(&app, "reminders:due");
                }
                // On the minute, when a task's time comes.
                let minute = minute_of(&now) + Duration::milliseconds(60_050) - now;
                std::thread::sleep(minute.to_std().unwrap_or(MAX_WAIT).min(MAX_WAIT));
            }
        });
    if let Err(e) = started {
        log::error!("[routines] couldn't start the clock: {e}");
    }
}

fn tell(app: &tauri::AppHandle, event: &str) {
    use tauri::Emitter;
    let _ = app.emit_to(crate::MAIN_LABEL, event, ());
}

/// The runs to start now and the missed ones to ask about, of the tasks `models` can run. `page` identifies the page asking: runs
/// handed to an earlier page of this window that never started come back.
#[tauri::command(async)]
pub fn routines_take(page: String, models: Models) -> Result<Taken, String> {
    let nyxs = nyxs_dir()?;
    if !nyxs.join("routines.json").exists() {
        return Ok(Taken::default());
    }
    hold_owner(&nyxs);
    let caller = Caller {
        pid: std::process::id(),
        page: &page,
        models: &models,
    };
    let now = Local::now();
    with_files(&nyxs, |routines, ledger| {
        take(routines, ledger, &now, &caller, |pid| {
            owner_gone(&nyxs, pid)
        })
    })
}

/// The window started these runs (or couldn't): they aren't given out again.
#[tauri::command(async)]
pub fn routines_started(run_ids: Vec<String>) -> Result<(), String> {
    with_files(&nyxs_dir()?, |_, ledger| {
        ledger
            .handed
            .retain(|h| h.pid != std::process::id() || !run_ids.contains(&h.run_id));
    })
}

/// The user's answer about missed runs: the ones to start now, none when they let them go.
#[tauri::command(async)]
pub fn routines_answer(
    run_ids: Vec<String>,
    run: bool,
    page: String,
    models: Models,
) -> Result<Vec<Run>, String> {
    let nyxs = nyxs_dir()?;
    hold_owner(&nyxs);
    let caller = Caller {
        pid: std::process::id(),
        page: &page,
        models: &models,
    };
    with_files(&nyxs, |routines, ledger| {
        answer(routines, ledger, &run_ids, run, &caller)
    })
}

/// Saves the tasks and settings the app changed from `base`, what it had read, to `next`.
#[tauri::command(async)]
pub fn routines_save(base: Map<String, Value>, next: Map<String, Value>) -> Result<(), String> {
    let now = Local::now();
    with_files(&nyxs_dir()?, |routines, ledger| {
        merge_edits(routines, &base, &next);
        refresh(routines, ledger, &now);
    })
}

/// The times (Unix ms) of every reminder still to come, for the clock to say when one is due.
#[tauri::command]
pub fn reminders_watch(times: Vec<i64>) {
    *lock(&REMINDERS) = times;
}

/// Whether the caller is the one to show this reminder: each is shown once on this PC.
#[tauri::command(async)]
pub fn reminder_claim(thread_id: String, at: i64) -> Result<bool, String> {
    with_files(&nyxs_dir()?, |_, ledger| {
        claim_reminder(
            ledger,
            format!("{thread_id}:{at}"),
            Local::now().timestamp_millis(),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cron::new_york::{at, NewYork};
    use serde_json::json;

    const READY: &Models = &Models {
        offered: BTreeMap::new(),
        selected: true,
    };
    const NO_MODEL: &Models = &Models {
        offered: BTreeMap::new(),
        selected: false,
    };
    const ME: Caller = Caller {
        pid: 1,
        page: "page",
        models: READY,
    };
    const MIN: i64 = 60_000;

    #[test]
    fn the_clock_reads_the_tasks_again_only_when_something_may_have_changed() {
        let t = std::time::SystemTime::UNIX_EPOCH;
        let files = (Some((10, Some(t))), Some((20, Some(t))));
        let seen = Seen {
            files,
            next: Some(100 * MIN),
            at: 0,
        };
        assert!(!nothing_new(None, &files, 0), "nothing seen yet");
        assert!(nothing_new(Some(&seen), &files, MIN));
        // A file written, by this window or another Nyxs.
        let written = (Some((11, Some(t))), files.1);
        assert!(!nothing_new(Some(&seen), &written, MIN));
        // The run it was waiting for came.
        let due = Seen {
            next: Some(2 * MIN),
            ..seen.clone()
        };
        assert!(!nothing_new(Some(&due), &files, 2 * MIN));
        // And now and then whatever happens.
        assert!(!nothing_new(Some(&seen), &files, LOOK_AT_LEAST_EVERY_MS));
        let none_due = Seen { next: None, ..seen };
        assert!(nothing_new(Some(&none_due), &files, 4 * MIN));
    }

    /// The files of one test, in memory.
    struct Pc {
        routines: Map<String, Value>,
        ledger: Ledger,
    }

    impl Pc {
        fn new(routines: Value) -> Self {
            Self {
                routines: routines.as_object().unwrap().clone(),
                ledger: Ledger::default(),
            }
        }
        fn look(&mut self, now: DateTime<NewYork>) {
            refresh(&mut self.routines, &mut self.ledger, &now);
        }
        fn take_as(&mut self, now: DateTime<NewYork>, caller: &Caller) -> (Vec<String>, usize) {
            let t = take(&mut self.routines, &mut self.ledger, &now, caller, |_| {
                false
            });
            (
                t.run.into_iter().map(|r| r.run_id).collect(),
                t.missed.len(),
            )
        }
        /// How many runs start now; they start at once.
        fn runs(&mut self, now: DateTime<NewYork>) -> usize {
            let n = self.take_as(now, &ME).0.len();
            self.ledger.handed.clear();
            n
        }
        fn task(&self) -> &Map<String, Value> {
            tasks_of(&self.routines).next().unwrap()
        }
    }

    fn daily(extra: Value) -> Value {
        let mut task =
            json!({ "id": "a", "name": "A", "prompt": "hi", "cron": "0 9 * * *", "enabled": true });
        for (k, v) in extra.as_object().unwrap() {
            task[k] = v.clone();
        }
        json!({ "teams": [], "tasks": [task] })
    }

    #[test]
    fn a_task_runs_once_in_its_minute_and_waits_for_the_next_day() {
        let mut pc = Pc::new(daily(json!({})));
        pc.look(at(5, 4, 8, 59));
        assert_eq!(
            ms(pc.task(), "nextRunAt"),
            Some(at(5, 4, 9, 0).timestamp_millis())
        );
        assert_eq!(pc.runs(at(5, 4, 8, 59)), 0);
        let on_time = at(5, 4, 9, 0) + Duration::seconds(7);
        assert_eq!(pc.runs(on_time), 1);
        assert_eq!(pc.runs(on_time + Duration::seconds(15)), 0);
        assert_eq!(pc.runs(at(5, 4, 9, 5)), 0);
        assert_eq!(ms(pc.task(), "lastRunAt"), Some(on_time.timestamp_millis()));
        assert_eq!(
            ms(pc.task(), "nextRunAt"),
            Some(at(5, 5, 9, 0).timestamp_millis())
        );
        assert_eq!(pc.runs(at(5, 5, 9, 0)), 1);
    }

    #[test]
    fn an_older_copy_of_the_file_saved_over_it_doesnt_run_the_task_again() {
        let mut pc = Pc::new(daily(json!({})));
        pc.look(at(5, 4, 8, 59));
        let before = pc.routines.clone();
        assert_eq!(pc.runs(at(5, 4, 9, 0)), 1);
        pc.routines = before;
        assert_eq!(pc.runs(at(5, 4, 9, 0) + Duration::seconds(30)), 0);
        assert_eq!(pc.runs(at(5, 4, 9, 3)), 0);
    }

    #[test]
    fn a_task_run_by_an_older_nyxs_isnt_run_again() {
        let mut pc = Pc::new(daily(json!({})));
        pc.look(at(5, 4, 8, 59));
        let ran = at(5, 4, 9, 0).timestamp_millis() + 4000;
        set_stamp(
            pc.routines["tasks"][0].as_object_mut().unwrap(),
            "lastRunAt",
            Some(ran),
        );
        assert_eq!(pc.runs(at(5, 4, 9, 0) + Duration::seconds(20)), 0);
        assert_eq!(pc.runs(at(5, 5, 9, 0)), 1);
    }

    #[test]
    fn a_run_a_few_minutes_late_runs_and_a_later_one_goes_by_the_users_choice() {
        for (policy, hour, run, ask) in [
            (None, 9, 1, 0),
            (None, 14, 0, 1),
            (Some("ask"), 14, 0, 1),
            (Some("run"), 14, 1, 0),
            (Some("skip"), 14, 0, 0),
        ] {
            let mut pc = Pc::new(daily(json!({})));
            if let Some(p) = policy {
                pc.routines.insert("missedRuns".into(), p.into());
            }
            pc.look(at(5, 4, 8, 0));
            // The PC slept until then.
            let (runs, missed) = pc.take_as(at(5, 4, hour, 8), &ME);
            assert_eq!((runs.len(), missed), (run, ask), "{policy:?} at {hour}:08");
            assert_eq!(
                pc.ledger.tasks["a"].next,
                Some(at(5, 5, 9, 0).timestamp_millis())
            );
        }
    }

    #[test]
    fn a_missed_run_waits_for_its_answer_and_is_answered_once() {
        let mut pc = Pc::new(daily(json!({})));
        pc.look(at(5, 4, 8, 0));
        pc.take_as(at(5, 4, 14, 0), &ME);
        // Still there for the next page, and after a restart (it's in the ledger).
        let (_, missed) = pc.take_as(at(5, 4, 14, 1), &Caller { page: "new", ..ME });
        assert_eq!(missed, 1);
        let id = vec![run_id("a", at(5, 4, 9, 0).timestamp_millis())];
        let first = answer(&pc.routines, &mut pc.ledger, &id, true, &ME);
        let second = answer(&pc.routines, &mut pc.ledger, &id, true, &ME);
        assert_eq!((first.len(), second.len()), (1, 0));
        assert_eq!(pc.take_as(at(5, 4, 14, 2), &ME), (vec![], 0));
    }

    #[test]
    fn a_missed_run_of_a_task_turned_off_isnt_asked_about() {
        let mut pc = Pc::new(daily(json!({})));
        pc.look(at(5, 4, 8, 0));
        assert_eq!(pc.take_as(at(5, 4, 14, 0), &ME).1, 1);
        pc.routines["tasks"][0]["enabled"] = false.into();
        assert_eq!(pc.take_as(at(5, 4, 14, 1), &ME).1, 0);
    }

    #[test]
    fn a_run_the_page_never_started_comes_back_to_the_next_page_only() {
        let mut pc = Pc::new(daily(json!({})));
        let (handed, _) = pc.take_as(at(5, 4, 9, 0), &ME);
        assert_eq!(handed.len(), 1);
        // The same page and another Nyxs don't get it again.
        assert_eq!(pc.take_as(at(5, 4, 9, 1), &ME).0.len(), 0);
        let other = Caller {
            pid: 2,
            page: "x",
            ..ME
        };
        assert_eq!(pc.take_as(at(5, 4, 9, 1), &other).0.len(), 0);
        // The window reloaded before starting it.
        let reloaded = Caller { page: "new", ..ME };
        assert_eq!(pc.take_as(at(5, 4, 9, 2), &reloaded).0, handed);
        assert_eq!(pc.take_as(at(5, 4, 9, 2), &reloaded).0.len(), 0);
        // That Nyxs ended and another one starts hours later: it asks.
        let t = take(
            &mut pc.routines,
            &mut pc.ledger,
            &at(5, 4, 15, 0),
            &other,
            |pid| pid == 1,
        );
        assert_eq!((t.run.len(), t.missed.len()), (0, 1));
    }

    #[test]
    fn a_window_with_no_model_leaves_the_task_to_another_one() {
        let mut pc = Pc::new(daily(json!({})));
        let bare = Caller {
            pid: 2,
            models: NO_MODEL,
            ..ME
        };
        assert_eq!(pc.take_as(at(5, 4, 9, 0), &bare), (vec![], 0));
        assert_eq!(ms(pc.task(), "lastRunAt"), None);
        assert_eq!(pc.runs(at(5, 4, 9, 0)), 1);
        assert_eq!(pc.take_as(at(5, 4, 9, 1), &bare), (vec![], 0));
    }

    #[test]
    fn a_task_goes_by_its_own_model_when_its_on_offer() {
        let models = |own: Option<bool>, selected| Models {
            offered: own.map(|can| ("m1".to_string(), can)).into_iter().collect(),
            selected,
        };
        for (own, selected, runs) in [
            (Some(true), false, 1),
            (Some(false), true, 0),
            // No longer on offer: it runs on the selected one, as it always has.
            (None, true, 1),
            (None, false, 0),
        ] {
            let mut pc = Pc::new(daily(json!({ "model": "m1" })));
            let models = models(own, selected);
            let caller = Caller {
                models: &models,
                ..ME
            };
            let got = pc.take_as(at(5, 4, 9, 0), &caller).0.len();
            assert_eq!(got, runs, "own {own:?}, selected {selected}");
        }
    }

    #[test]
    fn with_no_model_anywhere_the_task_waits_and_is_asked_about_once_there_is_one() {
        let bare = Caller {
            models: NO_MODEL,
            ..ME
        };
        // A model a few minutes later: it just runs.
        let mut pc = Pc::new(daily(json!({})));
        assert_eq!(pc.take_as(at(5, 4, 9, 0), &bare), (vec![], 0));
        assert_eq!(pc.runs(at(5, 4, 9, 6)), 1);
        // Days later, with the clock looking meanwhile: asked about, once.
        let mut pc = Pc::new(daily(json!({})));
        pc.look(at(5, 4, 8, 0));
        for (day, hour) in [(4, 9), (4, 20), (5, 9), (6, 12)] {
            assert_eq!(pc.take_as(at(5, day, hour, 0), &bare), (vec![], 0));
            pc.look(at(5, day, hour, 1));
        }
        assert_eq!(pc.take_as(at(5, 6, 13, 0), &ME), (vec![], 1));
        // The model goes away with the question open: neither asked, nor lost if answered.
        assert_eq!(pc.take_as(at(5, 6, 13, 2), &bare), (vec![], 0));
        let id = vec![run_id("a", at(5, 4, 9, 0).timestamp_millis())];
        assert!(answer(&pc.routines, &mut pc.ledger, &id, true, &bare).is_empty());
        assert_eq!(
            answer(&pc.routines, &mut pc.ledger, &id, true, &ME).len(),
            1
        );
    }

    #[test]
    fn a_run_lost_in_a_reload_waits_for_a_model_too() {
        let mut pc = Pc::new(daily(json!({})));
        assert_eq!(pc.take_as(at(5, 4, 9, 0), &ME).0.len(), 1);
        let reloaded = |models| Caller {
            page: "new",
            models,
            ..ME
        };
        assert_eq!(pc.take_as(at(5, 4, 9, 1), &reloaded(NO_MODEL)).0.len(), 0);
        assert_eq!(pc.take_as(at(5, 4, 9, 2), &reloaded(READY)).0.len(), 1);
    }

    #[test]
    fn a_task_of_every_few_minutes_runs_once_after_a_sleep() {
        let mut pc = Pc::new(daily(json!({ "cron": "*/5 * * * *" })));
        assert_eq!(pc.runs(at(5, 4, 8, 0)), 1);
        let (runs, missed) = pc.take_as(at(5, 4, 11, 7), &ME);
        assert_eq!(runs, vec![run_id("a", at(5, 4, 11, 0).timestamp_millis())]);
        assert_eq!(missed, 0);
        pc.ledger.handed.clear();
        assert_eq!(pc.runs(at(5, 4, 11, 9)), 0);
        assert_eq!(pc.runs(at(5, 4, 11, 10)), 1);
    }

    #[test]
    fn the_hour_the_clocks_repeat_doesnt_run_a_task_twice() {
        let mut pc = Pc::new(daily(json!({ "cron": "30 1 * * *" })));
        pc.look(at(11, 1, 1, 0));
        let first = at(11, 1, 1, 30);
        let runs: usize = (0..120)
            .map(|m| pc.runs(first + Duration::minutes(m)))
            .sum();
        assert_eq!(runs, 1);
    }

    #[test]
    fn a_task_in_the_hour_the_clocks_skip_still_runs_that_day() {
        let mut pc = Pc::new(daily(json!({ "cron": "30 2 * * *" })));
        let midnight = at(3, 8, 0, 0);
        pc.look(midnight);
        let runs: usize = (0..360)
            .map(|m| pc.runs(midnight + Duration::minutes(m)))
            .sum();
        assert_eq!(runs, 1);
    }

    #[test]
    fn a_changed_schedule_or_a_task_turned_on_again_waits_for_its_new_time() {
        let mut pc = Pc::new(daily(json!({})));
        pc.look(at(5, 4, 8, 0));
        pc.routines["tasks"][0]["cron"] = "0 18 * * *".into();
        assert_eq!(pc.take_as(at(5, 4, 12, 0), &ME), (vec![], 0));
        assert_eq!(
            ms(pc.task(), "nextRunAt"),
            Some(at(5, 4, 18, 0).timestamp_millis())
        );
        pc.routines["tasks"][0]["enabled"] = false.into();
        pc.look(at(5, 4, 12, 1));
        assert_eq!(ms(pc.task(), "nextRunAt"), None);
        pc.routines["tasks"][0]["enabled"] = true.into();
        assert_eq!(pc.take_as(at(5, 5, 12, 0), &ME), (vec![], 0));
    }

    #[test]
    fn a_task_written_by_an_agent_gets_its_next_run() {
        // "Create with Nyxs": no stamps in the file.
        let mut pc = Pc::new(daily(json!({})));
        pc.look(at(5, 4, 8, 0));
        assert_eq!(
            ms(pc.task(), "nextRunAt"),
            Some(at(5, 4, 9, 0).timestamp_millis())
        );
        // Missed before its first run, it's asked about like any other.
        assert_eq!(pc.take_as(at(5, 4, 20, 0), &ME).1, 1);
    }

    #[test]
    fn the_tasks_of_an_earlier_version_keep_their_place() {
        let nine = at(5, 4, 9, 0).timestamp_millis();
        let mut pc = Pc::new(daily(json!({ "nextRunAt": nine })));
        assert_eq!(pc.take_as(at(5, 4, 12, 0), &ME).1, 1);
        let mut pc = Pc::new(daily(
            json!({ "nextRunAt": nine, "lastRunAt": nine + 2000 }),
        ));
        assert_eq!(pc.take_as(at(5, 4, 12, 0), &ME), (vec![], 0));
    }

    #[test]
    fn a_stamp_from_a_wrong_clock_doesnt_hold_the_task() {
        let ahead = at(12, 30, 9, 0).timestamp_millis();
        let mut pc = Pc::new(daily(json!({ "lastRunAt": ahead })));
        assert_eq!(pc.runs(at(5, 4, 9, 0)), 1);
    }

    #[test]
    fn saving_the_form_keeps_what_changed_in_the_file_meanwhile() {
        let base = json!({ "teams": [], "tasks": [
            { "id": "a", "name": "A", "cron": "0 9 * * *", "enabled": true },
            { "id": "b", "name": "B", "cron": "0 9 * * *", "enabled": true },
            { "id": "c", "name": "C", "cron": "0 9 * * *", "enabled": true },
        ] });
        // Meanwhile `a` ran, an agent renamed `b` and added `d`.
        let mut now = base.clone();
        now["tasks"][0]["lastRunAt"] = 5000.into();
        now["tasks"][1]["name"] = "B2".into();
        now["tasks"]
            .as_array_mut()
            .unwrap()
            .push(json!({ "id": "d", "name": "D" }));
        // The user edits `a`, deletes `c`, adds `e` and changes a setting.
        let next = json!({ "teams": [], "wakeToRun": true, "tasks": [
            { "id": "e", "name": "E" },
            { "id": "a", "name": "A2", "cron": "0 9 * * *", "enabled": true, "nextRunAt": 1 },
            { "id": "b", "name": "B", "cron": "0 9 * * *", "enabled": true },
        ] });
        let map = |v: &Value| v.as_object().unwrap().clone();
        let mut file = map(&now);
        merge_edits(&mut file, &map(&base), &map(&next));
        let names: Vec<&str> = tasks_of(&file)
            .map(|t| t["name"].as_str().unwrap())
            .collect();
        assert_eq!(names, ["E", "A2", "B2", "D"]);
        assert_eq!(ms(tasks_of(&file).nth(1).unwrap(), "lastRunAt"), Some(5000));
        assert_eq!(file["wakeToRun"], true);
    }

    #[test]
    fn a_reminder_is_shown_once() {
        let mut l = Ledger::default();
        assert!(claim_reminder(&mut l, "t:5".into(), 10));
        assert!(!claim_reminder(&mut l, "t:5".into(), 20));
        assert!(claim_reminder(&mut l, "t:9".into(), 20));
        claim_reminder(&mut l, "u:1".into(), 21 + KEEP_REMINDERS_MS);
        assert_eq!(l.reminders.len(), 1);
    }

    /// A `.nyxs` folder of its own, gone when the test ends.
    struct TempNyxs(PathBuf);

    impl TempNyxs {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("nyxs-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn routines(&self) -> PathBuf {
            self.0.join("routines.json")
        }
    }

    impl Drop for TempNyxs {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn several_windows_asking_at_once_get_one_run_between_them() {
        let nyxs = TempNyxs::new("routines-race");
        std::fs::write(nyxs.routines(), daily(json!({})).to_string()).unwrap();
        let now = at(5, 4, 9, 0);
        let total: usize = std::thread::scope(|s| {
            let asks: Vec<_> = (0..8)
                .map(|pid| {
                    let dir = &nyxs.0;
                    s.spawn(move || {
                        let caller = Caller { pid, ..ME };
                        with_files(dir, |r, l| take(r, l, &now, &caller, |_| false))
                            .unwrap()
                            .run
                            .len()
                    })
                })
                .collect();
            asks.into_iter().map(|a| a.join().unwrap()).sum()
        });
        assert_eq!(total, 1);
    }

    #[test]
    fn an_unreadable_file_is_left_alone_and_a_broken_ledger_is_set_aside() {
        let nyxs = TempNyxs::new("routines-broken");
        std::fs::write(nyxs.routines(), "{ \"tasks\": [").unwrap();
        assert!(with_files(&nyxs.0, |r, _| r.clear()).is_err());
        assert_eq!(
            std::fs::read_to_string(nyxs.routines()).unwrap(),
            "{ \"tasks\": ["
        );
        // It already ran: the file's own stamp says so when the ledger is lost.
        let ran = at(5, 4, 9, 0).timestamp_millis() + MIN / 2;
        std::fs::write(
            nyxs.routines(),
            daily(json!({ "lastRunAt": ran })).to_string(),
        )
        .unwrap();
        std::fs::write(scheduler_dir(&nyxs.0).join("runs.json"), "nope").unwrap();
        let now = at(5, 4, 9, 0) + Duration::seconds(45);
        let taken = with_files(&nyxs.0, |r, l| take(r, l, &now, &ME, |_| false)).unwrap();
        assert_eq!(taken, Taken::default());
        assert!(scheduler_dir(&nyxs.0).join("runs.json.corrupt").exists());
    }

    #[test]
    fn a_nyxs_that_ended_is_told_from_one_still_running() {
        let nyxs = TempNyxs::new("routines-owner");
        let held = FileLock::acquire(&owner_path(&nyxs.0, 7), std::time::Duration::ZERO).unwrap();
        assert!(!owner_gone(&nyxs.0, 7));
        drop(held);
        assert!(owner_gone(&nyxs.0, 7));
        assert!(owner_gone(&nyxs.0, 8));
    }
}
