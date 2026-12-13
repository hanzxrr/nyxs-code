//! The files git doesn't track yet, for the Git bar's count and the Changes view. git only
//! compares one of them per run (`git diff --no-index`), so a refresh started a process for each
//! new file, every time anything in the project changed. They are read here instead, and counted
//! as `git diff --numstat` counts them.

use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

/// A NUL byte this close to the start makes a file binary, and so does a bigger size: git's rules.
const BINARY_PROBE: usize = 8000;
const BINARY_SIZE: u64 = 512 * 1024 * 1024;
/// The text of a longer file isn't sent: the Changes view says it's too large.
const MAX_TEXT: u64 = 512 * 1024;
/// Counts kept; past this many they start over.
const MAX_KEPT: usize = 4000;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct NewFile {
    lines: u64,
    binary: bool,
    /// Only when asked for, and not of a binary or very long file.
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
}

/// A file's count, good while its size and time don't change.
struct Counted {
    len: u64,
    modified: Option<SystemTime>,
    lines: u64,
    binary: bool,
}

fn counted() -> &'static Mutex<HashMap<PathBuf, Counted>> {
    static COUNTED: OnceLock<Mutex<HashMap<PathBuf, Counted>>> = OnceLock::new();
    COUNTED.get_or_init(Default::default)
}

/// The lines `from` has, the last one too when it doesn't end in a newline; `None` when binary.
fn count_lines(mut from: impl Read) -> std::io::Result<Option<u64>> {
    let mut buf = vec![0u8; 64 * 1024];
    let (mut lines, mut probed, mut last) = (0, 0, b'\n');
    loop {
        let n = match from.read(&mut buf) {
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e),
        };
        if n == 0 {
            return Ok(Some(lines + u64::from(last != b'\n')));
        }
        let probe = (BINARY_PROBE - probed).min(n);
        if buf[..probe].contains(&0) {
            return Ok(None);
        }
        probed += probe;
        lines += buf[..n].iter().filter(|b| **b == b'\n').count() as u64;
        last = buf[n - 1];
    }
}

fn read_new_file(path: &Path, with_text: bool) -> Option<NewFile> {
    let meta = std::fs::symlink_metadata(path).ok()?;
    if meta.is_symlink() {
        // What git keeps of a link is where it points: one line.
        let target = std::fs::read_link(path).ok()?;
        return Some(NewFile {
            lines: 1,
            binary: false,
            text: with_text.then(|| target.to_string_lossy().into_owned()),
        });
    }
    if !meta.is_file() {
        return None;
    }
    if with_text && meta.len() <= MAX_TEXT {
        let bytes = std::fs::read(path).ok()?;
        let lines = count_lines(&bytes[..]).ok()?;
        return Some(NewFile {
            lines: lines.unwrap_or(0),
            binary: lines.is_none(),
            text: lines.map(|_| String::from_utf8_lossy(&bytes).into_owned()),
        });
    }
    let (len, modified) = (meta.len(), meta.modified().ok());
    let known = |lines, binary| NewFile {
        lines,
        binary,
        text: None,
    };
    if let Some(c) = counted()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(path)
        .filter(|c| c.len == len && c.modified == modified && modified.is_some())
    {
        return Some(known(c.lines, c.binary));
    }
    let lines = if len > BINARY_SIZE {
        None
    } else {
        count_lines(std::fs::File::open(path).ok()?).ok()?
    };
    let file = known(lines.unwrap_or(0), lines.is_none());
    let mut all = counted().lock().unwrap_or_else(|e| e.into_inner());
    if all.len() >= MAX_KEPT {
        all.clear();
    }
    all.insert(
        path.to_path_buf(),
        Counted {
            len,
            modified,
            lines: file.lines,
            binary: file.binary,
        },
    );
    Some(file)
}

