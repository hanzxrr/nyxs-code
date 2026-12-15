//! What the Changes view reads from git: the patch of a diff and the list of its files. `agent_git`
//! keeps the first and last 256 KB of what git prints, which of a long diff left files in the middle
//! without their patch, to be read again in up to 16 more git runs, and out of the list. Here it is
//! read whole, and only a file too big to show is left without its patch.

use super::run::{exec_direct, AgentOpts, RunResult};
use serde::Serialize;
use std::sync::{Arc, Mutex};

/// How a file's part starts. A line of the file itself never does: it has a mark before it.
const HEADER: &[u8] = b"diff --git ";
/// The longest part a file can have, which is also the most `agent_git` returns of a run uncut.
const MAX_FILE: usize = 768 * 1024;
/// And all of them together: a file that doesn't fit is left out, and the smaller ones go on.
const MAX_TOTAL: usize = 16 * 1024 * 1024;
/// The longest list of files, some hundred thousand.
const MAX_LIST: usize = 8 * 1024 * 1024;

struct PatchReader {
    kept: Vec<u8>,
    /// Where the file being read starts in `kept`, and whether it is being left out.
    file: usize,
    skipping: bool,
    /// The first bytes of the current line, as many as tell a header: not in `kept` until they
    /// do, since they may belong to the next file.
    lead: Vec<u8>,
    ended: bool,
    max_file: usize,
    max_total: usize,
}

impl PatchReader {
    fn new(max_file: usize, max_total: usize) -> Self {
        PatchReader {
            kept: Vec::new(),
            file: 0,
            skipping: false,
            lead: Vec::with_capacity(HEADER.len()),
            ended: false,
            max_file,
            max_total,
        }
    }

    /// What git printed next, cut anywhere; an empty slice says it printed everything.
    fn feed(&mut self, data: &[u8]) {
        if data.is_empty() {
            if self.lead.len() < HEADER.len() {
                self.keep_lead();
            }
            self.ended = true;
            return;
        }
        for piece in data.split_inclusive(|b| *b == b'\n') {
            let seen = self.lead.len();
            let mut rest = piece;
            if seen < HEADER.len() {
                let start;
                (start, rest) = piece.split_at(piece.len().min(HEADER.len() - seen));
                self.lead.extend_from_slice(start);
                if self.lead.len() == HEADER.len() || piece.ends_with(b"\n") {
                    if self.lead == HEADER {
                        self.file = self.kept.len();
                        self.skipping = false;
                    }
                    self.keep_lead();
                }
            }
            self.keep(rest);
            if piece.ends_with(b"\n") {
                self.lead.clear();
            }
        }
    }

    fn keep_lead(&mut self) {
        let lead = std::mem::take(&mut self.lead);
        self.keep(&lead);
        self.lead = lead;
    }

    fn keep(&mut self, bytes: &[u8]) {
        if self.skipping {
            return;
        }
        let file = self.kept.len() - self.file + bytes.len();
        if file > self.max_file || self.file + file > self.max_total {
            self.kept.truncate(self.file);
            self.skipping = true;
        } else {
            self.kept.extend_from_slice(bytes);
        }
    }

    /// The patch, without its last file when git stopped halfway through it.
    fn finish(&mut self, whole: bool) -> String {
        if !whole || !self.ended {
            self.kept.truncate(self.file);
        }
        String::from_utf8(std::mem::take(&mut self.kept))
            .unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned())
    }
}

/// Runs git with `feed` getting what it prints as it comes, then an empty slice at the end.
fn run_git<T: Send + 'static>(
    args: &[String],
    cwd: &str,
    timeout_ms: Option<u64>,
    reader: T,
    feed: fn(&mut T, &[u8]),
) -> Result<(RunResult, Arc<Mutex<T>>), String> {
    if crate::remote::parse(cwd).is_some() {
        return Err("A remote folder is read with agent_git.".into());
    }
    let reader = Arc::new(Mutex::new(reader));
    let sink = reader.clone();
    let opts = AgentOpts {
        stdout_to: Some(Box::new(move |data| {
            feed(&mut sink.lock().unwrap_or_else(|e| e.into_inner()), data)
        })),
        ..Default::default()
    };
    let run = exec_direct("git", args, Some(cwd.into()), timeout_ms, None, opts)?;
    Ok((run, reader))
}

