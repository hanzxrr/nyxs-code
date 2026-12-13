//! Where the main thread is while it doesn't answer, when no command explains it.
//!
//! The thread is stopped only for as long as copying its stack takes, and the copy is read once it
//! runs again: it may have been stopped holding a lock (the heap's, the loader's) that reading it
//! needs. Nothing between `SuspendThread` and `ResumeThread` may allocate, log or lock.
//!
//! The app's own functions are only named where its symbols are (a development build). Elsewhere
//! they are `app+0x1a2b`, which the release's symbols turn into a name: see
//! `scripts/symbolize-stack.ps1`.

use std::ffi::c_void;
use std::sync::atomic::{AtomicIsize, AtomicU64, Ordering};
use std::sync::OnceLock;

use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, HANDLE};
use windows_sys::Win32::System::Diagnostics::Debug::{
    AddrModeFlat, GetThreadContext, ReadProcessMemory, StackWalk64, SymFromAddrW,
    SymFunctionTableAccess64, SymGetModuleBase64, SymGetModuleInfoW64, SymInitializeW,
    SymRefreshModuleList, SymSetOptions, CONTEXT, CONTEXT_FULL_AMD64, IMAGEHLP_MODULEW64,
    STACKFRAME64, SYMBOL_INFOW, SYMOPT_DEFERRED_LOADS, SYMOPT_FAIL_CRITICAL_ERRORS,
    SYMOPT_NO_PROMPTS, SYMOPT_UNDNAME,
};
use windows_sys::Win32::System::Threading::{
    CreateMutexW, GetCurrentProcessId, GetCurrentThreadId, GetCurrentThreadStackLimits,
    GetThreadTimes, OpenProcess, OpenThread, ReleaseMutex, ResumeThread, SuspendThread,
    WaitForSingleObject, PROCESS_QUERY_INFORMATION, PROCESS_VM_READ, THREAD_GET_CONTEXT,
    THREAD_QUERY_INFORMATION, THREAD_SUSPEND_RESUME,
};

/// More of the stack than the app is ever deep in; past it, the outermost calls are left out.
const COPY: usize = 512 * 1024;
const DEPTH: usize = 48;
/// A DLL's symbols are the functions it exports: this far from one, it's another function.
const NEAR: u64 = 0x800;
const AMD64: u32 = 0x8664;

#[repr(C, align(16))]
struct Registers(CONTEXT);

/// The thread being watched.
pub struct Thread {
    handle: HANDLE,
    /// Where its stack starts; it grows down from here.
    top: usize,
}

// A handle may be used from any thread.
unsafe impl Send for Thread {}

impl Thread {
    /// The thread this is called on.
    pub fn current() -> Option<Thread> {
        unsafe {
            let (mut low, mut high) = (0usize, 0usize);
            GetCurrentThreadStackLimits(&mut low, &mut high);
            let access = THREAD_GET_CONTEXT | THREAD_SUSPEND_RESUME | THREAD_QUERY_INFORMATION;
            let handle = OpenThread(access, 0, GetCurrentThreadId());
            (!handle.is_null()).then_some(Thread { handle, top: high })
        }
    }

    /// The CPU time it has used, in 100 ns units.
    pub fn cpu_time(&self) -> Option<u64> {
        unsafe {
            let mut t: [FILETIME; 4] = std::mem::zeroed();
            let [made, ended, kernel, user] = &mut t;
            (GetThreadTimes(self.handle, made, ended, kernel, user) != 0)
                .then(|| super::filetime(*kernel) + super::filetime(*user))
        }
    }
}

impl Drop for Thread {
    fn drop(&mut self) {
        unsafe { CloseHandle(self.handle) };
    }
}

/// Room for one copy of the stack, made before any thread is stopped.
pub struct Camera {
    copy: Box<[u8]>,
    registers: Box<Registers>,
}

impl Camera {
    pub fn new() -> Camera {
        Camera {
            copy: vec![0; COPY].into_boxed_slice(),
            registers: Box::new(Registers(unsafe { std::mem::zeroed() })),
        }
    }

    /// Where `thread` is: the address of each call, the innermost first.
    pub fn shoot(&mut self, thread: &Thread) -> Option<Vec<u64>> {
        let process = symbols()?;
        self.registers.0.ContextFlags = CONTEXT_FULL_AMD64;
        let mut copied = 0usize;
        unsafe {
            if SuspendThread(thread.handle) == u32::MAX {
                return None;
            }
            if GetThreadContext(thread.handle, &mut self.registers.0) != 0 {
                let from = self.registers.0.Rsp as usize;
                if from < thread.top {
                    copied = (thread.top - from).min(COPY);
                    std::ptr::copy_nonoverlapping(
                        from as *const u8,
                        self.copy.as_mut_ptr(),
                        copied,
                    );
                }
            }
            ResumeThread(thread.handle);
        }
        if copied == 0 {
            return None;
        }
        let _turn = Turn::take();
        Some(unsafe { self.walk(process, thread.handle, copied) })
    }

