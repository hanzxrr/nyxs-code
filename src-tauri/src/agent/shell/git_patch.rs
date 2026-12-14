//! The patch of a `git diff` for the Changes view. `agent_git` keeps the first and last 256 KB of
//! what git prints, which of a long diff left files in the middle without theirs, to be read again
//! in up to 16 more git runs. Here it is read whole, and only a file too big to show is left out.

use super::run::{exec_direct, AgentOpts};
use std::sync::{Arc, Mutex};

/// How a file's part starts. A line of the file itself never does: it has a mark before it.
const HEADER: &[u8] = b"diff --git ";
/// The longest part a file can have, which is also the most `agent_git` returns of a run uncut.
const MAX_FILE: usize = 768 * 1024;
/// And all of them together: a file that doesn't fit is left out, and the smaller ones go on.
const MAX_TOTAL: usize = 16 * 1024 * 1024;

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

fn read_patch(
    args: &[String],
    cwd: Option<String>,
    timeout_ms: Option<u64>,
) -> Result<String, String> {
    let reader = Arc::new(Mutex::new(PatchReader::new(MAX_FILE, MAX_TOTAL)));
    let sink = reader.clone();
    let opts = AgentOpts {
        stdout_to: Some(Box::new(move |data| {
            sink.lock().unwrap_or_else(|e| e.into_inner()).feed(data)
        })),
        ..Default::default()
    };
    let run = exec_direct("git", args, cwd, timeout_ms, None, opts)?;
    let patch = reader
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .finish(run.code == 0 && !run.timed_out);
    Ok(patch)
}

/// What `git diff` (`args`) prints in a folder on this PC, without the files whose part is too
/// big to show. A remote folder's diff goes through `agent_git`.
#[tauri::command]
pub async fn agent_git_patch(
    args: Vec<String>,
    cwd: String,
    timeout_ms: Option<u64>,
) -> Result<String, String> {
    if crate::remote::parse(&cwd).is_some() {
        return Err("A remote folder's patch is read with agent_git.".into());
    }
    tauri::async_runtime::spawn_blocking(move || read_patch(&args, Some(cwd), timeout_ms))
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
        let cwd = Some(repo.0.to_string_lossy().into_owned());
        let got = read_patch(&args, cwd.clone(), None).unwrap();
        assert!(got == format!("{}{}", &all[..huge], &all[after..]));
        assert_eq!(read_patch(&["nonsense".into()], cwd, None).unwrap(), "");
    }
}
