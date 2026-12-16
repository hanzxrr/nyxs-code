//! "Run on startup": opens Nyxs when the user signs in to the computer. The system keeps the
//! answer (nothing is saved in the app), so the switch always shows what will really happen:
//! Windows, the user's `Run` key; macOS, a LaunchAgent; Linux, an XDG autostart entry.

/// The name the entry has in the system's list of startup apps.
#[cfg(any(windows, target_os = "linux"))]
const ENTRY_NAME: &str = "Nyxs";

fn exe_path() -> Result<std::path::PathBuf, String> {
    std::env::current_exe().map_err(|e| format!("couldn't find the app's executable: {e}"))
}

#[cfg(windows)]
mod imp {
    use super::{exe_path, ENTRY_NAME};
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegGetValueW, RegOpenKeyExW, RegSetValueExW, HKEY,
        HKEY_CURRENT_USER, KEY_SET_VALUE, REG_SZ, RRF_RT_REG_SZ,
    };

    const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// The command line the entry runs: the executable, quoted.
    pub(super) fn command() -> Result<String, String> {
        Ok(format!("\"{}\"", exe_path()?.display()))
    }

    pub fn get() -> Result<bool, String> {
        let key = wide(RUN_KEY);
        let name = wide(ENTRY_NAME);
        let mut size: u32 = 0;
        // SAFETY: valid NUL-terminated strings; a null buffer only asks for the size.
        let status = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                key.as_ptr(),
                name.as_ptr(),
                RRF_RT_REG_SZ,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                &mut size,
            )
        };
        if status != ERROR_SUCCESS || size == 0 {
            return Ok(false);
        }
        let mut buf = vec![0u16; (size as usize).div_ceil(2)];
        // SAFETY: `buf` holds `size` bytes.
        let status = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                key.as_ptr(),
                name.as_ptr(),
                RRF_RT_REG_SZ,
                std::ptr::null_mut(),
                buf.as_mut_ptr().cast(),
                &mut size,
            )
        };
        if status != ERROR_SUCCESS {
            return Ok(false);
        }
        let value = String::from_utf16_lossy(&buf);
        let value = value.trim_end_matches('\0');
        // An entry left by another copy of Nyxs (an older install folder) doesn't count: turning
        // the switch on rewrites it with this one.
        Ok(value.eq_ignore_ascii_case(&command()?))
    }

    pub fn set(on: bool) -> Result<(), String> {
        let key = wide(RUN_KEY);
        let name = wide(ENTRY_NAME);
        let mut hkey: HKEY = std::ptr::null_mut();
        // SAFETY: valid strings; `hkey` is closed below.
        let status =
            unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, key.as_ptr(), 0, KEY_SET_VALUE, &mut hkey) };
        if status != ERROR_SUCCESS {
            return Err(format!(
                "couldn't open the startup apps list (error {status})"
            ));
        }
        let status = if on {
            let value = wide(&command()?);
            // SAFETY: `value` is a NUL-terminated UTF-16 string of the given byte length.
            unsafe {
                RegSetValueExW(
                    hkey,
                    name.as_ptr(),
                    0,
                    REG_SZ,
                    value.as_ptr().cast(),
                    (value.len() * 2) as u32,
                )
            }
        } else {
            // SAFETY: valid key and name.
            let s = unsafe { RegDeleteValueW(hkey, name.as_ptr()) };
            // Already gone is what was asked for.
            if s == windows_sys::Win32::Foundation::ERROR_FILE_NOT_FOUND {
                ERROR_SUCCESS
            } else {
                s
            }
        };
        // SAFETY: opened above.
        unsafe { RegCloseKey(hkey) };
        if status == ERROR_SUCCESS {
            Ok(())
        } else {
            Err(format!(
                "couldn't change the startup apps list (error {status})"
            ))
        }
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::exe_path;
    use std::path::PathBuf;

    const LABEL: &str = "dev.nyxs.app.launcher";

    fn plist() -> Result<PathBuf, String> {
        let home = dirs::home_dir().ok_or("no home folder")?;
        Ok(home
            .join("Library/LaunchAgents")
            .join(format!("{LABEL}.plist")))
    }

    fn escape(s: &str) -> String {
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
    }

    pub fn get() -> Result<bool, String> {
        Ok(plist()?.exists())
    }

    pub fn set(on: bool) -> Result<(), String> {
        let path = plist()?;
        if !on {
            return match std::fs::remove_file(&path) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
                _ => Ok(()),
            };
        }
        let exe = exe_path()?;
        let body = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\">\n<dict>\n  <key>Label</key><string>{LABEL}</string>\n  <key>ProgramArguments</key><array><string>{}</string></array>\n  <key>RunAtLoad</key><true/>\n</dict>\n</plist>\n",
            escape(&exe.to_string_lossy())
        );
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(&path, body).map_err(|e| e.to_string())
    }
}

#[cfg(target_os = "linux")]
mod imp {
    use super::{exe_path, ENTRY_NAME};
    use std::path::PathBuf;

    fn entry() -> Result<PathBuf, String> {
        let dir = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .or_else(|| dirs::home_dir().map(|h| h.join(".config")))
            .ok_or("no config folder")?;
        Ok(dir.join("autostart").join("nyxs.desktop"))
    }

    pub fn get() -> Result<bool, String> {
        Ok(entry()?.exists())
    }

    pub fn set(on: bool) -> Result<(), String> {
        let path = entry()?;
        if !on {
            return match std::fs::remove_file(&path) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
                _ => Ok(()),
            };
        }
        // An AppImage runs from a temporary mount: the file it was started from is in $APPIMAGE.
        let exe = std::env::var_os("APPIMAGE")
            .map(PathBuf::from)
            .map_or_else(exe_path, Ok)?;
        let body = format!(
            "[Desktop Entry]\nType=Application\nName={ENTRY_NAME}\nExec=\"{}\"\nX-GNOME-Autostart-enabled=true\n",
            exe.display()
        );
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(&path, body).map_err(|e| e.to_string())
    }
}

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
mod imp {
    pub fn get() -> Result<bool, String> {
        Ok(false)
    }
    pub fn set(_on: bool) -> Result<(), String> {
        Err("not supported on this system".into())
    }
}

/// Whether Nyxs opens when the user signs in.
#[tauri::command(async)]
pub fn autostart_get() -> Result<bool, String> {
    imp::get()
}

/// Turns opening at sign-in on or off; answers what the system holds afterwards. A test run
/// (NYXS_DATA_DIR) never touches the real startup list.
#[tauri::command(async)]
pub fn autostart_set(on: bool) -> Result<bool, String> {
    if crate::test_data_dir::active() {
        return Ok(on);
    }
    imp::set(on)?;
    imp::get()
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn the_entry_runs_this_executable_quoted() {
        let cmd = super::imp::command().unwrap();
        assert!(cmd.starts_with('"') && cmd.ends_with('"'));
        assert!(cmd.contains(&std::env::current_exe().unwrap().display().to_string()));
    }
}