    unsafe fn walk(&mut self, process: HANDLE, thread: HANDLE, copied: usize) -> Vec<u64> {
        let r = &mut self.registers.0;
        COPY_AT.store(self.copy.as_ptr() as isize, Ordering::Relaxed);
        COPY_FROM.store(r.Rsp, Ordering::Relaxed);
        COPY_LEN.store(copied as u64, Ordering::Relaxed);
        SymRefreshModuleList(process);
        let mut frame: STACKFRAME64 = std::mem::zeroed();
        frame.AddrPC.Offset = r.Rip;
        frame.AddrPC.Mode = AddrModeFlat;
        frame.AddrStack.Offset = r.Rsp;
        frame.AddrStack.Mode = AddrModeFlat;
        frame.AddrFrame.Offset = r.Rbp;
        frame.AddrFrame.Mode = AddrModeFlat;
        let mut calls = Vec::with_capacity(DEPTH);
        while calls.len() < DEPTH
            && StackWalk64(
                AMD64,
                process,
                thread,
                &mut frame,
                (r as *mut CONTEXT).cast(),
                Some(read),
                Some(SymFunctionTableAccess64),
                Some(SymGetModuleBase64),
                None,
            ) != 0
            && frame.AddrPC.Offset != 0
        {
            calls.push(frame.AddrPC.Offset);
        }
        calls
    }
}

// The copy `read` answers from. One walk at a time (`Turn`).
static COPY_AT: AtomicIsize = AtomicIsize::new(0);
static COPY_FROM: AtomicU64 = AtomicU64::new(0);
static COPY_LEN: AtomicU64 = AtomicU64::new(0);

/// The walk's reads: the stack from its copy, as the thread has moved on, and the rest (how each
/// function leaves the stack) from the process, where a DLL that has gone is an error and no crash.
unsafe extern "system" fn read(
    process: HANDLE,
    at: u64,
    into: *mut c_void,
    size: u32,
    done: *mut u32,
) -> i32 {
    let from = COPY_FROM.load(Ordering::Relaxed);
    let len = COPY_LEN.load(Ordering::Relaxed);
    if at >= from && at.saturating_add(u64::from(size)) <= from + len {
        let copy = COPY_AT.load(Ordering::Relaxed) as *const u8;
        std::ptr::copy_nonoverlapping(copy.add((at - from) as usize), into.cast(), size as usize);
        *done = size;
        return 1;
    }
    let mut got = 0usize;
    let ok = ReadProcessMemory(process, at as *const c_void, into, size as usize, &mut got);
    *done = got as u32;
    ok
}

/// dbghelp serves one thread at a time, and Rust's own backtraces (a panic's) use it too, under a
/// mutex with this name.
struct Turn(HANDLE);

