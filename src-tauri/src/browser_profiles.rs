//! The built-in browser's cookie profiles ("shared", one per project, the music player's…) as
//! named WebView2 profiles inside the app's own WebView2 data folder.
//!
//! Each profile used to be a data folder of its own (`<app data>/browser/<key>`), and WebView2
//! starts a whole browser for every data folder: its own GPU, network, storage and crash
//! processes, hundreds of MB, and one more "WebView2 Manager" group in Task Manager per profile.
//! Named profiles in one folder share a single browser while keeping cookies, storage and saved
//! passwords apart (Tauri's `profile_identifier`).
//!
//! An old profile folder is moved into the app's the first time its profile is opened. Chromium
//! encrypts cookies and passwords with a key kept in its folder's `Local State` (DPAPI-protected),
//! and the app's folder has another one, so those values are re-encrypted on the way.

use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

/// Where WebView2 keeps a named profile inside its data folder (`EBWebView`).
const PROFILE_DIR_PREFIX: &str = "WV2Profile_";

/// The identifier Tauri names a profile's WebView2 profile after. Stable: the same key always
/// opens the same profile.
pub(crate) fn profile_id(key: &str) -> [u8; 16] {
    let digest = Sha256::digest(format!("nyxs-browser-profile:{key}").as_bytes());
    let mut id = [0u8; 16];
    id.copy_from_slice(&digest[..16]);
    id
}

fn hex(id: &[u8; 16]) -> String {
    id.iter().map(|b| format!("{b:02x}")).collect()
}

/// The profile's folder inside the WebView2 data folder `web` (Tauri names the profile after the
/// identifier's lowercase hex).
pub(crate) fn profile_dir(web: &Path, id: &[u8; 16]) -> PathBuf {
    web.join(format!("{PROFILE_DIR_PREFIX}{}", hex(id)))
}

/// The identifiers of the named profiles in the WebView2 data folder `web`.
pub(crate) fn profile_ids_in(web: &Path) -> Vec<[u8; 16]> {
    let Ok(entries) = std::fs::read_dir(web) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            let h = name.strip_prefix(PROFILE_DIR_PREFIX)?;
            if h.len() != 32 {
                return None;
            }
            let mut id = [0u8; 16];
            for (i, b) in id.iter_mut().enumerate() {
                *b = u8::from_str_radix(h.get(i * 2..i * 2 + 2)?, 16).ok()?;
            }
            Some(id)
        })
        .collect()
}

/// Caches the copy leaves behind, by their path in the profile: WebView2 and the sites rebuild
/// them, and they're most of a profile's size. Sites' offline caches (Service Worker's
/// CacheStorage) were 314 of the 367 MB of the "shared" profile, and copying them held the
/// browser blank for 37 s; the workers' registrations (Service Worker/Database) move.
const NOT_COPIED: &[&str] = &[
    "Cache",
    "Code Cache",
    "GPUCache",
    "DawnCache",
    "DawnGraphiteCache",
    "DawnWebGPUCache",
    "GrShaderCache",
    "ShaderCache",
    "Service Worker/CacheStorage",
    "Service Worker/ScriptCache",
];

/// Whether the copy leaves the entry at `rel` (its path inside the profile) behind.
fn not_copied(rel: &Path) -> bool {
    let rel = rel.to_string_lossy().replace('\\', "/");
    NOT_COPIED.contains(&rel.as_str())
}

/// The encrypted columns of a profile's databases: (file, table, column).
const ENCRYPTED: &[(&str, &str, &str)] = &[
    ("Network/Cookies", "cookies", "encrypted_value"),
    ("Cookies", "cookies", "encrypted_value"),
    ("Login Data", "logins", "password_value"),
    ("Login Data For Account", "logins", "password_value"),
    ("Web Data", "credit_cards", "card_number_encrypted"),
    ("Web Data", "token_service", "encrypted_token"),
    ("Web Data", "local_ibans", "value_encrypted"),
];

