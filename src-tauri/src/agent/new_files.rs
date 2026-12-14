//! The files git doesn't track yet, for the Git bar's count and the Changes view. git only
//! compares one of them per run (`git diff --no-index`), so a refresh started a process for each
//! new file, every time anything in the project changed. They are read here instead, and counted
//! as `git diff --numstat` counts them. A file is read once: its count is kept while its size and
//! time stay the same, and dropped once git no longer lists it.

use super::shell::list_files;
use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

/// A NUL byte this close to the start makes a file binary, and so does a bigger size: git's rules.
const BINARY_PROBE: usize = 8000;
const BINARY_SIZE: u64 = 512 * 1024 * 1024;
/// The text of a longer file isn't sent: the Changes view says it's too large.
const MAX_TEXT: u64 = 512 * 1024;
/// Looked at before it's read, since it may be binary and then costs nothing.
const PROBED_SIZE: u64 = 1024 * 1024;
/// Files read at once: most of the time goes in opening them.
const READERS: usize = 4;
/// Folders whose counts are kept, the last ones used.
const MAX_FOLDERS: usize = 8;

/// How much of the new files is counted. What is past `files` or `bytes` has no count, and it's
/// the same files whoever asks, so the Git bar and the Changes view always say the same.
#[derive(Clone, Copy)]
struct Limits {
    files: usize,
    bytes: u64,
    /// After it what is left waits for the next call, which goes on from there.
    time: Duration,
}
const LIMITS: Limits = Limits {
    files: 20_000,
    bytes: 512 * 1024 * 1024,
    time: Duration::from_secs(4),
};

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct NewFile {
    lines: u64,
    binary: bool,
    /// Longer than what is shown.
    long: bool,
    /// What tells one version of the file from another.
    stamp: String,
    /// Only of the files asked for with it, and not of a binary or long one.
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
}

#[derive(Serialize, Debug, Default)]
pub struct NewFiles {
    /// In the order asked; `None` for one that can't be read or isn't a file.
    files: Vec<Option<NewFile>>,
    /// Time ran out before the last ones: ask again.
    more: bool,
}

/// A file's count, good while its size and time don't change.
#[derive(Clone)]
struct Counted {
    len: u64,
    modified: Option<SystemTime>,
    lines: u64,
    binary: bool,
}

/// A folder's counts by path, as git gives it. Locked for a whole call: the bar and the view ask
/// at the same time, and the second one finds the files read.
type Counts = Arc<Mutex<HashMap<String, Counted>>>;