fn read_patch(args: &[String], cwd: &str, timeout_ms: Option<u64>) -> Result<String, String> {
    let reader = PatchReader::new(MAX_FILE, MAX_TOTAL);
    let (run, reader) = run_git(args, cwd, timeout_ms, reader, PatchReader::feed)?;
    let mut reader = reader.lock().unwrap_or_else(|e| e.into_inner());
    Ok(reader.finish(run.code == 0 && !run.timed_out))
}

#[derive(Serialize, Debug, PartialEq)]
pub struct GitList {
    /// Whole entries only, each with the newline or NUL it ends in.
    text: String,
    /// There were more than fit, or git didn't get to the end.
    cut: bool,
    /// The lines a whole `--numstat` adds and removes, also those of the entries past `text`:
    /// a cut list's sum falls short, and asking git again (`--shortstat`) compares every file once
    /// more, seconds with thousands of them on Windows.
    #[serde(skip_serializing_if = "Option::is_none")]
    totals: Option<LineTotals>,
}

#[derive(Serialize, Debug, PartialEq, Default, Clone, Copy)]
pub struct LineTotals {
    added: u64,
    removed: u64,
}

/// Sums the first two columns of `--numstat` lines ("12\t3\tpath", "-\t-\tpath" for a binary).
#[derive(Default)]
struct NumstatSum {
    totals: LineTotals,
    /// The start of the line being read, as far as its numbers go.
    lead: Vec<u8>,
}

/// Two numbers of up to 20 digits and their tabs.
const NUMSTAT_LEAD: usize = 44;

impl NumstatSum {
    fn feed(&mut self, data: &[u8]) {
        for piece in data.split_inclusive(|b| *b == b'\n') {
            let room = NUMSTAT_LEAD.saturating_sub(self.lead.len());
            self.lead.extend_from_slice(&piece[..piece.len().min(room)]);
            if piece.ends_with(b"\n") {
                self.count_line();
                self.lead.clear();
            }
        }
    }

    fn count_line(&mut self) {
        let mut fields = self.lead.split(|b| *b == b'\t');
        let (Some(a), Some(r), Some(_)) = (fields.next(), fields.next(), fields.next()) else {
            return;
        };
        let n = |f: &[u8]| {
            std::str::from_utf8(f)
                .ok()
                .and_then(|s| s.parse::<u64>().ok())
        };
        self.totals.added += n(a).unwrap_or(0);
        self.totals.removed += n(r).unwrap_or(0);
    }
}

struct ListReader {
    kept: Vec<u8>,
    cut: bool,
    max: usize,
    sum: Option<NumstatSum>,
}

impl ListReader {
    fn new(max: usize, numstat: bool) -> Self {
        ListReader {
            kept: Vec::new(),
            cut: false,
            max,
            sum: numstat.then(NumstatSum::default),
        }
    }

    fn feed(&mut self, data: &[u8]) {
        if let Some(sum) = &mut self.sum {
            sum.feed(data);
        }
        if self.cut {
            return;
        }
        let room = self.max - self.kept.len();
        self.cut = data.len() > room;
        self.kept.extend_from_slice(&data[..data.len().min(room)]);
    }

    /// `ended`: git printed all it had to. Otherwise the list is cut, and its totals unknown.
    fn finish(&mut self, ended: bool) -> GitList {
        let mut kept = std::mem::take(&mut self.kept);
        // Half an entry would be another file's name.
        let end = kept.iter().rposition(|b| matches!(b, b'\n' | 0));
        kept.truncate(end.map_or(0, |i| i + 1));
        GitList {
            text: String::from_utf8_lossy(&kept).into_owned(),
            cut: self.cut || !ended,
            totals: self.sum.as_ref().filter(|_| ended).map(|s| s.totals),
        }
    }
}

fn read_list(
    args: &[String],
    cwd: &str,
    timeout_ms: Option<u64>,
    max: usize,
) -> Result<GitList, String> {
    let reader = ListReader::new(max, args.iter().any(|a| a == "--numstat"));
    let (run, reader) = run_git(args, cwd, timeout_ms, reader, ListReader::feed)?;
    let list = reader
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .finish(!run.timed_out);
    Ok(list)
}

