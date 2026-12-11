//! Settings › Desktop app › Storage: how much space Nyxs' folder (`~/.nyxs`) takes, in total and
//! by its top-level folders, so the user sees where it goes.

use serde::Serialize;
use std::path::Path;

#[derive(Serialize)]
pub struct StoragePart {
    pub name: String,
    pub bytes: u64,
}

#[derive(Serialize)]
pub struct StorageUsage {
    pub path: String,
    pub total: u64,
    /// The top-level folders (and the loose files together as ""), largest first.
    pub parts: Vec<StoragePart>,
}

/// Bytes under `dir`, without following links (a worktree's link to a project mustn't count the
/// project).
fn bytes_under(dir: &Path) -> u64 {
    let mut total = 0;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&d) else {
            continue;
        };
        for e in entries.flatten() {
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_symlink() {
                continue;
            }
            if ft.is_dir() {
                stack.push(e.path());
            } else if let Ok(m) = e.metadata() {
                total += m.len();
            }
        }
    }
    total
}

fn usage_of(root: &Path) -> StorageUsage {
    let mut parts: Vec<StoragePart> = Vec::new();
    let mut loose = 0;
    if let Ok(entries) = std::fs::read_dir(root) {
        for e in entries.flatten() {
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_symlink() {
                continue;
            }
            if ft.is_dir() {
                parts.push(StoragePart {
                    name: e.file_name().to_string_lossy().into_owned(),
                    bytes: bytes_under(&e.path()),
                });
            } else if let Ok(m) = e.metadata() {
                loose += m.len();
            }
        }
    }
    if loose > 0 {
        parts.push(StoragePart {
            name: String::new(),
            bytes: loose,
        });
    }
    parts.sort_by(|a, b| b.bytes.cmp(&a.bytes).then_with(|| a.name.cmp(&b.name)));
    StorageUsage {
        path: root.to_string_lossy().into_owned(),
        total: parts.iter().map(|p| p.bytes).sum(),
        parts,
    }
}

/// Measures `~/.nyxs`. Async: walking a large folder mustn't hold the main thread.
#[tauri::command(async)]
pub fn storage_usage() -> Result<StorageUsage, String> {
    let root = crate::project_paths::nyxs_dir().ok_or("no home folder")?;
    Ok(usage_of(&root))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fresh(name: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("nyxs-storage-usage-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn counts_each_top_folder_and_the_loose_files() {
        let dir = fresh("parts");
        let root = dir.as_path();
        std::fs::create_dir_all(root.join("sessions/a")).unwrap();
        std::fs::write(root.join("sessions/a/x.jsonl"), vec![0u8; 300]).unwrap();
        std::fs::create_dir_all(root.join("rag")).unwrap();
        std::fs::write(root.join("rag/i"), vec![0u8; 100]).unwrap();
        std::fs::write(root.join("settings.json"), vec![0u8; 20]).unwrap();
        let u = usage_of(root);
        assert_eq!(u.total, 420);
        let names: Vec<_> = u.parts.iter().map(|p| (p.name.as_str(), p.bytes)).collect();
        assert_eq!(names, vec![("sessions", 300), ("rag", 100), ("", 20)]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_missing_folder_takes_nothing() {
        let dir = fresh("missing");
        let u = usage_of(&dir.join("nope"));
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(u.total, 0);
        assert!(u.parts.is_empty());
    }
}
