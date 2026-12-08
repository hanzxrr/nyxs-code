//! A lock on a file, held across processes: the Nyxs installed and the one in development (or two
//! windows of it) share the CLIs' sign-ins, and a `Mutex` only keeps one process's threads apart.
//! Refresh tokens rotate on every use, so two processes renewing one at once, or one switching
//! accounts while another renews, leave a token the provider no longer accepts.

use super::*;

/// Held until dropped; closing the file releases the lock.
pub(crate) struct FileLock {
    _file: fs::File,
}

impl FileLock {
    /// Waits up to `wait` for the lock on `path` (created if missing). None when another process
    /// still holds it then, or the file can't be opened: the caller decides whether to go on.
    pub(crate) fn acquire(path: &Path, wait: Duration) -> Option<Self> {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).ok()?;
        }
        let file = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(path)
            .ok()?;
        let deadline = Instant::now() + wait;
        while !try_lock_exclusive(&file) {
            if Instant::now() >= deadline {
                return None;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        Some(Self { _file: file })
    }
}

/// Where Nyxs keeps the locks for a CLI's sign-in, next to its saved accounts. Not per Nyxs
/// account: the CLI's own sign-in is one per computer user.
pub(crate) fn login_lock_path(cli: &str) -> Result<PathBuf, String> {
    Ok(home_dir()?
        .join(".nyxs")
        .join("agent-accounts")
        .join(format!(".{cli}-login.lock")))
}

/// An exclusive lock on the file, not waiting for it: `flock` on unix and `LockFileEx` on
/// Windows, what the CLIs' own lock crates use. Two handles conflict even in one process.
#[cfg(unix)]
pub(crate) fn try_lock_exclusive(file: &fs::File) -> bool {
    use std::os::unix::io::AsRawFd;
    // SAFETY: the descriptor belongs to `file`, which outlives the call.
    unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) == 0 }
}

#[cfg(windows)]
pub(crate) fn try_lock_exclusive(file: &fs::File) -> bool {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        LockFileEx, LOCKFILE_EXCLUSIVE_LOCK, LOCKFILE_FAIL_IMMEDIATELY,
    };
    use windows_sys::Win32::System::IO::OVERLAPPED;
    // SAFETY: the handle belongs to `file`, which outlives the call; a zeroed OVERLAPPED
    // locks from offset 0.
    unsafe {
        let mut overlapped: OVERLAPPED = std::mem::zeroed();
        LockFileEx(
            file.as_raw_handle() as _,
            LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY,
            0,
            u32::MAX,
            u32::MAX,
            &mut overlapped,
        ) != 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_second_holder_waits_until_the_first_lets_go() {
        let dir = std::env::temp_dir().join(format!(
            "nyxs-login-lock-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let path = dir.join("x.lock");
        let first = FileLock::acquire(&path, Duration::ZERO).expect("free lock");
        // Another handle (as another process would have) can't take it while it's held.
        assert!(FileLock::acquire(&path, Duration::from_millis(100)).is_none());
        let waiter = {
            let path = path.clone();
            std::thread::spawn(move || FileLock::acquire(&path, Duration::from_secs(5)).is_some())
        };
        std::thread::sleep(Duration::from_millis(150));
        drop(first);
        assert!(waiter.join().unwrap());
        let _ = fs::remove_dir_all(&dir);
    }
}
