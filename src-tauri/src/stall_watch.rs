//! Freezes the interface can't explain by itself. `src/lib/perfWatch.ts` names the script behind a
//! frame that blocked, but a window also stops when the app's main thread is busy (a plain
//! `#[tauri::command]` runs there), when a WebView2 process fails, or when the PC is saturated.
//! Here each of those leaves its line in the log:
//!
//! - `[native-block]`: the main thread took over a second to answer, and the command it was running.
//! - `[webview-process]`: WebView2's renderer or GPU process ended or stopped answering.
//! - `nyxs_load_now`: how busy the PC was, for the interface to add to its own `[ui-block]` lines.
//!
//! Each goes with what tells its cause: the job the app was on and what it was asked before
//! (`trail.rs`), where the main thread was (`stack.rs`), and whether the PC was short of CPU, of
//! memory or waiting for the disk (`paging.rs`).

#[cfg(windows)]
mod paging;
#[cfg(all(windows, target_arch = "x86_64"))]
mod stack;
pub(crate) mod trail;

use serde::Serialize;
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::thread::ThreadId;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// How often the main thread is asked for an answer, and the PC's CPU is read.
const TICK: Duration = Duration::from_millis(250);
/// The tick with the window out of sight and no work running (`webview_idle`), while the main
/// thread answers: asking it 4 times a second there woke the app for nothing. A question it
/// doesn't answer goes back to `TICK`, so a freeze is still looked at closely.
const RESTING_TICK: Duration = Duration::from_secs(2);
/// Not answering this long is a freeze.
const BLOCK: Duration = Duration::from_secs(1);
/// From here on, what the main thread and the PC are up to is measured: by the time it answers, a
/// freeze's cause is gone.
const LOOK: Duration = Duration::from_millis(500);
/// How many times the main thread is looked at in one block, at a tick each.
#[cfg(all(windows, target_arch = "x86_64"))]
const LOOKS: usize = 12;
/// Still not answering after this long is written at once: the app may never come back to say it.
const STUCK: Duration = Duration::from_secs(5);
/// A gap this long between two ticks of the watcher itself: the PC was asleep, not the app frozen.
const ASLEEP: Duration = Duration::from_secs(10);
/// A minute of CPU readings.
const KEEP_CPU: usize = 240;
/// How many of the latest blocks Diagnostics gets.
const KEEP_BLOCKS: usize = 5;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

pub use trail::doing;
use trail::{current_job, note, trail_before, Past};

// ---- The command the main thread is running

static MAIN_THREAD: OnceLock<ThreadId> = OnceLock::new();
/// A stack: a command that opens a window answers other commands while it waits for it.
static RUNNING: Mutex<Vec<(String, Instant)>> = Mutex::new(Vec::new());

struct Running;

impl Drop for Running {
    fn drop(&mut self) {
        lock(&RUNNING).pop();
    }
}

fn running(command: &str) -> Option<Running> {
    if MAIN_THREAD.get() != Some(&std::thread::current().id()) {
        return None;
    }
    lock(&RUNNING).push((command.to_string(), Instant::now()));
    Some(Running)
}

/// The app's command handler, noting the command the main thread is on. An async command only
/// counts while it's being handed to its own thread.
pub fn watched<R: tauri::Runtime>(
    handler: impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static,
) -> impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static {
    move |invoke| {
        note(invoke.message.command());
        let _running = running(invoke.message.command());
        handler(invoke)
    }
}

// ---- How busy the PC is

/// What a group of Nyxs' own processes (an agent's compilers, WebView2) was using.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Work {
    name: String,
    count: u32,
    /// Share of the whole PC's CPU, 0–100.
    cpu: u32,
    /// What they keep in memory, in MB.
    mb: u32,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Load {
    cpu: Option<u32>,
    memory: Option<u32>,
    work: Vec<Work>,
    /// Of that CPU, what Nyxs and everything it started used: the rest is other programs'.
    own: Option<u32>,
    /// Memory left, in MB, and the share of what the PC can promise (memory and page file) in use.
    free_mb: Option<u32>,
    commit: Option<u32>,
    /// MB a second read back from the disk for lack of memory, or read for the first time.
    read_mbs: Option<u32>,
}

/// Busy and total CPU time since the PC started, in the system's own units.
#[derive(Clone, Copy)]
struct CpuTimes {
    at: Instant,
    busy: u64,
    total: u64,
}

static CPU: Mutex<VecDeque<CpuTimes>> = Mutex::new(VecDeque::new());

#[cfg(windows)]
fn filetime(t: windows_sys::Win32::Foundation::FILETIME) -> u64 {
    (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime)
}

#[cfg(windows)]
fn cpu_times() -> Option<(u64, u64)> {
    use windows_sys::Win32::System::Threading::GetSystemTimes;
    unsafe {
        let (mut idle, mut kernel, mut user) =
            (std::mem::zeroed(), std::mem::zeroed(), std::mem::zeroed());
        if GetSystemTimes(&mut idle, &mut kernel, &mut user) == 0 {
            return None;
        }
        // The kernel's time includes the idle one.
        let total = filetime(kernel) + filetime(user);
        Some((total.saturating_sub(filetime(idle)), total))
    }
}

#[cfg(target_os = "linux")]
fn cpu_times() -> Option<(u64, u64)> {
    let stat = std::fs::read_to_string("/proc/stat").ok()?;
    let fields: Vec<u64> = stat
        .lines()
        .next()?
        .split_whitespace()
        .skip(1)
        .take(8)
        .filter_map(|n| n.parse().ok())
        .collect();
    let total: u64 = fields.iter().sum();
    let idle = fields.get(3)? + fields.get(4)?;
    Some((total.saturating_sub(idle), total))
}

#[cfg(not(any(windows, target_os = "linux")))]
fn cpu_times() -> Option<(u64, u64)> {
    None
}

fn sample_cpu(now: Instant) {
    let Some((busy, total)) = cpu_times() else {
        return;
    };
    let mut all = lock(&CPU);
    all.push_back(CpuTimes {
        at: now,
        busy,
        total,
    });
    if all.len() > KEEP_CPU {
        all.pop_front();
    }
}

/// The PC's CPU over the last `window`, 0–100.
fn cpu_over(samples: &VecDeque<CpuTimes>, window: Duration) -> Option<u32> {
    let last = samples.back()?;
    let first = samples
        .iter()
        .rev()
        .skip(1)
        .find(|s| last.at.duration_since(s.at) >= window)
        .or_else(|| samples.front())?;
    let total = last.total.checked_sub(first.total).filter(|t| *t > 0)?;
    Some((last.busy.saturating_sub(first.busy) * 100 / total).min(100) as u32)
}

#[cfg(windows)]
struct Process {
    pid: u32,
    parent: u32,
    name: String,
}