/// The same list for Rust's own use.
pub(crate) fn list_files(
    args: &[String],
    cwd: &str,
    timeout_ms: Option<u64>,
) -> Result<String, String> {
    read_list(args, cwd, timeout_ms, MAX_LIST).map(|list| list.text)
}

/// The files a git run (`args`) lists in a folder on this PC, one per line or NUL: a `--numstat`
/// or `ls-files`. A remote folder's go through `agent_git`.
#[tauri::command]
pub async fn agent_git_list(
    args: Vec<String>,
    cwd: String,
    timeout_ms: Option<u64>,
) -> Result<GitList, String> {
    tauri::async_runtime::spawn_blocking(move || read_list(&args, &cwd, timeout_ms, MAX_LIST))
        .await
        .map_err(|e| format!("Couldn't run git: {e}"))?
}

/// What `git diff` (`args`) prints in a folder on this PC, without the files whose part is too
/// big to show. A remote folder's diff goes through `agent_git`.
#[tauri::command]
pub async fn agent_git_patch(
    args: Vec<String>,
    cwd: String,
    timeout_ms: Option<u64>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read_patch(&args, &cwd, timeout_ms))
        .await
        .map_err(|e| format!("Couldn't run git: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(name: &str, lines: usize) -> String {
        format!(
            "diff --git a/{name} b/{name}\n--- a/{name}\n+++ b/{name}\n@@ -1 +1,{lines} @@\n{}",
            "+diff --git a/x b/x\n".repeat(lines)
        )
    }

    /// `patch` read in pieces of every size up to a header's, and whole.
    fn read(patch: &str, max_file: usize, max_total: usize, whole: bool) -> String {
        let mut results: Vec<String> = (1..=HEADER.len() + 2)
            .chain([patch.len()])
            .map(|size| {
                let mut reader = PatchReader::new(max_file, max_total);
                patch.as_bytes().chunks(size).for_each(|c| reader.feed(c));
                reader.feed(&[]);
                reader.finish(whole)
            })
            .collect();
        results.dedup();
        assert_eq!(
            results.len(),
            1,
            "the size of the pieces changes the result"
        );
        results.remove(0)
    }

    #[test]
    fn keeps_the_patch_as_it_comes() {
        let patch = [file("a", 3), file("ñ b", 1), file("c", 9)].concat();
        assert_eq!(read(&patch, 10_000, 10_000, true), patch);
        assert_eq!(read("diff --g", 10_000, 10_000, true), "diff --g");
    }

    #[test]
    fn leaves_out_only_the_files_that_are_too_big() {
        let (a, big, c) = (file("a", 3), file("big", 50), file("c", 2));
        let patch = [&*a, &big, &c, &big].concat();
        assert_eq!(read(&patch, big.len(), 10_000, true), patch);
        assert_eq!(read(&patch, big.len() - 1, 10_000, true), format!("{a}{c}"));
    }

    #[test]
    fn what_fits_in_the_total_goes_on_after_a_file_that_doesnt() {
        let (a, big, c) = (file("a", 3), file("big", 50), file("c", 2));
        let patch = [&*a, &big, &c].concat();
        let max = a.len() + c.len();
        assert_eq!(read(&patch, 10_000, max, true), format!("{a}{c}"));
    }

    #[test]
    fn a_file_git_stopped_halfway_through_is_left_out() {
        let (a, b) = (file("a", 3), file("b", 4));
        let cut = format!("{a}{}", &b[..b.len() - 30]);
        assert_eq!(read(&cut, 10_000, 10_000, false), a);
        let mut reader = PatchReader::new(10_000, 10_000);
        reader.feed(cut.as_bytes());
        assert_eq!(reader.finish(true), a, "its output never ended");
    }

    struct Repo(std::path::PathBuf);
    impl Repo {
        fn git(&self, args: &[&str]) -> Vec<u8> {
            let out = std::process::Command::new("git")
                .args(args)
                .current_dir(&self.0)
                .output()
                .unwrap();
            assert!(out.status.success(), "git {args:?}");
            out.stdout
        }
    }
    impl Drop for Repo {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn reads_whole_a_diff_that_agent_git_cuts() {
        let dir = std::env::temp_dir().join(format!("nyxs-git-patch-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let repo = Repo(dir);
        repo.git(&["init", "-q"]);
        repo.git(&["config", "core.autocrlf", "false"]);
        let names = ["a.txt", "b año.txt", "c.txt", "huge.txt", "z.txt"];
        for name in names {
            std::fs::write(repo.0.join(name), "start\n").unwrap();
        }
        repo.git(&["add", "."]);
        let lines = |n: usize| "a line of some length to fill the file\n".repeat(n);
        for name in names {
            let n = if name == "huge.txt" { 40_000 } else { 9_000 };
            std::fs::write(repo.0.join(name), format!("start\n{}", lines(n))).unwrap();
        }
        // Not UTF-8, and no newline at the end.
        std::fs::write(repo.0.join("a.txt"), b"start\ncaf\xe9").unwrap();
        let args = ["-c", "core.quotepath=false", "diff"];
        let all = String::from_utf8_lossy(&repo.git(&args)).into_owned();
        assert!(all.len() > 2 * MAX_FILE);
        let huge = all.find("diff --git a/huge.txt").unwrap();
        let after = all.find("diff --git a/z.txt").unwrap();
        let args: Vec<String> = args.map(String::from).to_vec();
        let cwd = repo.0.to_string_lossy().into_owned();
        let got = read_patch(&args, &cwd, None).unwrap();
        assert!(got == format!("{}{}", &all[..huge], &all[after..]));
        assert_eq!(read_patch(&["nonsense".into()], &cwd, None).unwrap(), "");

        let args: Vec<String> = ["ls-files", "-z"].map(String::from).to_vec();
        let list = |max| read_list(&args, &cwd, None, max).unwrap();
        let all = "a.txt\0b año.txt\0c.txt\0huge.txt\0z.txt\0";
        let whole = |text: &str, cut| GitList {
            text: text.into(),
            cut,
            totals: None,
        };
        assert_eq!(list(MAX_LIST), whole(all, false));
        assert_eq!(list(all.len()), whole(all, false));
        // Cut inside a name, also in the middle of a letter, the last whole one is the end.
        assert_eq!(
            list(all.len() - 1),
            whole("a.txt\0b año.txt\0c.txt\0huge.txt\0", true)
        );
        assert_eq!(list(10), whole("a.txt\0", true));
        assert_eq!(list(3), whole("", true));
        let nonsense = read_list(&["nonsense".into()], &cwd, None, MAX_LIST).unwrap();
        assert_eq!(nonsense, whole("", false));
        assert!(read_list(&args, "ssh://box/home/me", None, MAX_LIST).is_err());

        // A numstat counts all its lines, also those past what it keeps.
        let numstat: Vec<String> = ["-c", "core.quotepath=false", "diff", "--numstat"]
            .map(String::from)
            .to_vec();
        let whole = read_list(&numstat, &cwd, None, MAX_LIST).unwrap();
        let short = read_list(&numstat, &cwd, None, 20).unwrap();
        assert!(!whole.cut && short.cut);
        assert_eq!(short.totals, whole.totals);
        let sum = whole.totals.unwrap();
        assert_eq!((sum.added, sum.removed), (3 * 9_000 + 40_000 + 1, 0));
    }

    #[test]
    fn a_numstat_sums_the_same_in_whatever_pieces_it_comes() {
        let text = b"12\t3\ta.txt\n-\t-\timage.bin\n7\t0\tdir/{old => new}/b\tc.txt\n0\t5\tgone\n";
        for size in 1..=text.len() {
            let mut sum = NumstatSum::default();
            text.chunks(size).for_each(|c| sum.feed(c));
            assert_eq!(
                sum.totals,
                LineTotals {
                    added: 19,
                    removed: 8
                },
                "{size}"
            );
        }
    }

    #[test]
    fn a_list_is_the_same_in_whatever_pieces_it_comes() {
        let text = b"one\ntwo\nthree\n";
        for max in 0..=text.len() + 1 {
            for size in 1..=text.len() {
                let mut reader = ListReader::new(max, false);
                text.chunks(size).for_each(|c| reader.feed(c));
                reader.feed(&[]);
                let end = match max {
                    0..4 => 0,
                    4..8 => 4,
                    8..14 => 8,
                    _ => 14,
                };
                let expected = String::from_utf8_lossy(&text[..end]).into_owned();
                let cut = max < text.len();
                assert_eq!(
                    reader.finish(true),
                    GitList {
                        text: expected,
                        cut,
                        totals: None
                    },
                    "{max}/{size}"
                );
            }
        }
    }
}