fn counts_of(workspace: &str) -> Counts {
    static FOLDERS: OnceLock<Mutex<Vec<(String, Counts)>>> = OnceLock::new();
    let mut folders = FOLDERS
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let entry = match folders.iter().position(|f| f.0 == workspace) {
        Some(i) => folders.remove(i),
        None => (workspace.to_string(), Counts::default()),
    };
    let counts = entry.1.clone();
    folders.insert(0, entry);
    folders.truncate(MAX_FOLDERS);
    counts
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

fn is_binary(path: &Path) -> std::io::Result<bool> {
    let mut start = Vec::with_capacity(BINARY_PROBE);
    std::fs::File::open(path)?
        .take(BINARY_PROBE as u64)
        .read_to_end(&mut start)?;
    Ok(start.contains(&0))
}

/// Where git's `paths` are on disk, for the ones inside the folder. A path doesn't lead out of it
/// by its name, nor through a link to another folder.
struct Inside {
    root: PathBuf,
    /// The folder's real path; without one (some virtual drives) links can't be told.
    real: Option<PathBuf>,
    folders: HashMap<PathBuf, bool>,
}

impl Inside {
    fn new(workspace: &str) -> Self {
        let root = PathBuf::from(workspace);
        Inside {
            real: std::fs::canonicalize(&root).ok(),
            root,
            folders: HashMap::new(),
        }
    }

    fn path(&mut self, name: &str) -> Option<PathBuf> {
        let rel = Path::new(name);
        if name.is_empty() || !rel.components().all(|c| matches!(c, Component::Normal(_))) {
            return None;
        }
        let path = self.root.join(rel);
        let (Some(real), Some(folder)) = (&self.real, rel.parent()) else {
            return Some(path);
        };
        if folder.as_os_str().is_empty() {
            return Some(path);
        }
        let inside = match self.folders.get(folder) {
            Some(known) => *known,
            None => {
                let inside = std::fs::canonicalize(self.root.join(folder))
                    .is_ok_and(|f| f.starts_with(real));
                self.folders.insert(folder.to_path_buf(), inside);
                inside
            }
        };
        inside.then_some(path)
    }
}

/// `paths` as they are now, the first `texts` with their text.
fn read_new_files(workspace: &str, paths: &[&str], texts: usize, limits: Limits) -> NewFiles {
    let until = Instant::now() + limits.time;
    let counts = counts_of(workspace);
    let mut counts = counts.lock().unwrap_or_else(|e| e.into_inner());
    let mut inside = Inside::new(workspace);
    let mut files: Vec<Option<NewFile>> = vec![None; paths.len()];
    let mut kept: HashMap<String, Counted> = HashMap::new();
    let mut to_read: Vec<(usize, PathBuf, Counted)> = Vec::new();
    let mut bytes = 0;
    let mut more = false;

    for (i, name) in paths.iter().enumerate().take(limits.files) {
        let Some(path) = inside.path(name) else {
            continue;
        };
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        let modified = meta.modified().ok();
        let since = modified.and_then(|m| m.duration_since(SystemTime::UNIX_EPOCH).ok());
        let mut file = NewFile {
            long: meta.len() > MAX_TEXT,
            stamp: format!("{}-{}", meta.len(), since.map_or(0, |d| d.as_nanos())),
            ..Default::default()
        };
        if meta.is_symlink() {
            // What git keeps of a link is where it points, which isn't read: one line.
            let Ok(target) = std::fs::read_link(&path) else {
                continue;
            };
            file.lines = 1;
            file.long = false;
            file.text = Some(target.to_string_lossy().into_owned());
            files[i] = Some(file);
            continue;
        }
        if !meta.is_file() {
            continue;
        }
        if i < texts && !file.long {
            let Ok(read) = std::fs::read(&path) else {
                continue;
            };
            let lines = count_lines(&read[..]).unwrap_or(None);
            file.lines = lines.unwrap_or(0);
            file.binary = lines.is_none();
            file.text = lines.map(|_| String::from_utf8_lossy(&read).into_owned());
            bytes += meta.len();
            let counted = Counted {
                len: meta.len(),
                modified,
                lines: file.lines,
                binary: file.binary,
            };
            kept.insert(name.to_string(), counted);
            files[i] = Some(file);
            continue;
        }
        let known = counts
            .get(*name)
            .filter(|c| c.len == meta.len() && c.modified == modified && modified.is_some())
            .cloned();
        // A big file with no text in it takes nothing from the rest.
        let binary = match &known {
            Some(c) => c.binary,
            None if meta.len() > BINARY_SIZE => true,
            None if meta.len() <= PROBED_SIZE => false,
            None if Instant::now() >= until => {
                more = true;
                continue;
            }
            None => match is_binary(&path) {
                Ok(binary) => binary,
                Err(_) => continue,
            },
        };
        if !binary || meta.len() <= PROBED_SIZE {
            if bytes + meta.len() > limits.bytes {
                files[i] = Some(file);
                continue;
            }
            bytes += meta.len();
        }
        let counted = known.clone().unwrap_or(Counted {
            len: meta.len(),
            modified,
            lines: 0,
            binary,
        });
        if known.is_some() || binary {
            file.lines = counted.lines;
            file.binary = counted.binary;
            kept.insert(name.to_string(), counted);
        } else {
            to_read.push((i, path, counted));
        }
        files[i] = Some(file);
    }

    let next = AtomicUsize::new(0);
    let late = AtomicBool::new(false);
    let read = Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        for _ in 0..READERS.min(to_read.len()) {
            scope.spawn(|| loop {
                let at = next.fetch_add(1, Ordering::Relaxed);
                let Some((i, path, _)) = to_read.get(at) else {
                    break;
                };
                // At least one each, or a slow disk would never get to the end.
                if at >= READERS && Instant::now() >= until {
                    late.store(true, Ordering::Relaxed);
                    break;
                }
                let lines = std::fs::File::open(path).and_then(count_lines).ok();
                read.lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .push((at, *i, lines));
            });
        }
    });
    more |= late.load(Ordering::Relaxed);
    for (at, i, lines) in read.into_inner().unwrap_or_else(|e| e.into_inner()) {
        let Some(lines) = lines else {
            files[i] = None;
            continue;
        };
        let mut counted = to_read[at].2.clone();
        counted.lines = lines.unwrap_or(0);
        counted.binary = lines.is_none();
        if let Some(file) = &mut files[i] {
            file.lines = counted.lines;
            file.binary = counted.binary;
        }
        kept.insert(paths[i].to_string(), counted);
    }
    // Only what is still there.
    *counts = kept;
    NewFiles { files, more }
}