/// Only one profile moves at a time: two tabs opening the same profile together would copy it twice.
static MIGRATING: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Moves the old profile folder `old` (`<app data>/browser/<key>`) into the WebView2 data folder
/// `web` as the named profile `id`, if it's still there. Ok when there's nothing to move or it
/// moved; Err when it couldn't, and then the old folder is untouched (the caller keeps using it,
/// and the next opening tries again).
#[cfg(windows)]
pub(crate) fn migrate(old: &Path, web: &Path, id: &[u8; 16]) -> Result<(), String> {
    let _guard = MIGRATING.lock().unwrap_or_else(|e| e.into_inner());
    let old_web = old.join("EBWebView");
    let old_profile = old_web.join("Default");
    if !old_profile.is_dir() {
        return Ok(());
    }
    let target = profile_dir(web, id);
    // The profile is complete there only once a move finished (it's renamed into place last), so
    // the old folder is a leftover whose removal failed.
    if target.exists() {
        let _ = std::fs::remove_dir_all(old);
        return Ok(());
    }
    let old_key = dpapi::os_crypt_key(&old_web.join("Local State"))?;
    let new_key = dpapi::os_crypt_key(&web.join("Local State"))?;
    let staging = web.join(format!("NyxsMoving_{}", hex(id)));
    let _ = std::fs::remove_dir_all(&staging);
    let moved = copy_profile(&old_profile, &staging)
        .and_then(|()| reencrypt_profile(&staging, &old_key, &new_key))
        .and_then(|()| std::fs::rename(&staging, &target).map_err(|e| e.to_string()));
    if let Err(e) = moved {
        let _ = std::fs::remove_dir_all(&staging);
        return Err(e);
    }
    if let Err(e) = std::fs::remove_dir_all(old) {
        log::warn!("browser profile moved, but its old folder stays: {e}");
    }
    Ok(())
}

/// Copies a profile folder but its caches. Fails on a file it can't read: a browser still has the
/// old folder open (an older Nyxs running beside this one).
fn copy_profile(from: &Path, to: &Path) -> Result<(), String> {
    fn walk(from: &Path, to: &Path, rel: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(to)?;
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            let name = entry.file_name();
            let rel = rel.join(&name);
            if not_copied(&rel) {
                continue;
            }
            let (src, dst) = (entry.path(), to.join(&name));
            if entry.file_type()?.is_dir() {
                walk(&src, &dst, &rel)?;
            } else {
                std::fs::copy(&src, &dst)?;
            }
        }
        Ok(())
    }
    walk(from, to, Path::new("")).map_err(|e| format!("couldn't copy the browser profile: {e}"))
}

fn reencrypt_profile(dir: &Path, old_key: &[u8; 32], new_key: &[u8; 32]) -> Result<(), String> {
    for (file, table, column) in ENCRYPTED {
        let db = dir.join(file);
        if db.is_file() {
            reencrypt_column(&db, table, column, old_key, new_key)?;
        }
    }
    Ok(())
}

/// Re-encrypts every value of `table.column` from `old_key` to `new_key`. A table the database
/// doesn't have is fine (older or newer schemas); a value that doesn't decrypt stays as it was,
/// and Chromium drops it.
fn reencrypt_column(
    db: &Path,
    table: &str,
    column: &str,
    old_key: &[u8; 32],
    new_key: &[u8; 32],
) -> Result<(), String> {
    let conn = rusqlite::Connection::open(db).map_err(|e| e.to_string())?;
    let has_table = conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1",
            [table],
            |_| Ok(()),
        )
        .is_ok();
    if !has_table {
        return Ok(());
    }
    let rows: Vec<(i64, Vec<u8>)> = {
        let mut stmt = conn
            .prepare(&format!("SELECT rowid, {column} FROM {table}"))
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get(0)?,
                    r.get::<_, Option<Vec<u8>>>(1)?.unwrap_or_default(),
                ))
            })
            .map_err(|e| e.to_string())?;
        rows.filter_map(Result::ok).collect()
    };
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    {
        let mut update = tx
            .prepare(&format!(
                "UPDATE {table} SET {column} = ?1 WHERE rowid = ?2"
            ))
            .map_err(|e| e.to_string())?;
        for (rowid, value) in rows {
            if let Some(v) = crypto::reencrypt(&value, old_key, new_key) {
                update
                    .execute(rusqlite::params![v, rowid])
                    .map_err(|e| e.to_string())?;
            }
        }
    }
    tx.commit().map_err(|e| e.to_string())
}

