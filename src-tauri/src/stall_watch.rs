//! Freezes the interface can't explain by itself. `src/lib/perfWatch.ts` names the script behind a
//! frame that blocked, but a window also stops when the app's main thread is busy (a plain
//! `#[tauri::command]` runs there), when a WebView2 process fails, or when the PC is saturated.
//! Here each of those leaves its line in the log:
//!
//! - `[native-block]`: the main thread took over a second to answer, and the command it was running.
//! - `[webview-process]`: WebView2's renderer or GPU process ended or stopped answering.
//! - `nyxs_load_now`: how busy the PC was, for the interface to add to its own `[ui-block]` lines.

use serde::Serialize;
use std::collections::VecDeque;
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::thread::ThreadId;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// How often the main thread is asked for an answer, and the PC's CPU is read.
const TICK: Duration = Duration::from_millis(250);
/// Not answering this long is a freeze.
const BLOCK: Duration = Duration::from_secs(1);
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
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Load {
    cpu: Option<u32>,
    memory: Option<u32>,
    work: Vec<Work>,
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

/// The CPU time a process has used, in 100 ns units.
#[cfg(windows)]
fn process_time(pid: u32) -> Option<u64> {
    use windows_sys::Win32::Foundation::CloseHandle;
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
        CloseHandle(h);
        ok.then(|| filetime(kernel) + filetime(user))
    }
}

/// The three groups of Nyxs' processes using the most CPU right now, measured over `over`.
#[cfg(windows)]
fn work_now(over: Duration) -> Vec<Work> {
    let tree = tree_of(std::process::id(), processes());
    let before: Vec<Option<u64>> = tree.iter().map(|p| process_time(p.pid)).collect();
    let started = Instant::now();
    std::thread::sleep(over);
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get()) as u128;
    let capacity = (started.elapsed().as_nanos() / 100 * cores).max(1);
    let used = tree.into_iter().zip(before).map(|(p, t0)| {
        let spent = t0
            .zip(process_time(p.pid))
            .map_or(0, |(t0, t1)| t1.saturating_sub(t0));
        (p.name, spent)
    });
    busiest(used, capacity)
}

#[cfg(not(windows))]
fn work_now(_over: Duration) -> Vec<Work> {
    Vec::new()
}

#[cfg_attr(not(windows), allow(dead_code))]
fn busiest(used: impl Iterator<Item = (String, u64)>, capacity: u128) -> Vec<Work> {
    let mut groups = std::collections::BTreeMap::<String, (u32, u64)>::new();
    for (name, spent) in used {
        let g = groups.entry(name).or_default();
        g.0 += 1;
        g.1 += spent;
    }
    let mut all: Vec<Work> = groups
        .into_iter()
        .map(|(name, (count, spent))| Work {
            name,
            count,
            cpu: (u128::from(spent) * 100 / capacity).min(100) as u32,
        })
        .filter(|w| w.cpu > 0)
        .collect();
    all.sort_by_key(|w| std::cmp::Reverse(w.cpu));
    all.truncate(3);
    all
}

fn load_over(window: Duration) -> Load {
    Load {
        cpu: cpu_over(&lock(&CPU), window),
        memory: crate::system_memory::system_memory_load(),
        work: work_now(Duration::from_millis(200)),
    }
}