/// The files of `workspace` (on this PC) named in `paths`, as `git ls-files` gives them: relative
/// to it. `None` for one that can't be read or is a folder, such as a repository inside this one.
#[tauri::command(async)]
pub fn agent_new_files(
    workspace: String,
    paths: Vec<String>,
    with_text: bool,
) -> Vec<Option<NewFile>> {
    let root = Path::new(&workspace);
    paths
        .iter()
        .map(|p| {
            let rel = Path::new(p);
            let inside = rel.components().all(|c| matches!(c, Component::Normal(_)));
            (inside && !p.is_empty())
                .then(|| read_new_file(&root.join(rel), with_text))
                .flatten()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Temp(PathBuf);
    impl Temp {
        fn new(tag: &str) -> Self {
            let dir =
                std::env::temp_dir().join(format!("nyxs-new-files-{tag}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Temp(dir)
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn numstat(dir: &Path, file: &str) -> (u64, bool) {
        let out = std::process::Command::new("git")
            .args(["diff", "--no-index", "--numstat", "--", "/dev/null", file])
            .current_dir(dir)
            .output()
            .unwrap();
        let text = String::from_utf8_lossy(&out.stdout).into_owned();
        let added = text.split('\t').next().unwrap_or("").to_string();
        (added.parse().unwrap_or(0), added == "-")
    }

    #[test]
    fn counts_new_files_as_git_does() {
        let dir = Temp::new("git");
        let mut late_nul = vec![b'a'; BINARY_PROBE];
        late_nul.extend(b"\0\nb\n");
        let long = "line\n".repeat(40_000);
        let cases: [(&str, &[u8]); 7] = [
            ("ended.txt", b"a\nb\n"),
            ("open.txt", b"a\nb"),
            ("crlf.txt", b"a\r\nb\r\n"),
            ("empty.txt", b""),
            ("binary.dat", b"a\n\0b\n"),
            ("late-nul.dat", &late_nul),
            ("long.txt", long.as_bytes()),
        ];
        let names: Vec<String> = cases.iter().map(|c| c.0.to_string()).collect();
        for (name, bytes) in cases {
            std::fs::write(dir.0.join(name), bytes).unwrap();
        }
        let root = dir.0.to_string_lossy().into_owned();
        for with_text in [false, true] {
            let got = agent_new_files(root.clone(), names.clone(), with_text);
            for (name, file) in names.iter().zip(got) {
                let file = file.unwrap();
                assert_eq!((file.lines, file.binary), numstat(&dir.0, name), "{name}");
                assert_eq!(file.text.is_some(), with_text && !file.binary, "{name}");
            }
        }
    }

    #[test]
    fn a_changed_file_is_counted_again() {
        let dir = Temp::new("again");
        let root = dir.0.to_string_lossy().into_owned();
        let count = || agent_new_files(root.clone(), vec!["a.txt".into()], false)[0].clone();
        std::fs::write(dir.0.join("a.txt"), "1\n").unwrap();
        assert_eq!(count().unwrap().lines, 1);
        std::fs::write(dir.0.join("a.txt"), "1\n2\n3\n").unwrap();
        assert_eq!(count().unwrap().lines, 3);
        std::fs::remove_file(dir.0.join("a.txt")).unwrap();
        assert_eq!(count(), None);
    }

    #[test]
    fn reads_nothing_outside_the_folder_nor_a_folder() {
        let dir = Temp::new("outside");
        std::fs::create_dir(dir.0.join("in")).unwrap();
        std::fs::write(dir.0.join("secret.txt"), "x\n").unwrap();
        let root = dir.0.join("in").to_string_lossy().into_owned();
        std::fs::create_dir(dir.0.join("in").join("repo")).unwrap();
        let abs = dir.0.join("secret.txt").to_string_lossy().into_owned();
        let paths = vec!["../secret.txt".into(), abs, "repo/".into(), String::new()];
        assert_eq!(agent_new_files(root, paths, true), vec![None; 4]);
    }
}