/// Chromium's "v10" values on Windows: the prefix, a 12-byte nonce, then AES-256-GCM.
mod crypto {
    use aes_gcm::aead::{Aead, AeadCore, OsRng};
    use aes_gcm::{Aes256Gcm, KeyInit, Nonce};

    pub(super) fn decrypt(value: &[u8], key: &[u8; 32]) -> Option<Vec<u8>> {
        let body = value
            .strip_prefix(b"v10")
            .or_else(|| value.strip_prefix(b"v11"))?;
        if body.len() < 12 + 16 {
            return None;
        }
        Aes256Gcm::new(key.into())
            .decrypt(Nonce::from_slice(&body[..12]), &body[12..])
            .ok()
    }

    pub(super) fn encrypt(plain: &[u8], key: &[u8; 32]) -> Option<Vec<u8>> {
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let sealed = Aes256Gcm::new(key.into()).encrypt(&nonce, plain).ok()?;
        let mut out = b"v10".to_vec();
        out.extend_from_slice(&nonce);
        out.extend(sealed);
        Some(out)
    }

    pub(super) fn reencrypt(value: &[u8], old: &[u8; 32], new: &[u8; 32]) -> Option<Vec<u8>> {
        encrypt(&decrypt(value, old)?, new)
    }
}

#[cfg(windows)]
mod dpapi {
    use base64::Engine;
    use std::path::Path;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB};

    /// The key a WebView2 data folder encrypts cookies and passwords with, from its `Local State`.
    pub(super) fn os_crypt_key(local_state: &Path) -> Result<[u8; 32], String> {
        let text = std::fs::read_to_string(local_state)
            .map_err(|e| format!("couldn't read a browser's Local State: {e}"))?;
        let json: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        let b64 = json["os_crypt"]["encrypted_key"]
            .as_str()
            .ok_or("the browser folder has no encryption key yet")?;
        let wrapped = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map_err(|e| e.to_string())?;
        let protected = wrapped
            .strip_prefix(b"DPAPI")
            .ok_or("the browser's key isn't DPAPI-protected")?;
        let key = unprotect(protected)?;
        key.try_into()
            .map_err(|_| "the browser's key has an unexpected size".to_string())
    }

    fn unprotect(data: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = data.to_vec();
        let blob_in = CRYPT_INTEGER_BLOB {
            cbData: input.len() as u32,
            pbData: input.as_mut_ptr(),
        };
        let mut blob_out = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: std::ptr::null_mut(),
        };
        // SAFETY: both blobs point at live buffers; the output is freed with LocalFree below.
        let ok = unsafe {
            CryptUnprotectData(
                &blob_in,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                0,
                &mut blob_out,
            )
        };
        if ok == 0 || blob_out.pbData.is_null() {
            return Err("Windows couldn't unlock the browser's key".into());
        }
        // SAFETY: CryptUnprotectData filled `blob_out` with `cbData` bytes it allocated.
        let out = unsafe {
            let bytes =
                std::slice::from_raw_parts(blob_out.pbData, blob_out.cbData as usize).to_vec();
            LocalFree(blob_out.pbData as _);
            bytes
        };
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_profile_always_gets_the_same_folder_and_profiles_differ() {
        let web = Path::new("w");
        assert_eq!(
            profile_dir(web, &profile_id("shared")),
            profile_dir(web, &profile_id("shared"))
        );
        assert_ne!(profile_id("shared"), profile_id("youtube-music"));
        let name = profile_dir(web, &profile_id("shared"));
        let name = name.file_name().unwrap().to_string_lossy();
        assert!(name.starts_with("WV2Profile_") && name.len() == "WV2Profile_".len() + 32);
    }

    #[test]
    fn profile_folders_are_read_back_as_their_identifiers() {
        let web = std::env::temp_dir().join(format!("nyxs-profiles-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&web);
        let id = profile_id("project-abc");
        std::fs::create_dir_all(profile_dir(&web, &id)).unwrap();
        std::fs::create_dir_all(web.join("Default")).unwrap();
        std::fs::create_dir_all(web.join("WV2Profile_not-hex")).unwrap();
        let ids = profile_ids_in(&web);
        let _ = std::fs::remove_dir_all(&web);
        assert_eq!(ids, vec![id]);
    }

    #[test]
    fn the_copy_leaves_caches_behind_and_keeps_what_sites_need() {
        let root = std::env::temp_dir().join(format!("nyxs-copy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let (from, to) = (root.join("old"), root.join("new"));
        for file in [
            "Network/Cookies",
            "Login Data",
            "Service Worker/Database/MANIFEST",
            "Service Worker/CacheStorage/abc/index",
            "Service Worker/ScriptCache/index",
            "Cache/Cache_Data/f_000001",
            "IndexedDB/https_a.test_0/LOG",
        ] {
            let path = from.join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, b"x").unwrap();
        }
        copy_profile(&from, &to).unwrap();
        let has = |file: &str| to.join(file).exists();
        let kept = [
            has("Network/Cookies"),
            has("Login Data"),
            has("Service Worker/Database/MANIFEST"),
            has("IndexedDB/https_a.test_0/LOG"),
        ];
        let left = [
            has("Service Worker/CacheStorage"),
            has("Service Worker/ScriptCache"),
            has("Cache"),
        ];
        let _ = std::fs::remove_dir_all(&root);
        assert_eq!(kept, [true; 4]);
        assert_eq!(left, [false; 3]);
    }

    #[test]
    fn values_move_from_the_old_key_to_the_new_one() {
        let (old, new) = ([1u8; 32], [2u8; 32]);
        let sealed = crypto::encrypt(b"session=abc", &old).unwrap();
        let moved = crypto::reencrypt(&sealed, &old, &new).unwrap();
        assert!(moved.starts_with(b"v10"));
        assert_eq!(
            crypto::decrypt(&moved, &new).as_deref(),
            Some(&b"session=abc"[..])
        );
        assert_eq!(crypto::decrypt(&moved, &old), None);
        // Not ours to read (plain or another scheme): left alone.
        assert_eq!(crypto::reencrypt(b"plain", &old, &new), None);
    }

    #[test]
    fn a_database_column_is_re_encrypted_in_place() {
        let dir = std::env::temp_dir().join(format!("nyxs-reencrypt-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("Login Data");
        let (old, new) = ([3u8; 32], [4u8; 32]);
        {
            let conn = rusqlite::Connection::open(&db).unwrap();
            conn.execute(
                "CREATE TABLE logins (origin_url TEXT, password_value BLOB)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO logins VALUES ('https://a.test', ?1)",
                [crypto::encrypt(b"hunter2", &old).unwrap()],
            )
            .unwrap();
        }
        reencrypt_profile(&dir, &old, &new).unwrap();
        let value: Vec<u8> = rusqlite::Connection::open(&db)
            .unwrap()
            .query_row("SELECT password_value FROM logins", [], |r| r.get(0))
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(
            crypto::decrypt(&value, &new).as_deref(),
            Some(&b"hunter2"[..])
        );
    }
}