fn describe_load(load: &Load) -> String {
    let mut parts = Vec::new();
    if let Some(cpu) = load.cpu {
        parts.push(format!("CPU {cpu}%"));
    }
    if let Some(memory) = load.memory {
        parts.push(format!("memory {memory}%"));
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

/// A freeze or a failed process waiting for the interface to report it (`errorReports.ts`). Kept
/// here until it asks: when it's the interface that ended, the next page takes it.
#[derive(Serialize, Clone)]
pub struct Fault {
    kind: &'static str,
    cause: String,
    message: String,
    duration: Option<u64>,
    load: Option<Load>,
}

static FAULTS: Mutex<Vec<Fault>> = Mutex::new(Vec::new());
const KEEP_FAULTS: usize = 20;

/// The faults since the last time this was asked.
#[tauri::command]
pub fn nyxs_take_faults() -> Vec<Fault> {
    std::mem::take(&mut *lock(&FAULTS))
}

fn add_fault(app: &tauri::AppHandle, fault: Fault) {
    use tauri::Emitter;
    let mut all = lock(&FAULTS);
    if all.len() < KEEP_FAULTS {
        all.push(fault);
    }
    drop(all);
    let _ = app.emit_to("main", "nyxs-fault", ());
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
    last_tick: Instant,
    told: bool,
    /// The command seen running longest while waiting.
    command: Option<(String, Duration)>,
}

impl Watch {
    fn new(now: Instant) -> Self {
        Watch {
            asked: None,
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
        self.told = false;
        self.command = None;
        Step::Ask
    }

    fn command(&self) -> Option<String> {
        self.command.as_ref().map(|(name, _)| name.clone())
    }
}

fn describe_block(took: Duration, command: Option<&str>, load: &Load, over: bool) -> String {
    let state = if over {
        "didn't answer for"
    } else {
        "still isn't answering after"
    };
    let doing = command.map_or(String::new(), |c| format!(", running `{c}`"));
    format!(
        "[native-block] the main thread {state} {} ms{doing} ({})",
        took.as_millis(),
        describe_load(load)
    )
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

/// Starts watching; called from the app's setup, which runs on the main thread.
pub fn start(app: &tauri::AppHandle) {
    let _ = MAIN_THREAD.set(std::thread::current().id());
    watch_processes(app);
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("stall-watch".into())
        .spawn(move || {
            static ANSWER: Mutex<Option<Instant>> = Mutex::new(None);
            let mut watch = Watch::new(Instant::now());
            loop {
                let now = Instant::now();
                sample_cpu(now);
                let answer = *lock(&ANSWER);
                let command = lock(&RUNNING).last().cloned();
                match watch.tick(now, answer, command) {
                    Step::Ask => {
                        *lock(&ANSWER) = None;
                        let asked =
                            app.run_on_main_thread(|| *lock(&ANSWER) = Some(Instant::now()));
                        if asked.is_err() {
                            return; // The app is closing.
                        }
                    }
                    Step::Wait => {}
                    Step::Stuck(waited) => {
                        let load = load_over(waited);
                        let command = watch.command();
                        log::warn!(
                            "{}",
                            describe_block(waited, command.as_deref(), &load, false)
                        );
                    }
                    Step::Blocked(took) => {
                        let load = load_over(took);
                        let command = watch.command();
                        let line = describe_block(took, command.as_deref(), &load, true);
                        log::warn!("{line}");
                        let fault = Fault {
                            kind: "freeze",
                            cause: command
                                .as_ref()
                                .map_or("main-thread".into(), |c| format!("command:{c}")),
                            message: line,
                            duration: Some(took.as_millis() as u64),
                            load: Some(load.clone()),
                        };
                        keep(took, command, load);
                        add_fault(&app, fault);
                    }
                }
                std::thread::sleep(TICK);
            }
        });
    if let Err(e) = spawned {
        log::warn!("the freeze watcher didn't start: {e}");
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

#[cfg(windows)]
fn watch_processes(app: &tauri::AppHandle) {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2ProcessFailedEventArgs2, COREWEBVIEW2_PROCESS_FAILED_KIND,
        COREWEBVIEW2_PROCESS_FAILED_REASON,
    };
    use webview2_com::ProcessFailedEventHandler;
    use windows_core::Interface;
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let app = app.clone();
    let _ = window.with_webview(move |pw| unsafe {
        let Ok(core) = pw.controller().CoreWebView2() else {
            return;
        };
        let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else {
                return Ok(());
            };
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
            let line = format!("[webview-process] {what}{why}");
            log::warn!("{line}");
            add_fault(
                &app,
                Fault {
                    kind: "crash",
                    cause,
                    message: line,
                    duration: None,
                    load: None,
                },
            );
            Ok(())
        }));
        let mut token = 0i64;
        if let Err(e) = core.add_ProcessFailed(&handler, &mut token) {
            log::warn!("WebView2's process failures aren't watched: {e}");
        }
    });
}

#[cfg(not(windows))]
fn watch_processes(_app: &tauri::AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    const fn ms(n: u64) -> Duration {
        Duration::from_millis(n)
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
        let work = busiest(used.iter().map(|(n, t)| (n.to_string(), *t)), 1_000);
        let line = describe_load(&Load {
            cpu: Some(97),
            memory: Some(61),
            work,
        });
        assert_eq!(
            line,
            "CPU 97%, memory 61%, rustc ×2 70%, node ×1 5%, bash ×1 2%"
        );
    }

    #[test]
    fn a_block_says_how_long_and_in_which_command() {
        let load = Load {
            cpu: Some(40),
            ..Load::default()
        };
        assert_eq!(
            describe_block(ms(2_300), Some("rag_index"), &load, true),
            "[native-block] the main thread didn't answer for 2300 ms, running `rag_index` (CPU 40%)"
        );
        assert_eq!(
            describe_block(ms(5_000), None, &load, false),
            "[native-block] the main thread still isn't answering after 5000 ms (CPU 40%)"
        );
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
        assert!(process_time(std::process::id()).is_some());
        assert!(cpu_times().is_some_and(|(busy, total)| busy <= total && total > 0));
    }
}