/// The files of `workspace` (on this PC) named in `paths`, all the new ones as `git ls-files`
/// gives them: relative to it. The first `texts` come with their text.
#[tauri::command(async)]
pub fn agent_new_files(workspace: String, paths: Vec<String>, texts: usize) -> NewFiles {
    let paths: Vec<&str> = paths.iter().map(String::as_str).collect();
    read_new_files(&workspace, &paths, texts, LIMITS)
}

/// The text of one of them, read when the Changes view gets to it. Null when it's gone, binary or
/// too long to show.
#[tauri::command(async)]
pub fn agent_new_file_text(workspace: String, path: String) -> Option<String> {
    let path = Inside::new(&workspace).path(&path)?;
    let meta = std::fs::symlink_metadata(&path).ok()?;
    if meta.is_symlink() {
        let target = std::fs::read_link(&path).ok()?;
        return Some(target.to_string_lossy().into_owned());
    }
    if !meta.is_file() || meta.len() > MAX_TEXT {
        return None;
    }
    let bytes = std::fs::read(&path).ok()?;
    count_lines(&bytes[..]).ok()??;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

#[derive(Serialize, Debug, PartialEq)]
pub struct NewLines {
    files: usize,
    lines: u64,
    more: bool,
}

/// How many new files the folder has and their lines altogether. `args` is the git run that lists
/// them, NUL after each.
#[tauri::command(async)]
pub fn agent_new_lines(
    workspace: String,
    args: Vec<String>,
    timeout_ms: Option<u64>,
) -> Result<NewLines, String> {
    let list = list_files(&args, &workspace, timeout_ms)?;
    let paths: Vec<&str> = list.split('\0').filter(|p| !p.is_empty()).collect();
    let read = read_new_files(&workspace, &paths, 0, LIMITS);
    Ok(NewLines {
        files: paths.len(),
        lines: read.files.iter().flatten().map(|f| f.lines).sum(),
        more: read.more,
    })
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

    fn files(root: &str, paths: &[&str], texts: usize) -> Vec<Option<NewFile>> {
        let read = read_new_files(root, paths, texts, LIMITS);
        assert!(!read.more);
        read.files
    }

    fn lines(files: &[Option<NewFile>]) -> Vec<Option<u64>> {
        files.iter().map(|f| f.as_ref().map(|f| f.lines)).collect()
    }

    #[test]
    fn counts_new_files_as_git_does() {
        let dir = Temp::new("git");
        let mut late_nul = vec![b'a'; BINARY_PROBE];
        late_nul.extend(b"\0\nb\n");
        let long = "line\n".repeat(150_000);
        let mut big_binary = vec![0u8; PROBED_SIZE as usize + 10];
        big_binary.extend(b"\n\n\n");
        let cases: [(&str, &[u8]); 10] = [
            ("ended.txt", b"a\nb\n"),
            ("open.txt", b"a\nb"),
            ("crlf.txt", b"a\r\nb\r\n"),
            ("empty.txt", b""),
            (
                "con espacios/a\u{f1}o \u{1f99d}.txt",
                "\u{f1}\n\u{65e5}\u{672c}\n".as_bytes(),
            ),
            ("latin1.txt", b"caf\xe9\n"),
            ("binary.dat", b"a\n\0b\n"),
            ("late-nul.dat", &late_nul),
            ("long.txt", long.as_bytes()),
            ("big.dat", &big_binary),
        ];
        std::fs::create_dir(dir.0.join("con espacios")).unwrap();
        let names: Vec<&str> = cases.iter().map(|c| c.0).collect();
        for (name, bytes) in cases {
            std::fs::write(dir.0.join(name), bytes).unwrap();
        }
        let root = dir.0.to_string_lossy().into_owned();
        // Without their text, remembered from before, and with it.
        for texts in [0, 0, 100] {
            for (name, file) in names.iter().zip(files(&root, &names, texts)) {
                let file = file.unwrap();
                assert_eq!((file.lines, file.binary), numstat(&dir.0, name), "{name}");
                assert_eq!(file.long, matches!(*name, "long.txt" | "big.dat"), "{name}");
                let has_text = texts > 0 && !file.binary && !file.long;
                assert_eq!(file.text.is_some(), has_text, "{name}");
                let text = agent_new_file_text(root.clone(), name.to_string());
                assert_eq!(text.is_some(), !file.binary && !file.long, "{name}");
                assert!(file.text.is_none() || file.text == text, "{name}");
            }
        }
    }

    #[test]
    fn a_changed_file_is_counted_again_and_a_gone_one_is_forgotten() {
        let dir = Temp::new("again");
        let root = dir.0.to_string_lossy().into_owned();
        let count = || files(&root, &["a.txt", "b.txt"], 0);
        std::fs::write(dir.0.join("a.txt"), "1\n").unwrap();
        std::fs::write(dir.0.join("b.txt"), "1\n2\n").unwrap();
        let first = count();
        assert_eq!(lines(&first), [Some(1), Some(2)]);
        assert_eq!(count(), first);
        std::fs::write(dir.0.join("a.txt"), "1\n2\n3\n").unwrap();
        let second = count();
        assert_eq!(lines(&second), [Some(3), Some(2)]);
        assert_ne!(stamp(&second[0]), stamp(&first[0]));
        assert_eq!(second[1], first[1]);
        std::fs::remove_file(dir.0.join("a.txt")).unwrap();
        assert_eq!(lines(&count()), [None, Some(2)]);
        let kept = counts_of(&root);
        let kept = kept.lock().unwrap();
        assert_eq!(kept.keys().collect::<Vec<_>>(), ["b.txt"]);
    }

    fn stamp(file: &Option<NewFile>) -> &str {
        &file.as_ref().unwrap().stamp
    }

    /// A count that can only come from what was remembered.
    #[test]
    fn a_file_that_didnt_change_isnt_read_again() {
        let dir = Temp::new("kept");
        let root = dir.0.to_string_lossy().into_owned();
        std::fs::write(dir.0.join("a.txt"), "1\n").unwrap();
        // The text's count is kept too: the view and the bar ask in turns.
        files(&root, &["a.txt"], 1);
        counts_of(&root)
            .lock()
            .unwrap()
            .get_mut("a.txt")
            .unwrap()
            .lines = 77;
        assert_eq!(lines(&files(&root, &["a.txt"], 0)), [Some(77)]);
    }

    #[test]
    fn past_the_limits_the_same_files_are_left_out_each_time() {
        let dir = Temp::new("limits");
        let root = dir.0.to_string_lossy().into_owned();
        let names: Vec<String> = (0..30).map(|i| format!("{i:02}.txt")).collect();
        let names: Vec<&str> = names.iter().map(String::as_str).collect();
        for name in &names {
            std::fs::write(dir.0.join(name), "12\n").unwrap();
        }
        let read = |limits| read_new_files(&root, &names, 0, limits);
        let total = |r: &NewFiles| r.files.iter().flatten().map(|f| f.lines).sum::<u64>();
        let few = Limits {
            files: 10,
            ..LIMITS
        };
        let small = Limits {
            bytes: 3 * 12 + 1,
            ..LIMITS
        };
        for _ in 0..2 {
            assert_eq!(total(&read(few)), 10);
            assert_eq!(total(&read(small)), 12);
            assert!(!read(small).more);
        }
        assert_eq!(total(&read(LIMITS)), 30);
        assert_eq!(total(&read(small)), 12);

        // With no time left each call still gets further, and says there is more.
        files(&root, &[], 0);
        let hurry = Limits {
            time: Duration::ZERO,
            ..LIMITS
        };
        let mut calls = 1;
        while read(hurry).more {
            calls += 1;
            assert!(calls < 30);
        }
        assert!(calls > 2);
        assert_eq!(total(&read(hurry)), 30);
    }

    #[test]
    fn the_bar_counts_what_the_view_lists() {
        let dir = Temp::new("bar");
        let root = dir.0.to_string_lossy().into_owned();
        let git = |args: &[&str]| {
            let out = std::process::Command::new("git")
                .args(args)
                .current_dir(&dir.0)
                .output();
            assert!(out.unwrap().status.success());
        };
        git(&["init", "-q"]);
        std::fs::create_dir_all(dir.0.join("new folder/inside")).unwrap();
        let names: Vec<String> = (0..60)
            .map(|i| format!("new folder/inside/\u{f1} {i}.txt"))
            .collect();
        for name in &names {
            std::fs::write(dir.0.join(name), "1\n2").unwrap();
        }
        let args = ["ls-files", "--others", "--exclude-standard", "-z"].map(String::from);
        let bar = agent_new_lines(root.clone(), args.to_vec(), None).unwrap();
        let expected = NewLines {
            files: 60,
            lines: 120,
            more: false,
        };
        assert_eq!(bar, expected);
        let view = agent_new_files(root.clone(), names, 50);
        assert_eq!(lines(&view.files).iter().flatten().sum::<u64>(), 120);
        let texts = view.files.iter().flatten().filter(|f| f.text.is_some());
        assert_eq!(texts.count(), 50);
    }

    #[test]
    fn reads_nothing_outside_the_folder_nor_a_folder() {
        let dir = Temp::new("outside");
        std::fs::create_dir_all(dir.0.join("in").join("repo")).unwrap();
        std::fs::create_dir(dir.0.join("away")).unwrap();
        std::fs::write(dir.0.join("secret.txt"), "x\n").unwrap();
        std::fs::write(dir.0.join("away").join("secret.txt"), "x\n").unwrap();
        let root = dir.0.join("in");
        // A folder in it that is really another one: a junction on Windows needs no permission.
        #[cfg(windows)]
        let linked = std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            .args([root.join("link"), dir.0.join("away")])
            .output()
            .unwrap()
            .status
            .success();
        #[cfg(unix)]
        let linked = std::os::unix::fs::symlink(dir.0.join("away"), root.join("link")).is_ok();
        assert!(linked && root.join("link/secret.txt").is_file());
        let root = root.to_string_lossy().into_owned();
        let abs = dir.0.join("secret.txt").to_string_lossy().into_owned();
        let paths = ["../secret.txt", &abs, "repo/", "", "link/secret.txt"];
        for texts in [0, 10] {
            assert_eq!(files(&root, &paths, texts), vec![None; 5]);
        }
        for path in paths {
            assert_eq!(agent_new_file_text(root.clone(), path.into()), None);
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_file_another_program_holds_doesnt_spoil_the_rest() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = Temp::new("locked");
        let root = dir.0.to_string_lossy().into_owned();
        for name in ["a.txt", "b.txt", "c.txt"] {
            std::fs::write(dir.0.join(name), "1\n").unwrap();
        }
        let held = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(dir.0.join("b.txt"))
            .unwrap();
        let names = ["a.txt", "b.txt", "gone.txt", "c.txt"];
        assert_eq!(
            lines(&files(&root, &names, 0)),
            [Some(1), None, None, Some(1)]
        );
        assert_eq!(
            lines(&files(&root, &names, 9)),
            [Some(1), None, None, Some(1)]
        );
        drop(held);
        assert_eq!(
            lines(&files(&root, &names, 0)),
            [Some(1), Some(1), None, Some(1)]
        );
    }
}