impl Turn {
    fn take() -> Turn {
        static MUTEX: OnceLock<usize> = OnceLock::new();
        let handle = *MUTEX.get_or_init(|| unsafe {
            let name = wide(&format!(
                "Local\\RustBacktraceMutex{:08X}",
                GetCurrentProcessId()
            ));
            CreateMutexW(std::ptr::null(), 0, name.as_ptr()) as usize
        }) as HANDLE;
        if !handle.is_null() {
            unsafe { WaitForSingleObject(handle, u32::MAX) };
        }
        Turn(handle)
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { ReleaseMutex(self.0) };
        }
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

/// This process as dbghelp knows it: a handle of its own, apart from the one Rust's backtraces use.
fn symbols() -> Option<HANDLE> {
    static PROCESS: OnceLock<usize> = OnceLock::new();
    let handle = *PROCESS.get_or_init(|| unsafe {
        let _turn = Turn::take();
        let access = PROCESS_QUERY_INFORMATION | PROCESS_VM_READ;
        let process = OpenProcess(access, 0, GetCurrentProcessId());
        if process.is_null() {
            return 0;
        }
        SymSetOptions(
            SYMOPT_DEFERRED_LOADS
                | SYMOPT_UNDNAME
                | SYMOPT_FAIL_CRITICAL_ERRORS
                | SYMOPT_NO_PROMPTS,
        );
        // Only beside the app: without a path it would take the PC's own, which may be a server.
        let beside = std::env::current_exe()
            .ok()
            .and_then(|exe| Some(wide(&exe.parent()?.to_string_lossy())))
            .unwrap_or_else(|| wide("."));
        if SymInitializeW(process, beside.as_ptr(), 1) == 0 {
            CloseHandle(process);
            return 0;
        }
        process as usize
    });
    (handle != 0).then_some(handle as HANDLE)
}

/// Each call in words, the innermost first: `ntdll!NtWaitForSingleObject`, `app+0x1a2b`.
pub fn names(calls: &[u64]) -> Vec<String> {
    let Some(process) = symbols() else {
        return Vec::new();
    };
    let _turn = Turn::take();
    calls
        .iter()
        .enumerate()
        // A caller's address is where it goes on, which may be the next function already.
        .map(|(i, at)| unsafe { name(process, if i == 0 { *at } else { at - 1 }) })
        .collect()
}

unsafe fn name(process: HANDLE, at: u64) -> String {
    let mut module: IMAGEHLP_MODULEW64 = std::mem::zeroed();
    module.SizeOfStruct = std::mem::size_of::<IMAGEHLP_MODULEW64>() as u32;
    if SymGetModuleInfoW64(process, at, &mut module) == 0 {
        return "?".into();
    }
    let dll = text(&module.ModuleName);

    const ROOM: usize = 256;
    #[repr(C)]
    struct Symbol {
        info: SYMBOL_INFOW,
        rest: [u16; ROOM],
    }
    let mut symbol: Symbol = std::mem::zeroed();
    symbol.info.SizeOfStruct = std::mem::size_of::<SYMBOL_INFOW>() as u32;
    symbol.info.MaxNameLen = ROOM as u32;
    let mut past = 0u64;
    let whole: *mut Symbol = &mut symbol;
    let found = SymFromAddrW(process, at, &mut past, whole.cast()) != 0;
    if found && (past < NEAR || u64::from(symbol.info.Size) > past) {
        // From the whole struct: the name goes on past the one letter `SYMBOL_INFOW` declares.
        let start = std::ptr::addr_of!((*whole).info.Name).cast::<u16>();
        let name = std::slice::from_raw_parts(start, ROOM);
        return format!("{dll}!{}", short(&text(name)));
    }
    format!("{dll}+{:#x}", at - module.BaseOfImage)
}

fn text(s: &[u16]) -> String {
    let end = s.iter().position(|c| *c == 0).unwrap_or(s.len());
    String::from_utf16_lossy(&s[..end])
}

/// `app_lib::run<u8>::h0123456789abcdef` is `app_lib::run`.
fn short(name: &str) -> String {
    let name = match name.rsplit_once("::h") {
        Some((rest, hash)) if hash.len() == 16 && hash.bytes().all(|b| b.is_ascii_hexdigit()) => {
            rest
        }
        _ => name,
    };
    let mut depth = 0u32;
    let plain: String = name
        .chars()
        .filter(|c| {
            let inside = depth > 0;
            match c {
                '<' => depth += 1,
                '>' => depth = depth.saturating_sub(1),
                _ => {}
            }
            !inside && depth == 0
        })
        .collect();
    // A name that is nothing but a type (`<T as Trait>::call`) keeps all of it.
    if plain.starts_with("::") || plain.is_empty() {
        return name.to_string();
    }
    plain
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    #[inline(never)]
    fn waits_for_the_test(go: &mpsc::Receiver<()>) -> u8 {
        let _ = go.recv();
        std::hint::black_box(7)
    }

    #[test]
    fn a_waiting_thread_is_seen_where_it_waits_and_goes_on() {
        let (tell, told) = mpsc::channel();
        let (go, wait) = mpsc::channel::<()>();
        let other = std::thread::spawn(move || {
            tell.send(Thread::current().unwrap()).unwrap();
            waits_for_the_test(&wait)
        });
        let thread = told.recv().unwrap();
        std::thread::sleep(Duration::from_millis(50));
        let mut camera = Camera::new();
        let calls = camera.shoot(&thread).unwrap();
        // Standing still, it's in the same place.
        assert_eq!(camera.shoot(&thread).unwrap(), calls);
        let names = names(&calls);
        println!("{names:#?}");
        assert!(names[0].starts_with("ntdll!"), "{names:?}");
        assert!(
            names.iter().any(|n| n.ends_with("waits_for_the_test")),
            "{names:?}"
        );
        // All the way out.
        assert!(
            names.iter().any(|n| n.contains("RtlUserThreadStart")),
            "{names:?}"
        );
        go.send(()).unwrap();
        assert_eq!(other.join().unwrap(), 7);
        assert!(thread.cpu_time().is_some());
    }

    #[test]
    fn a_thread_that_never_stops_can_be_shot_many_times() {
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let (tell, told) = mpsc::channel();
        let other = std::thread::spawn({
            let stop = stop.clone();
            move || {
                tell.send(Thread::current().unwrap()).unwrap();
                let mut made = 0usize;
                // Always in the heap, the lock that would hang a reader that allocates.
                while !stop.load(Ordering::Relaxed) {
                    made += std::hint::black_box(vec![0u8; 1 + made % 4096]).len();
                }
                made
            }
        });
        let thread = told.recv().unwrap();
        let mut camera = Camera::new();
        let seen = (0..500).filter(|_| camera.shoot(&thread).is_some()).count();
        stop.store(true, Ordering::Relaxed);
        assert!(other.join().unwrap() > 0);
        assert_eq!(seen, 500);
    }

    #[test]
    fn rust_names_lose_their_hash_and_types() {
        assert_eq!(short("app::run::h0123456789abcdef"), "app::run");
        assert_eq!(short("app::run::hello"), "app::run::hello");
        assert_eq!(
            short("app::call<tuple$<>,Cell<u8> >::closure$0"),
            "app::call::closure$0"
        );
        assert_eq!(short("<T as Trait>::call"), "<T as Trait>::call");
        assert_eq!(short("NtWaitForSingleObject"), "NtWaitForSingleObject");
    }
}