#[cfg(windows)]
fn processes() -> Vec<Process> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    let mut out = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return out;
        }
        let mut e: PROCESSENTRY32W = std::mem::zeroed();
        e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(snap, &mut e) != 0;
        while more {
            let len = e
                .szExeFile
                .iter()
                .position(|c| *c == 0)
                .unwrap_or(e.szExeFile.len());
            let name = String::from_utf16_lossy(&e.szExeFile[..len]);
            out.push(Process {
                pid: e.th32ProcessID,
                parent: e.th32ParentProcessID,
                name: name.trim_end_matches(".exe").to_string(),
            });
            more = Process32NextW(snap, &mut e) != 0;
        }
        CloseHandle(snap);
    }
    out
}

/// `root` and everything it started. Only these are named in the log: which other programs the
/// user has open is none of its business.
#[cfg(windows)]
fn tree_of(root: u32, all: Vec<Process>) -> Vec<Process> {
    let mut pids = std::collections::HashSet::from([root]);
    loop {
        let before = pids.len();
        for p in &all {
            if pids.contains(&p.parent) {
                pids.insert(p.pid);
            }
        }
        if pids.len() == before {
            break;
        }
    }
    all.into_iter().filter(|p| pids.contains(&p.pid)).collect()
}

/// The CPU time a process has used, in 100 ns units, and the memory only it uses, in bytes.
#[cfg(windows)]
fn process_usage(pid: u32) -> Option<(u64, u64)> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::ProcessStatus::{
        K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX,
    };
    use windows_sys::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return None;
        }
        let (mut made, mut ended, mut kernel, mut user) = (
            std::mem::zeroed(),
            std::mem::zeroed(),
            std::mem::zeroed(),
            std::mem::zeroed(),
        );
        let ok = GetProcessTimes(h, &mut made, &mut ended, &mut kernel, &mut user) != 0;
        let mut memory: PROCESS_MEMORY_COUNTERS_EX = std::mem::zeroed();
        let size = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
        memory.cb = size;
        K32GetProcessMemoryInfo(h, (&raw mut memory).cast(), size);
        CloseHandle(h);
        ok.then(|| {
            (
                filetime(kernel) + filetime(user),
                memory.PrivateUsage as u64,
            )
        })
    }
}

/// What Nyxs' own processes use between its start and `finish`.
struct Meter {
    #[cfg(windows)]
    tree: Vec<(Process, Option<u64>)>,
    #[cfg(windows)]
    started: Instant,
}

#[cfg(windows)]
impl Meter {
    fn start() -> Meter {
        paging::since_last();
        let tree = tree_of(std::process::id(), processes());
        Meter {
            tree: tree
                .into_iter()
                .map(|p| {
                    let before = process_usage(p.pid).map(|(time, _)| time);
                    (p, before)
                })
                .collect(),
            started: Instant::now(),
        }
    }

    /// The load, with the PC's CPU over the last `window`.
    fn finish(self, window: Duration) -> Load {
        let cores = std::thread::available_parallelism().map_or(1, |n| n.get()) as u128;
        let capacity = (self.started.elapsed().as_nanos() / 100 * cores).max(1);
        let used: Vec<(String, u64, u64)> = self
            .tree
            .into_iter()
            .map(|(p, before)| {
                let now = process_usage(p.pid);
                let spent = before
                    .zip(now)
                    .map_or(0, |(before, (now, _))| now.saturating_sub(before));
                (p.name, spent, now.map_or(0, |(_, memory)| memory))
            })
            .collect();
        let own: u64 = used.iter().map(|(_, spent, _)| spent).sum();
        Load {
            own: Some(share(own, capacity)),
            work: busiest(used, capacity),
            read_mbs: paging::since_last().map(|r| r.round() as u32),
            ..pc_load(window)
        }
    }
}

#[cfg(not(windows))]
impl Meter {
    fn start() -> Meter {
        Meter {}
    }

