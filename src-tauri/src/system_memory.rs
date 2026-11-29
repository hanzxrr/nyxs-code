//! How full the PC's memory is, for the frontend to let go of idle helper processes (parked
//! Claude Code CLIs) when it runs short.

/// The share of physical memory in use, 0–100; `None` where it can't be told.
#[tauri::command]
pub fn system_memory_load() -> Option<u32> {
    load()
}

#[cfg(windows)]
fn load() -> Option<u32> {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    unsafe {
        let mut m: MEMORYSTATUSEX = std::mem::zeroed();
        m.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
        (GlobalMemoryStatusEx(&mut m) != 0).then_some(m.dwMemoryLoad)
    }
}

/// `MemAvailable` against `MemTotal`, as the kernel counts what can be had without swapping.
#[cfg(target_os = "linux")]
fn load() -> Option<u32> {
    let info = std::fs::read_to_string("/proc/meminfo").ok()?;
    let field = |name: &str| -> Option<u64> {
        let line = info.lines().find(|l| l.starts_with(name))?;
        line[name.len()..]
            .trim()
            .trim_end_matches("kB")
            .trim()
            .parse()
            .ok()
    };
    let total = field("MemTotal:")?;
    let available = field("MemAvailable:")?;
    (total > 0).then(|| (100 - available.min(total) * 100 / total) as u32)
}

#[cfg(not(any(windows, target_os = "linux")))]
fn load() -> Option<u32> {
    None
}