    fn finish(self, window: Duration) -> Load {
        pc_load(window)
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
fn share(spent: u64, capacity: u128) -> u32 {
    (u128::from(spent) * 100 / capacity).min(100) as u32
}

/// The groups of processes using the most CPU, from each one's name, CPU time and memory.
#[cfg_attr(not(windows), allow(dead_code))]
fn busiest(used: impl IntoIterator<Item = (String, u64, u64)>, capacity: u128) -> Vec<Work> {
    let mut groups = std::collections::BTreeMap::<String, (u32, u64, u64)>::new();
    for (name, spent, memory) in used {
        let g = groups.entry(name).or_default();
        g.0 += 1;
        g.1 += spent;
        g.2 += memory;
    }
    let mut all: Vec<Work> = groups
        .into_iter()
        .map(|(name, (count, spent, memory))| Work {
            name,
            count,
            cpu: share(spent, capacity),
            mb: (memory / 1_000_000) as u32,
        })
        // One that only holds memory matters too, when that's what the PC is short of.
        .filter(|w| w.cpu > 0 || w.mb >= 1_000)
        .collect();
    all.sort_by_key(|w| std::cmp::Reverse((w.cpu, w.mb)));
    all.truncate(6);
    all
}

fn pc_load(window: Duration) -> Load {
    #[allow(unused_mut)]
    let mut load = Load {
        cpu: cpu_over(&lock(&CPU), window),
        memory: crate::system_memory::system_memory_load(),
        ..Load::default()
    };
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
        let mut m: MEMORYSTATUSEX = std::mem::zeroed();
        m.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
        if GlobalMemoryStatusEx(&mut m) != 0 {
            let promised = m.ullTotalPageFile.saturating_sub(m.ullAvailPageFile);
            load.free_mb = Some((m.ullAvailPhys / 1_000_000) as u32);
            load.commit = Some(share(promised, u128::from(m.ullTotalPageFile.max(1))));
        }
    }
    load
}

/// How busy the PC was over the last `window`, and what Nyxs itself is running now.
fn load_over(window: Duration) -> Load {
    let meter = Meter::start();
    std::thread::sleep(Duration::from_millis(200));
    meter.finish(window)
}

fn describe_load(load: &Load) -> String {
    let mut parts = Vec::new();
    if let Some(cpu) = load.cpu {
        parts.push(format!("CPU {cpu}%"));
    }
    if let Some(memory) = load.memory {
        parts.push(format!("memory {memory}%"));
    }
    if let Some(rate) = load.read_mbs.filter(|r| *r > 0) {
        parts.push(format!("reading {rate} MB/s from the disk"));
    }
    for w in &load.work {
        parts.push(format!("{} ×{} {}%", w.name, w.count, w.cpu));
    }
    parts.join(", ")
}

/// How busy the PC was over the last `window_ms`, and what Nyxs itself is running now.
#[tauri::command(async)]
pub fn nyxs_load_now(window_ms: u64) -> Load {
    load_over(Duration::from_millis(window_ms.clamp(1_000, 60_000)))
}

// ---- The watcher

/// A time the main thread didn't answer, for Help › Diagnostics.
#[derive(Serialize, Clone)]
pub struct NativeBlock {
    /// When it stopped answering, in ms since the epoch.
    at: u64,
    duration: u64,
    command: Option<String>,
    load: Load,
}

static BLOCKS: Mutex<(u32, VecDeque<NativeBlock>)> = Mutex::new((0, VecDeque::new()));

/// How many times the main thread froze since start-up, and the latest ones, newest first.
#[tauri::command]
pub fn nyxs_native_blocks() -> (u32, Vec<NativeBlock>) {
    let all = lock(&BLOCKS);
    (all.0, all.1.iter().rev().cloned().collect())
}

/// What tells a freeze's or a crash's cause, besides how busy the PC was.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
struct Clues {
    /// The job under way that wasn't a command (`doing`).
    task: Option<String>,
    /// How much of the block the main thread spent running, 0–100: next to nothing, it was waiting.
    main_cpu: Option<u32>,
    /// Where it was, the innermost call first, and in how many of the looks it was there.
    stack: Vec<String>,
    seen: Option<(u32, u32)>,
    trail: Vec<Past>,
}

static VERSION: OnceLock<String> = OnceLock::new();

/// A freeze, a failed process or a panic waiting for the interface to report it
/// (`errorReports.ts`). Kept here until it asks: when it's the interface that ended, the next page
/// takes it.
#[derive(Serialize, Clone)]
struct Fault {
    kind: &'static str,
    cause: String,
    message: String,
    duration: Option<u64>,
    load: Option<Load>,
    clues: Clues,
    /// The app's version it happened in: the next start may be another one.
    version: Option<&'static str>,
}

impl Fault {
    fn new(kind: &'static str, cause: String, message: String) -> Fault {
        Fault {
            kind,
            cause,
            message,
            duration: None,
            load: None,
            clues: Clues {
                task: current_job().map(Into::into),
                trail: trail_before(Instant::now()),
                ..Clues::default()
            },
            version: VERSION.get().map(String::as_str),
        }
    }
}

static FAULTS: Mutex<Vec<serde_json::Value>> = Mutex::new(Vec::new());
const KEEP_FAULTS: usize = 20;

/// The faults since the last time this was asked.
#[tauri::command]
pub fn nyxs_take_faults() -> Vec<serde_json::Value> {
    std::mem::take(&mut *lock(&FAULTS))
}

fn add_fault(app: &tauri::AppHandle, fault: Fault) {
    use tauri::Emitter;
    let mut all = lock(&FAULTS);
    if all.len() < KEEP_FAULTS {
        all.extend(serde_json::to_value(fault));
    }
    drop(all);
    let _ = app.emit_to("main", "nyxs-fault", ());
}

// ---- A fault the app may not live to report

/// Where it's left for the next start.
static LEFT: OnceLock<PathBuf> = OnceLock::new();
static IS_LEFT: AtomicBool = AtomicBool::new(false);

fn leave(fault: &Fault) {
    let (Some(path), Ok(json)) = (LEFT.get(), serde_json::to_vec(fault)) else {
        return;
    };
    if std::fs::write(path, json).is_ok() {
        IS_LEFT.store(true, Ordering::Relaxed);
    }
}

/// The app came through: what was left is reported as any other.
fn forget_left() {
    if IS_LEFT.swap(false, Ordering::Relaxed) {
        if let Some(path) = LEFT.get() {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// What the last run left, if it ended without getting over it. One cut short as it was being
/// written is dropped: there's nothing in it to tell.
fn take_left(path: &std::path::Path) -> Option<serde_json::Value> {
    let json = std::fs::read(path).ok()?;
    let _ = std::fs::remove_file(path);
    let fault = serde_json::from_slice::<serde_json::Value>(&json).ok()?;
    fault["message"].is_string().then_some(fault)
}

static CLOSING: AtomicBool = AtomicBool::new(false);

/// The app is closing: its main thread stops the agents and answers nobody, which is no freeze.
pub fn closing() {
    CLOSING.store(true, Ordering::Relaxed);
    forget_left();
}

/// Reports the app's own panics, named by where they happened: one in a background thread leaves
/// something not working and no other trace.
fn watch_panics(app: &tauri::AppHandle) {
    let app = app.clone();
    let before = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        before(info);
        let at = info.location().map_or("?".to_string(), |l| {
            let file = l.file().rsplit(['/', '\\']).next().unwrap_or_default();
            format!("{file}:{}", l.line())
        });
        let said = info.payload();
        let said = said
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| said.downcast_ref::<String>().cloned())
            .unwrap_or_default();
        let on_main = MAIN_THREAD.get() == Some(&std::thread::current().id());
        let app = app.clone();
        // On a thread of its own: this one may hold any of the locks this needs.
        let told = std::thread::Builder::new().spawn(move || {
            let line = format!("[panic] at {at}: {said}");
            log::error!("{line}");
            let fault = Fault::new("error", format!("panic:{at}"), line);
            if on_main {
                leave(&fault);
            }
            add_fault(&app, fault);
        });
        // The main thread's takes the app down as soon as this returns.
        if let (true, Ok(told)) = (on_main, told) {
            let started = Instant::now();
            while !told.is_finished() && started.elapsed() < Duration::from_millis(500) {
                std::thread::sleep(Duration::from_millis(5));
            }
        }
    }));
}

// ---- The graphics driver

/// A graphics card's driver, as Windows has it in the registry.
#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(not(windows), allow(dead_code))]
struct Driver {
    card: String,
    version: String,
    /// When its registry key was last written, in ms since the epoch.
    written: u64,
}

/// The drivers when the app started.
static DRIVERS: OnceLock<Vec<Driver>> = OnceLock::new();
/// How long after a fault the driver is looked at: Windows restarts the card, which ends the GPU
/// process, some seconds before it finishes writing down the new version.
const DRIVER_SETTLES: Duration = Duration::from_secs(15);
/// A driver written this long before that look is the one whose installation caused the fault.
const DRIVER_RECENT: Duration = Duration::from_secs(60);

#[cfg(windows)]
fn drivers() -> Vec<Driver> {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    /// From 1601, where Windows counts from, to 1970, in ms.
    const EPOCH_MS: u64 = 11_644_473_600_000;
    let Ok(class) = winreg::RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(
        r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}",
    ) else {
        return Vec::new();
    };
    class
        .enum_keys()
        .flatten()
        .filter_map(|name| {
            let key = class.open_subkey(name).ok()?;
            let at = key.query_info().ok()?.last_write_time;
            let at = (u64::from(at.dwHighDateTime) << 32) | u64::from(at.dwLowDateTime);
            Some(Driver {
                card: key.get_value("DriverDesc").ok()?,
                version: key.get_value("DriverVersion").ok()?,
                written: (at / 10_000).saturating_sub(EPOCH_MS),
            })
        })
        .collect()
}

#[cfg(not(windows))]
fn drivers() -> Vec<Driver> {
    Vec::new()
}

/// The card whose driver was replaced just before `now` (ms since the epoch), in words.
fn just_updated(before: &[Driver], after: &[Driver], now: u64) -> Option<String> {
    after.iter().find_map(|d| {
        let old = before.iter().find(|b| b.card == d.card)?;
        let recent = now.saturating_sub(d.written) <= DRIVER_RECENT.as_millis() as u64;
        (old.version != d.version && recent)
            .then(|| format!("{}, {} to {}", d.card, old.version, d.version))
    })
}

/// Reports a fault that installing a graphics driver also causes, unless that's what it was: the
/// card restarts under every open program, and there's nothing to fix in the app.
fn add_graphics_fault(app: &tauri::AppHandle, fault: Fault) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(DRIVER_SETTLES);
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        match DRIVERS
            .get()
            .and_then(|before| just_updated(before, &drivers(), now))
        {
            Some(which) => log::info!(
                "not reported, the graphics driver was being updated ({which}): {}",
                fault.message
            ),
            None => add_fault(&app, fault),
        }
    });
}

#[derive(Debug, PartialEq)]
enum Step {
    /// Ask the main thread to answer.
    Ask,
    Wait,
    /// Still waiting after `STUCK`; said once per block.
    Stuck(Duration),
    /// It answered, late. The next tick asks again.
    Blocked(Duration),
}

/// One question to the main thread at a time, on the watcher's clock.
struct Watch {
    asked: Option<Instant>,
    /// When the last question was asked, kept once it's answered.
    since: Instant,
    last_tick: Instant,
    told: bool,
    /// The command seen running longest while waiting.
    command: Option<(String, Duration)>,
}

impl Watch {
    fn new(now: Instant) -> Self {
        Watch {
            asked: None,
            since: now,
            last_tick: now,
            told: false,
            command: None,
        }
    }

    /// `answer` is when the main thread answered the question pending, if it has.
    fn tick(
        &mut self,
        now: Instant,
        answer: Option<Instant>,
        running: Option<(String, Instant)>,
    ) -> Step {
        let asleep = now.duration_since(self.last_tick) > ASLEEP;
        self.last_tick = now;
        let Some(asked) = self.asked else {
            return self.ask(now);
        };
        if let Some(answer) = answer {
            let took = answer.saturating_duration_since(asked);
            if asleep || took < BLOCK {
                return self.ask(now);
            }
            self.asked = None;
            return Step::Blocked(took);
        }
        if asleep {
            // Count from here: what came before was the PC sleeping.
            self.asked = Some(now);
            self.since = now;
            return Step::Wait;
        }
        if let Some((name, since)) = running {
            let been = now.saturating_duration_since(since);
            if self.command.as_ref().is_none_or(|(_, d)| been > *d) {
                self.command = Some((name, been));
            }
        }
        let waited = now.duration_since(asked);
        if waited >= STUCK && !self.told {
            self.told = true;
            return Step::Stuck(waited);
        }
        Step::Wait
    }

    fn ask(&mut self, now: Instant) -> Step {
        self.asked = Some(now);
        self.since = now;
        self.told = false;
        self.command = None;
        Step::Ask
    }

    fn command(&self) -> Option<String> {
        self.command.as_ref().map(|(name, _)| name.clone())
    }
}

/// What is measured while the main thread doesn't answer.
struct Look {
    #[cfg(all(windows, target_arch = "x86_64"))]
    main: Option<(stack::Thread, stack::Camera)>,
    meter: Option<Meter>,
    /// The main thread's CPU time when it was asked.
    cpu_then: Option<u64>,
    shots: Vec<Vec<u64>>,
    task: Option<&'static str>,
}

impl Look {
    /// Made on the main thread.
    fn new() -> Look {
        Look {
            #[cfg(all(windows, target_arch = "x86_64"))]
            main: stack::Thread::current().map(|t| (t, stack::Camera::new())),
            meter: None,
            cpu_then: None,
            shots: Vec::new(),
            task: None,
        }
    }

    fn cpu_now(&self) -> Option<u64> {
        #[cfg(all(windows, target_arch = "x86_64"))]
        return self.main.as_ref()?.0.cpu_time();
        #[cfg(not(all(windows, target_arch = "x86_64")))]
        None
    }

    /// Takes a first look, for nothing: opening what one needs takes long enough to miss a short
    /// block (0.3 s for the counters, more for symbols where there are any). The next take 0.4 ms.
    fn warm(&mut self) {
        #[cfg(windows)]
        paging::since_last();
        #[cfg(all(windows, target_arch = "x86_64"))]
        if let Some((thread, camera)) = &mut self.main {
            stack::names(&camera.shoot(thread).unwrap_or_default());
        }
    }

    /// The main thread is asked again: what was seen during the question before is of no use.
    fn reset(&mut self) {
        self.meter = None;
        self.shots.clear();
        self.task = None;
        self.cpu_then = self.cpu_now();
    }

    fn take(&mut self) {
        self.task = self.task.or_else(current_job);
        #[cfg(all(windows, target_arch = "x86_64"))]
        if self.shots.len() < LOOKS {
            if let Some((thread, camera)) = &mut self.main {
                self.shots.extend(camera.shoot(thread));
            }
        }
        if self.meter.is_none() {
            self.meter = Some(Meter::start());
        }
    }

    fn load(&mut self, took: Duration) -> Load {
        match self.meter.take() {
            Some(meter) => meter.finish(took),
            None => load_over(took),
        }
    }

    fn clues(&self, took: Duration, since: Instant) -> Clues {
        let (calls, seen) = most_seen(&self.shots);
        Clues {
            task: self.task.map(Into::into),
            main_cpu: self
                .cpu_then
                .zip(self.cpu_now())
                .map(|(then, now)| share(now.saturating_sub(then), (took.as_nanos() / 100).max(1))),
            #[cfg(all(windows, target_arch = "x86_64"))]
            stack: stack::names(calls),
            #[cfg(not(all(windows, target_arch = "x86_64")))]
            stack: calls.iter().map(|c| format!("{c:#x}")).collect(),
            seen: (seen > 0).then_some((seen, self.shots.len() as u32)),
            trail: trail_before(since),
        }
    }
}

/// The place the main thread was seen in most often, and how many times.
fn most_seen(shots: &[Vec<u64>]) -> (&[u64], u32) {
    let mut best: (&[u64], u32) = (&[], 0);
    for shot in shots {
        let times = shots.iter().filter(|s| *s == shot).count() as u32;
        if times > best.1 {
            best = (shot, times);
        }
    }
    best
}

fn describe_block(
    took: Duration,
    command: Option<&str>,
    clues: &Clues,
    load: &Load,
    over: bool,
) -> String {
    let state = if over {
        "didn't answer for"
    } else {
        "still isn't answering after"
    };
    let doing = match (command, &clues.task) {
        (Some(c), _) => format!(", running `{c}`"),
        (None, Some(task)) => format!(", during `{task}`"),
        (None, None) => String::new(),
    };
    let ran = clues
        .main_cpu
        .map_or(String::new(), |c| format!("running {c}% of it, "));
    format!(
        "[native-block] the main thread {state} {} ms{doing} ({ran}{})",
        took.as_millis(),
        describe_load(load)
    )
}

/// The calls the main thread was in, for the log.
fn log_stack(clues: &Clues) {
    if let Some((seen, looks)) = clues.seen {
        log::warn!(
            "[native-block] it was here in {seen} of {looks} looks: {}",
            clues.stack.join(" < ")
        );
    }
}

/// The main thread ran less than this share of a block: it was waiting, not working.
const IDLE_CPU: u32 = 25;
/// The PC's CPU from which a waiting main thread is taken to be waiting for a core.
const PC_BUSY: u32 = 90;
/// MB/s read from the disk from which a waiting main thread is taken to be paging back in: after
/// hours behind other windows Windows had trimmed its memory, and it came back from the disk.
const PAGING_MBS: u32 = 20;

/// What a block was down to, as the dashboard groups it. One with no command or job behind it is
/// told apart by what the main thread waited for: a PC saturated by other programs or memory
/// coming back from the disk aren't the app's to fix, and joined with the rest (118 of them, from
/// one PC at 100% CPU) they hid the blocks that are.
fn cause_of(command: Option<&str>, clues: &Clues, load: &Load) -> String {
    match (command, &clues.task) {
        (Some(c), _) => format!("command:{c}"),
        (None, Some(task)) => format!("task:{task}"),
        (None, None) => {
            let waiting = clues.main_cpu.is_some_and(|c| c < IDLE_CPU);
            let others = load
                .cpu
                .is_some_and(|cpu| cpu >= PC_BUSY && load.own.unwrap_or(0) < cpu / 2);
            if waiting && others {
                "main-thread:pc-busy".into()
            } else if waiting && load.read_mbs.is_some_and(|mbs| mbs >= PAGING_MBS) {
                "main-thread:disk".into()
            } else {
                "main-thread".into()
            }
        }
    }
}

fn keep(took: Duration, command: Option<String>, load: Load) {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let mut all = lock(&BLOCKS);
    all.0 += 1;
    all.1.push_back(NativeBlock {
        at: now.saturating_sub(took).as_millis() as u64,
        duration: took.as_millis() as u64,
        command,
        load,
    });
    if all.1.len() > KEEP_BLOCKS {
        all.1.pop_front();
    }
}

/// The start-up is over by then, and has the CPU to itself until then.
const SETTLED: Duration = Duration::from_secs(10);
/// How often a fault left for the next start is written again while the block goes on.
const LEAVE_AGAIN: Duration = Duration::from_secs(10);

/// Starts watching; called from the app's setup, which runs on the main thread.
pub fn start(app: &tauri::AppHandle) {
    use tauri::Manager;
    let _ = MAIN_THREAD.set(std::thread::current().id());
    let _ = DRIVERS.set(drivers());
    let _ = VERSION.set(app.package_info().version.to_string());
    if let Ok(dir) = app.path().app_log_dir() {
        // The installed app and one being developed share the folder.
        let dev = if cfg!(debug_assertions) { "-dev" } else { "" };
        let path = dir.join(format!("unfinished-report{dev}.json"));
        if let Some(fault) = take_left(&path) {
            log::warn!(
                "the last run didn't come back from this: {}",
                fault["message"]
            );
            lock(&FAULTS).push(fault);
        }
        let _ = LEFT.set(path);
    }
    watch_panics(app);
    watch_processes(app);
    let look = Look::new();
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("stall-watch".into())
        .spawn(move || watch_main_thread(&app, look));
    if let Err(e) = spawned {
        log::warn!("the freeze watcher didn't start: {e}");
    }
}

fn watch_main_thread(app: &tauri::AppHandle, mut look: Look) {
    static ANSWER: Mutex<Option<Instant>> = Mutex::new(None);
    let mut watch = Watch::new(Instant::now());
    // What is on the disk in case the app never comes back, and how long the block was then.
    let mut left: Option<(Fault, Duration)> = None;
    let started = Instant::now();
    let mut warm = false;
    loop {
        // Before the clock is read: a question asked at a time before this would count what this
        // takes as a freeze.
        if !warm && started.elapsed() >= SETTLED {
            warm = true;
            look.warm();
        }
        let now = Instant::now();
        sample_cpu(now);
        if CLOSING.load(Ordering::Relaxed) {
            return;
        }
        let answer = *lock(&ANSWER);
        let command = lock(&RUNNING).last().cloned();
        let step = watch.tick(now, answer, command);
        let tick = if matches!(step, Step::Ask) && crate::webview_idle::main_window_idle() {
            RESTING_TICK
        } else {
            TICK
        };
        match step {
            Step::Ask => {
                look.reset();
                left = None;
                forget_left();
                *lock(&ANSWER) = None;
                let asked = app.run_on_main_thread(|| *lock(&ANSWER) = Some(Instant::now()));
                if asked.is_err() {
                    return; // The app is closing.
                }
            }
            Step::Wait => {
                let waited = now.saturating_duration_since(watch.since);
                if waited >= LOOK {
                    look.take();
                }
                if let Some((fault, written)) = &mut left {
                    if waited.saturating_sub(*written) >= LEAVE_AGAIN {
                        *written = waited;
                        fault.duration = Some(waited.as_millis() as u64);
                        leave(fault);
                    }
                }
            }
            Step::Stuck(waited) => {
                let load = load_over(waited);
                let command = watch.command();
                let clues = look.clues(waited, watch.since);
                let line = describe_block(waited, command.as_deref(), &clues, &load, false);
                log::warn!("{line}");
                log_stack(&clues);
                let cause = format!("never-back:{}", cause_of(command.as_deref(), &clues, &load));
                let fault = Fault {
                    duration: Some(waited.as_millis() as u64),
                    load: Some(load),
                    clues,
                    ..Fault::new("freeze", cause, line)
                };
                leave(&fault);
                left = Some((fault, waited));
            }
            Step::Blocked(took) => {
                let load = look.load(took);
                let command = watch.command();
                let clues = look.clues(took, watch.since);
                let line = describe_block(took, command.as_deref(), &clues, &load, true);
                log::warn!("{line}");
                log_stack(&clues);
                left = None;
                forget_left();
                let known = command.is_some();
                let fault = Fault {
                    duration: Some(took.as_millis() as u64),
                    load: Some(load.clone()),
                    clues: clues.clone(),
                    ..Fault::new("freeze", cause_of(command.as_deref(), &clues, &load), line)
                };
                keep(took, command.or(clues.task), load);
                if known {
                    add_fault(app, fault);
                } else {
                    add_graphics_fault(app, fault);
                }
            }
        }
        std::thread::sleep(tick);
    }
}

// ---- WebView2's processes

/// What failed, as the dashboard's code for it and in words.
#[cfg_attr(not(windows), allow(dead_code))]
fn failed_process(kind: i32) -> (&'static str, &'static str) {
    match kind {
        0 => ("browser", "the browser process ended"),
        1 => ("page", "the page's process ended"),
        2 => ("page-unresponsive", "the page's process isn't answering"),
        3 => ("frame", "a frame's process ended"),
        4 => ("helper", "a utility process ended"),
        6 => ("gpu", "the GPU process ended"),
        _ => ("helper", "a helper process ended"),
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
fn failure_reason(reason: i32) -> &'static str {
    match reason {
        0 => "unexpected",
        1 => "unresponsive",
        2 => "terminated",
        3 => "crashed",
        4 => "launch failed",
        5 => "out of memory",
        _ => "unknown reason",
    }
}

/// A navigation of the app's page, as the log tells it: a reload stops what lives only in the
/// page (the music's bar, a song of the folder), and who asked for it is what finds the cause.
#[cfg_attr(not(windows), allow(dead_code))]
fn describe_navigation(kind: i32, by_user: bool) -> String {
    let what = match kind {
        0 => "reloads",
        1 => "goes back or forward",
        _ => "opens a new document",
    };
    // WebView2 counts its own keys and menu, and the app's native side, as the user.
    let who = if by_user {
        "from a key (F5, Ctrl+R), the page's menu or the native side"
    } else {
        "from a script in the page"
    };
    format!("[reload] the app's page {what}, {who}")
}

/// How many times the page is loaded again after its process ended, within `RELOAD_WINDOW`.
const RELOADS: usize = 3;
const RELOAD_WINDOW: Duration = Duration::from_secs(120);
static RELOADED: Mutex<VecDeque<Instant>> = Mutex::new(VecDeque::new());

/// Whether the page may be loaded again after its process ended at `now`, and counts it if so.
#[cfg_attr(not(windows), allow(dead_code))]
fn may_reload_after_crash(now: Instant) -> bool {
    may_reload(&mut lock(&RELOADED), now)
}

fn may_reload(past: &mut VecDeque<Instant>, now: Instant) -> bool {
    while past
        .front()
        .is_some_and(|t| now.duration_since(*t) >= RELOAD_WINDOW)
    {
        past.pop_front();
    }
    if past.len() >= RELOADS {
        return false;
    }
    past.push_back(now);
    true
}

/// What ended, from WebView2's report: the dashboard's code, the cause sent with it and the words.
#[cfg(windows)]
struct Failure {
    code_of: &'static str,
    cause: String,
    said: String,
}

#[cfg(windows)]
unsafe fn read_failure(
    args: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2ProcessFailedEventArgs,
) -> windows_core::Result<Failure> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2ProcessFailedEventArgs2, COREWEBVIEW2_PROCESS_FAILED_KIND,
        COREWEBVIEW2_PROCESS_FAILED_REASON,
    };
    use windows_core::Interface;
    let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
    args.ProcessFailedKind(&mut kind)?;
    let (code_of, what) = failed_process(kind.0);
    let mut cause = code_of.to_string();
    let mut why = String::new();
    if let Ok(more) = args.cast::<ICoreWebView2ProcessFailedEventArgs2>() {
        let mut reason = COREWEBVIEW2_PROCESS_FAILED_REASON::default();
        let mut code = 0i32;
        more.Reason(&mut reason)?;
        more.ExitCode(&mut code)?;
        let reason = failure_reason(reason.0);
        cause = format!("{code_of}:{reason}");
        why = format!(" ({reason}, exit code {code:#x})");
    }
    Ok(Failure {
        code_of,
        cause,
        said: format!("{what}{why}"),
    })
}

/// Notes in the log when the process of a tab's own page ends (the music player's, or a site's):
/// such a page goes blank or silent and left no trace. What the whole browser shares (its main
/// process, the GPU) the app's window already reports.
#[cfg(windows)]
pub(crate) fn watch_page_process(wv: &tauri::Webview, name: &'static str) {
    use webview2_com::ProcessFailedEventHandler;
    let _ = wv.with_webview(move |pw| unsafe {
        let Ok(core) = pw.controller().CoreWebView2() else {
            return;
        };
        let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let failure = read_failure(&args)?;
            if matches!(failure.code_of, "page" | "page-unresponsive" | "frame") {
                log::warn!("[webview-process] {name}: {}", failure.said);
            }
            Ok(())
        }));
        let mut token = 0i64;
        let _ = core.add_ProcessFailed(&handler, &mut token);
    });
}

#[cfg(windows)]
fn watch_processes(app: &tauri::AppHandle) {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2NavigationStartingEventArgs3, COREWEBVIEW2_NAVIGATION_KIND,
    };
    use webview2_com::{NavigationStartingEventHandler, ProcessFailedEventHandler};
    use windows_core::{Interface, BOOL};
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let app = app.clone();
    let _ = window.with_webview(move |pw| unsafe {
        let Ok(core) = pw.controller().CoreWebView2() else {
            return;
        };
        let handler = ProcessFailedEventHandler::create(Box::new(move |sender, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let failure = read_failure(&args)?;
            let line = format!("[webview-process] {}", failure.said);
            log::warn!("{line}");
            // The page's process ended: WebView2 leaves the window blank until the page is loaded
            // again, and users quit and reopened the app to get it back. Not over and over, though:
            // a page that keeps dying would only flash.
            if failure.code_of == "page" && may_reload_after_crash(Instant::now()) {
                if let Some(wv) = sender {
                    log::warn!("[webview-process] reloading the app's page");
                    let _ = wv.Reload();
                }
            }
            let fault = Fault::new("crash", failure.cause, line);
            let gpu = failure.code_of == "gpu";
            let app = app.clone();
            // Off the window's thread: the load takes a moment to measure.
            std::thread::spawn(move || {
                let fault = Fault {
                    load: Some(load_over(Duration::from_secs(2))),
                    ..fault
                };
                if gpu {
                    add_graphics_fault(&app, fault);
                } else {
                    add_fault(&app, fault);
                }
            });
            Ok(())
        }));
        let mut token = 0i64;
        if let Err(e) = core.add_ProcessFailed(&handler, &mut token) {
            log::warn!("WebView2's process failures aren't watched: {e}");
        }
        let navigation = NavigationStartingEventHandler::create(Box::new(|_, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let mut by_user = BOOL::default();
            args.IsUserInitiated(&mut by_user)?;
            let mut kind = COREWEBVIEW2_NAVIGATION_KIND(2);
            if let Ok(more) = args.cast::<ICoreWebView2NavigationStartingEventArgs3>() {
                more.NavigationKind(&mut kind)?;
            }
            log::info!("{}", describe_navigation(kind.0, by_user.as_bool()));
            Ok(())
        }));
        let mut token = 0i64;
        let _ = core.add_NavigationStarting(&navigation, &mut token);
    });
}

#[cfg(not(windows))]
fn watch_processes(_app: &tauri::AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_dead_page_is_reloaded_a_few_times_in_two_minutes_not_forever() {
        let mut past = VecDeque::new();
        let t0 = Instant::now();
        assert!(may_reload(&mut past, t0));
        assert!(may_reload(&mut past, t0 + Duration::from_secs(10)));
        assert!(may_reload(&mut past, t0 + Duration::from_secs(20)));
        assert!(!may_reload(&mut past, t0 + Duration::from_secs(30)));
        // Two minutes after the first, its turn is free again.
        assert!(may_reload(&mut past, t0 + Duration::from_secs(121)));
    }

    const fn ms(n: u64) -> Duration {
        Duration::from_millis(n)
    }

    #[test]
    fn a_navigation_says_what_it_is_and_who_asked() {
        assert_eq!(
            describe_navigation(0, true),
            "[reload] the app's page reloads, from a key (F5, Ctrl+R), the page's menu or the native side"
        );
        assert_eq!(
            describe_navigation(0, false),
            "[reload] the app's page reloads, from a script in the page"
        );
        assert!(describe_navigation(2, true).contains("opens a new document"));
    }

    #[test]
    fn a_late_answer_is_a_block_with_the_command_that_ran_longest() {
        let t = Instant::now();
        let mut w = Watch::new(t);
        assert_eq!(w.tick(t, None, None), Step::Ask);
        let slow = Some(("rag_index".to_string(), t));
        assert_eq!(w.tick(t + ms(250), None, slow.clone()), Step::Wait);
        assert_eq!(w.tick(t + ms(1_250), None, slow), Step::Wait);
        let quick = Some(("app_version".to_string(), t + ms(1_490)));
        assert_eq!(w.tick(t + ms(1_500), None, quick), Step::Wait);
        assert_eq!(
            w.tick(t + ms(1_750), Some(t + ms(1_600)), None),
            Step::Blocked(ms(1_600))
        );
        assert_eq!(w.command().as_deref(), Some("rag_index"));
        // The next question starts clean.
        assert_eq!(w.tick(t + ms(2_000), Some(t + ms(1_600)), None), Step::Ask);
        assert_eq!(w.command(), None);
    }

    #[test]
    fn a_prompt_answer_only_asks_again() {
        let t = Instant::now();
        let mut w = Watch::new(t);
        w.tick(t, None, None);
        assert_eq!(w.tick(t + ms(250), Some(t + ms(3)), None), Step::Ask);
        assert_eq!(w.tick(t + ms(500), Some(t + ms(260)), None), Step::Ask);
    }

    #[test]
    fn a_thread_that_never_answers_is_told_once() {
        let t = Instant::now();
        let mut w = Watch::new(t);
        w.tick(t, None, None);
        let steps: Vec<Step> = (1..=40)
            .map(|i| w.tick(t + ms(250 * i), None, None))
            .collect();
        let told: Vec<&Step> = steps.iter().filter(|s| **s != Step::Wait).collect();
        assert_eq!(told, [&Step::Stuck(ms(5_000))]);
    }

    #[test]
    fn the_pc_sleeping_is_not_a_block() {
        let t = Instant::now();
        let mut w = Watch::new(t);
        w.tick(t, None, None);
        // Awake an hour later, before the main thread answers, and then it does.
        let awake = t + Duration::from_secs(3_600);
        assert_eq!(w.tick(awake, None, None), Step::Wait);
        assert_eq!(
            w.tick(awake + ms(250), Some(awake + ms(20)), None),
            Step::Ask
        );
    }

    #[test]
    fn the_cpu_is_read_over_the_window_asked() {
        let t = Instant::now();
        let at = |s: u64, busy, total| CpuTimes {
            at: t + Duration::from_secs(s),
            busy,
            total,
        };
        let samples = VecDeque::from([at(0, 0, 0), at(10, 100, 1_000), at(12, 290, 1_200)]);
        assert_eq!(cpu_over(&samples, Duration::from_secs(2)), Some(95));
        assert_eq!(cpu_over(&samples, Duration::from_secs(30)), Some(24));
        assert_eq!(cpu_over(&VecDeque::from([at(0, 0, 0)]), ms(1_000)), None);
        assert_eq!(cpu_over(&VecDeque::new(), ms(1_000)), None);
    }

    #[test]
    fn processes_are_grouped_by_name_busiest_first() {
        let used = [
            ("rustc", 300),
            ("node", 50),
            ("rustc", 400),
            ("claude", 0),
            ("bash", 20),
            ("cargo", 10),
        ];
        let used = used.iter().map(|(n, t)| (n.to_string(), *t, 5_000_000));
        let work = busiest(used, 1_000);
        assert_eq!(work[0].mb, 10);
        let line = describe_load(&Load {
            cpu: Some(97),
            memory: Some(61),
            work,
            read_mbs: Some(45),
            ..Load::default()
        });
        assert_eq!(
            line,
            "CPU 97%, memory 61%, reading 45 MB/s from the disk, rustc ×2 70%, node ×1 5%, bash ×1 2%, cargo ×1 1%"
        );
        // Idle, but holding most of the PC's memory.
        let heavy = busiest([("node".to_string(), 0, 9_000_000_000)], 1_000);
        assert_eq!((heavy[0].cpu, heavy[0].mb), (0, 9_000));
    }

    #[test]
    fn the_place_told_is_the_one_seen_most() {
        let shots = [vec![1, 9], vec![2, 9], vec![1, 9], vec![3]];
        assert_eq!(most_seen(&shots), (&[1, 9][..], 2));
        assert_eq!(most_seen(&[]), (&[][..], 0));
    }

    /// What `Look` tells of a thread while it does `work`, over and over.
    #[cfg(all(windows, target_arch = "x86_64"))]
    fn looked_at(work: fn()) -> (Load, Clues) {
        let stop = std::sync::Arc::new(AtomicBool::new(false));
        let (tell, told) = std::sync::mpsc::channel();
        let other = std::thread::spawn({
            let stop = stop.clone();
            move || {
                tell.send(Look::new()).unwrap();
                while !stop.load(Ordering::Relaxed) {
                    work();
                }
            }
        });
        let mut look = told.recv().unwrap();
        look.warm();
        let since = Instant::now();
        look.reset();
        for _ in 0..4 {
            std::thread::sleep(ms(60));
            look.take();
        }
        let took = since.elapsed();
        let seen = (look.load(took), look.clues(took, since));
        stop.store(true, Ordering::Relaxed);
        other.join().unwrap();
        seen
    }

    #[cfg(all(windows, target_arch = "x86_64"))]
    #[test]
    fn a_block_tells_a_thread_that_waits_from_one_that_works() {
        let (load, waiting) = looked_at(|| std::thread::sleep(ms(500)));
        assert_eq!(waiting.seen.map(|(_, looks)| looks), Some(4));
        assert!(
            waiting.stack.iter().any(|call| call.contains("sleep")),
            "{:?}",
            waiting.stack
        );
        assert!(load.own.is_some() && load.free_mb.is_some_and(|mb| mb > 0));

        // How much of a core it gets depends on what else runs: only that it's more.
        let (_, working) = looked_at(std::hint::spin_loop);
        assert!(
            working.main_cpu > waiting.main_cpu,
            "{:?} {:?}",
            working.main_cpu,
            waiting.main_cpu
        );
    }

    #[test]
    fn a_fault_left_by_the_last_run_is_taken_once() {
        let path =
            std::env::temp_dir().join(format!("nyxs-unfinished-{}.json", std::process::id()));
        let fault = Fault::new("freeze", "never-back:main-thread".into(), "stuck".into());
        std::fs::write(&path, serde_json::to_vec(&fault).unwrap()).unwrap();
        let got = take_left(&path).unwrap();
        assert_eq!(got["cause"], "never-back:main-thread");
        assert!(!path.exists() && take_left(&path).is_none());
        // One cut short as it was being written.
        std::fs::write(&path, "{\"mess").unwrap();
        assert!(take_left(&path).is_none() && !path.exists());
    }

    #[test]
    fn a_block_says_how_long_and_in_which_command() {
        let load = Load {
            cpu: Some(40),
            ..Load::default()
        };
        let none = Clues::default();
        assert_eq!(
            describe_block(ms(2_300), Some("rag_index"), &none, &load, true),
            "[native-block] the main thread didn't answer for 2300 ms, running `rag_index` (CPU 40%)"
        );
        assert_eq!(
            describe_block(ms(5_000), None, &none, &load, false),
            "[native-block] the main thread still isn't answering after 5000 ms (CPU 40%)"
        );
        let page = Clues {
            task: Some("open-browser-page".into()),
            main_cpu: Some(3),
            ..Clues::default()
        };
        assert_eq!(
            describe_block(ms(1_700), None, &page, &load, true),
            "[native-block] the main thread didn't answer for 1700 ms, during `open-browser-page` (running 3% of it, CPU 40%)"
        );
        assert_eq!(cause_of(None, &page, &load), "task:open-browser-page");
        assert_eq!(
            cause_of(Some("rag_index"), &page, &load),
            "command:rag_index"
        );
    }

    #[test]
    fn a_main_thread_left_waiting_says_what_for() {
        let waiting = Clues {
            main_cpu: Some(0),
            ..Clues::default()
        };
        let load = |cpu, own, read| Load {
            cpu: Some(cpu),
            own: Some(own),
            read_mbs: Some(read),
            ..Load::default()
        };
        // Other programs took the PC.
        assert_eq!(
            cause_of(None, &waiting, &load(100, 6, 0)),
            "main-thread:pc-busy"
        );
        // Nyxs' own work did: that one is the app's.
        assert_eq!(cause_of(None, &waiting, &load(100, 80, 0)), "main-thread");
        // Its memory came back from the disk.
        assert_eq!(
            cause_of(None, &waiting, &load(32, 0, 34)),
            "main-thread:disk"
        );
        assert_eq!(cause_of(None, &waiting, &load(32, 0, 2)), "main-thread");
        // Working all along: whatever the PC did, the time went to the app's own code.
        let working = Clues {
            main_cpu: Some(90),
            ..Clues::default()
        };
        assert_eq!(cause_of(None, &working, &load(100, 6, 50)), "main-thread");
    }

    #[test]
    fn a_driver_being_updated_is_told_from_any_other_fault() {
        let driver = |card: &str, version: &str, written| Driver {
            card: card.into(),
            version: version.into(),
            written,
        };
        let before = [
            driver("NVIDIA", "32.0.16.2124", 5_000),
            driver("Intel", "32.0.101.7085", 1_000),
        ];
        let after = [
            driver("NVIDIA", "32.0.16.2147", 1_000_000),
            before[1].clone(),
        ];
        assert_eq!(
            just_updated(&before, &after, 1_012_000).as_deref(),
            Some("NVIDIA, 32.0.16.2124 to 32.0.16.2147")
        );
        // Updated hours ago, with the app open: this fault is another thing.
        assert_eq!(just_updated(&before, &after, 9_000_000), None);
        // Its key written for some setting, with the same version.
        let touched = [driver("NVIDIA", "32.0.16.2124", 1_000_000)];
        assert_eq!(just_updated(&before, &touched, 1_012_000), None);
        assert_eq!(just_updated(&[], &after, 1_012_000), None);
    }

    #[cfg(windows)]
    #[test]
    fn the_drivers_are_read_with_when_they_were_written() {
        // A machine without a card (CI) has none; one read must be whole.
        for d in drivers() {
            println!("{d:?}");
            assert!(!d.card.is_empty() && !d.version.is_empty());
            assert!(d.written > 1_000_000_000_000);
        }
    }

    #[cfg(windows)]
    #[test]
    fn only_what_the_app_started_is_looked_at() {
        let p = |pid, parent| Process {
            pid,
            parent,
            name: pid.to_string(),
        };
        // A child can come before its parent in the list.
        let all = vec![p(30, 20), p(20, 10), p(10, 1), p(99, 1)];
        let pids: Vec<u32> = tree_of(10, all).iter().map(|p| p.pid).collect();
        assert_eq!(pids, [30, 20, 10]);
        assert!(process_usage(std::process::id()).is_some_and(|(_, memory)| memory > 0));
        assert!(cpu_times().is_some_and(|(busy, total)| busy <= total && total > 0));
    }
}
