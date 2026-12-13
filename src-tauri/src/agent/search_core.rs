//! Glob and Grep over a project, shared by the app and the remote helper (`remote/`), so a
//! search on a remote machine prints exactly what a local one does. Only std, `globset`,
//! `ignore`, `regex` and `crate::walk` here: the helper compiles this file on its own.

use std::time::UNIX_EPOCH;

use globset::Glob;

/// Files bigger than this are skipped by Grep (same limit as reading a file as text).
pub const GREP_MAX_FILE: u64 = 20 * 1024 * 1024;

pub enum SearchError {
    Glob { pattern: String, message: String },
    Regex { pattern: String, message: String },
}

impl SearchError {
    pub fn message(&self) -> String {
        match self {
            SearchError::Glob { pattern, message } => {
                format!("Invalid glob pattern '{pattern}': {message}")
            }
            SearchError::Regex { pattern, message } => {
                format!("Invalid regex '{pattern}': {message}")
            }
        }
    }
}

/// How a found file is shown: its full path on the machine that searched, turned into what the
/// caller wants (the remote helper prefixes `ssh://host`).
pub type Display<'a> = &'a dyn Fn(&str) -> String;

pub fn glob(pattern: &str, root: &str, display: Display) -> Result<Vec<String>, SearchError> {
    let matcher = Glob::new(pattern)
        .map_err(|e| SearchError::Glob {
            pattern: pattern.into(),
            message: e.to_string(),
        })?
        .compile_matcher();
    let match_basename = !pattern.contains('/') && !pattern.contains("**");
    let mut hits: Vec<(String, u128)> = Vec::new();
    for entry in crate::walk::project_files(root) {
        let full = entry.path();
        let rel = full.strip_prefix(root).unwrap_or(full);
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        let name = entry.file_name().to_string_lossy().to_string();
        let matched = matcher.is_match(&rel_str)
            || matcher.is_match(full)
            || (match_basename && matcher.is_match(&name));
        if !matched {
            continue;
        }
        let mtime = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis())
            .unwrap_or(0);
        hits.push((display(&full.to_string_lossy()), mtime));
    }
    hits.sort_by_key(|h| std::cmp::Reverse(h.1));
    Ok(hits.into_iter().map(|(p, _)| p).take(1000).collect())
}

fn truncate_grep_line(s: &str) -> String {
    const MAX: usize = 400;
    if s.chars().count() > MAX {
        let t: String = s.chars().take(MAX).collect();
        format!("{t}…")
    } else {
        s.to_string()
    }
}

#[derive(Default, Clone)]
pub struct GrepOptions {
    pub pattern: String,
    pub cwd: String,
    pub glob: Option<String>,
    pub output_mode: Option<String>,
    pub case_insensitive: Option<bool>,
    pub context_lines: Option<usize>,
    pub head_limit: Option<usize>,
    pub multiline: Option<bool>,
}

/// Like `str::lines` on bytes: split at `\n`, a trailing `\r` dropped, no empty last line.
fn split_lines(bytes: &[u8]) -> Vec<&[u8]> {
    if bytes.is_empty() {
        return Vec::new();
    }
    let mut lines: Vec<&[u8]> = bytes
        .split(|&b| b == b'\n')
        .map(|l| l.strip_suffix(b"\r").unwrap_or(l))
        .collect();
    if bytes.ends_with(b"\n") {
        lines.pop();
    }
    lines
}

/// Same rule as the semantic index: a NUL early on means a binary file.
fn looks_binary(bytes: &[u8]) -> bool {
    bytes.iter().take(8192).any(|&b| b == 0)
}

/// A line shown in content mode: whether it matched (`:`) or is context (`-`), its number and
/// its text.
type ShownLine = (bool, usize, String);

/// What one file gave: in content mode, for each match the lines it shows and whether they
/// start a new group (`--` before it); otherwise just whether it matched.
struct FileHits {
    path: String,
    spans: Vec<(bool, Vec<ShownLine>)>,
}

/// The matching lines of one file as (first line, last line) pairs, at most `cap`. In
/// multiline mode a match's lines come from where its ends fall among the file's line breaks
/// (a binary search each, not a recount from the start for every match).
fn match_spans(
    bytes: &[u8],
    lines: &[&[u8]],
    re: &regex::bytes::Regex,
    multiline: bool,
    cap: usize,
) -> Vec<(usize, usize)> {
    if !multiline {
        return lines
            .iter()
            .enumerate()
            .filter(|(_, l)| re.is_match(l))
            .map(|(i, _)| (i, i))
            .take(cap)
            .collect();
    }
    let breaks: Vec<usize> = bytes
        .iter()
        .enumerate()
        .filter(|(_, &b)| b == b'\n')
        .map(|(i, _)| i)
        .collect();
    let last = lines.len().saturating_sub(1);
    re.find_iter(bytes)
        .take(cap)
        .map(|m| {
            let start = breaks.partition_point(|&p| p < m.start());
            let end = breaks.partition_point(|&p| p < m.end());
            (start, end.min(last))
        })
        .collect()
}

/// Content mode for one file: each match's window of `ctx` lines, merged with the one before
/// when they touch, as `grep -C` prints them.
fn content_spans(
    lines: &[&[u8]],
    spans: &[(usize, usize)],
    ctx: usize,
) -> Vec<(bool, Vec<ShownLine>)> {
    let mut is_match_line = vec![false; lines.len()];
    for &(s, e) in spans {
        for flag in is_match_line.iter_mut().take(e + 1).skip(s) {
            *flag = true;
        }
    }
    let last = lines.len().saturating_sub(1);
    let mut out = Vec::with_capacity(spans.len());
    let mut last_emitted: Option<usize> = None;
    for &(s, e) in spans {
        let win_start = s.saturating_sub(ctx);
        let win_end = (e + ctx).min(last);
        let (new_group, group_start) = match last_emitted {
            Some(le) if win_start <= le + 1 => (false, le + 1),
            _ => (true, win_start),
        };
        let shown = (group_start..=win_end)
            .map(|li| {
                let text = truncate_grep_line(&String::from_utf8_lossy(lines[li]));
                (is_match_line[li], li + 1, text)
            })
            .collect();
        out.push((new_group, shown));
        last_emitted = Some(win_end.max(last_emitted.unwrap_or(win_end)));
    }
    out
}

/// Searches the project's files on several threads. Files are read as bytes, so one that
/// isn't UTF-8 (Latin-1, a stray byte) is still searched; binary ones are skipped. Results come
/// in path order, and the walk stops once more than `head_limit` hits are found.
pub fn grep(o: &GrepOptions, display: Display) -> Result<String, SearchError> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Mutex;

    let cwd = o.cwd.as_str();
    let multiline = o.multiline.unwrap_or(false);
    let re = regex::bytes::RegexBuilder::new(&o.pattern)
        .case_insensitive(o.case_insensitive.unwrap_or(false))
        .dot_matches_new_line(multiline)
        .multi_line(multiline)
        .build()
        .map_err(|e| SearchError::Regex {
            pattern: o.pattern.clone(),
            message: e.to_string(),
        })?;

    let file_matcher = match &o.glob {
        Some(g) => Some(
            Glob::new(g)
                .map_err(|e| SearchError::Glob {
                    pattern: g.clone(),
                    message: e.to_string(),
                })?
                .compile_matcher(),
        ),
        None => None,
    };

    let mode = o
        .output_mode
        .clone()
        .unwrap_or_else(|| "files_with_matches".into());
    let ctx = o.context_lines.unwrap_or(0);
    let cap = o.head_limit.unwrap_or(500).max(1);
    let content_mode = mode == "content";
    // `count` reports every file, so it never stops early.
    let stop_after = if mode == "count" { usize::MAX } else { cap };

    let found = AtomicUsize::new(0);
    let hits: Mutex<Vec<FileHits>> = Mutex::new(Vec::new());
    let search_file = |entry: &ignore::DirEntry| -> Option<FileHits> {
        let full = entry.path();
        if entry.metadata().is_ok_and(|m| m.len() > GREP_MAX_FILE) {
            return None;
        }
        if let Some(fm) = &file_matcher {
            let rel = full.strip_prefix(cwd).unwrap_or(full);
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            if !(fm.is_match(&rel_str) || fm.is_match(entry.file_name())) {
                return None;
            }
        }
        let bytes = std::fs::read(full).ok()?;
        if looks_binary(&bytes) {
            return None;
        }
        let lines = split_lines(&bytes);
        let path = full.to_string_lossy().into_owned();
        if content_mode {
            if lines.is_empty() {
                return None;
            }
            // One file never needs more than one past the cap: that one already truncates.
            let spans = match_spans(&bytes, &lines, &re, multiline, cap.saturating_add(1));
            if spans.is_empty() {
                return None;
            }
            found.fetch_add(spans.len(), Ordering::Relaxed);
            return Some(FileHits {
                path,
                spans: content_spans(&lines, &spans, ctx),
            });
        }
        let matched = if multiline {
            re.is_match(&bytes)
        } else {
            lines.iter().any(|l| re.is_match(l))
        };
        if !matched {
            return None;
        }
        found.fetch_add(1, Ordering::Relaxed);
        Some(FileHits {
            path,
            spans: Vec::new(),
        })
    };
    let (search_file, hits_ref, found_ref) = (&search_file, &hits, &found);
    crate::walk::project_walker(cwd)
        .build_parallel()
        .run(move || {
            Box::new(move |entry| {
                use ignore::WalkState;
                let Ok(entry) = entry else {
                    return WalkState::Continue;
                };
                if !entry.file_type().is_some_and(|t| t.is_file()) {
                    return WalkState::Continue;
                }
                if let Some(h) = search_file(&entry) {
                    hits_ref.lock().unwrap_or_else(|e| e.into_inner()).push(h);
                }
                // More than the cap is enough to know the answer is truncated.
                if found_ref.load(Ordering::Relaxed) > stop_after {
                    WalkState::Quit
                } else {
                    WalkState::Continue
                }
            })
        });
    let mut hits = hits.into_inner().unwrap_or_else(|e| e.into_inner());
    hits.sort_by(|a, b| a.path.cmp(&b.path));

    let mut out_lines: Vec<String> = Vec::new();
    let mut files_with_hits: Vec<String> = Vec::new();
    let mut total_matches = 0usize;
    let mut truncated = false;
    'files: for h in hits {
        let file_str = display(&h.path);
        if !content_mode {
            if mode != "count" && files_with_hits.len() >= cap {
                truncated = true;
                break;
            }
            files_with_hits.push(file_str);
            continue;
        }
        for (new_group, shown) in h.spans {
            if total_matches >= cap {
                truncated = true;
                break 'files;
            }
            if new_group && !out_lines.is_empty() {
                out_lines.push("--".to_string());
            }
            for (is_match, line_no, text) in shown {
                let sep = if is_match { ':' } else { '-' };
                out_lines.push(format!("{file_str}{sep}{line_no}{sep}{text}"));
            }
            total_matches += 1;
        }
    }

    let mut result = match mode.as_str() {
        "content" => {
            if out_lines.is_empty() {
                "No matches.".to_string()
            } else {
                out_lines.join("\n")
            }
        }
        "count" => format!("{} file(s) with matches", files_with_hits.len()),
        _ => {
            if files_with_hits.is_empty() {
                "No matches.".to_string()
            } else {
                files_with_hits.join("\n")
            }
        }
    };
    if truncated {
        result.push_str(&format!(
            "\n\n[Truncated at {cap} {}. Narrow it with a more specific glob/pattern or raise head_limit.]",
            if mode == "content" { "matches" } else { "files" }
        ));
    }
    Ok(result)
}

/// What a search should say when it was asked for a folder the walk leaves out (`dist/**` where
/// git ignores `dist`, a glob into `node_modules`): without it, "No matches." reads as "nothing
/// there". `patterns` are Glob's pattern or Grep's glob, relative to `root` or absolute. A folder
/// named with a wildcard before it (`**/dist/**`) isn't looked for on disk: the note then says
/// which ones are left out.
pub fn skipped_note(root: &str, patterns: &[&str]) -> Option<String> {
    use crate::walk::{Skipped, IGNORED_DIRS, OUTPUT_DIRS};
    let root_path = std::path::Path::new(root);
    let root_slash = root.replace('\\', "/");
    let root_slash = root_slash.trim_end_matches('/');
    let mut ignored = crate::walk::IgnoredDirs::of(root_path);
    let hint = "Pass it as `path` to search inside it.";
    for pattern in patterns {
        let pattern = pattern.replace('\\', "/");
        let rel = match pattern.get(..root_slash.len()) {
            Some(head)
                if !root_slash.is_empty()
                    && (head == root_slash
                        || (cfg!(windows) && head.eq_ignore_ascii_case(root_slash)))
                    && pattern[root_slash.len()..].starts_with('/') =>
            {
                &pattern[root_slash.len()..]
            }
            _ if pattern.starts_with('/') || pattern.get(1..2) == Some(":") => continue,
            _ => pattern.as_str(),
        };
        let mut dir = root_path.to_path_buf();
        let mut shown = String::new();
        let mut literal = true;
        for name in rel.split('/').filter(|n| !n.is_empty() && *n != ".") {
            if name.contains(['*', '?', '[', '{']) {
                literal = false;
                continue;
            }
            if literal {
                dir.push(name);
                shown.push_str(name);
                shown.push('/');
                if !dir.is_dir() {
                    literal = false;
                    continue;
                }
                let why = crate::walk::skipped_by_name(&dir)
                    .or_else(|| ignored.leaves_out(&dir).then_some(Skipped::GitIgnored));
                let reason = match why {
                    None => continue,
                    Some(Skipped::GitIgnored) => "git ignores it".to_string(),
                    Some(Skipped::NeverCode) => {
                        "dependency, cache and VCS folders are always left out".to_string()
                    }
                    Some(Skipped::Cache) => "it's tagged as a cache (CACHEDIR.TAG)".to_string(),
                    Some(Skipped::OutsideGit) => format!(
                        "outside a git repository, build output folders ({}) are left out",
                        OUTPUT_DIRS.join(", ")
                    ),
                };
                return Some(format!("Note: `{shown}` wasn't searched: {reason}. {hint}"));
            }
            if IGNORED_DIRS.contains(&name) {
                return Some(format!(
                    "Note: folders named `{name}` are always left out of searches. {hint}"
                ));
            }
            if OUTPUT_DIRS.contains(&name) {
                return Some(if crate::walk::in_git_repo(root_path) {
                    format!("Note: `{name}` folders git ignores, or tagged as a cache (CACHEDIR.TAG), are left out of searches. {hint}")
                } else {
                    format!("Note: outside a git repository, folders named `{name}` are left out of searches. {hint}")
                });
            }
        }
    }
    None
}

/// The project's files relative to `root`, newest first, as the file picker lists them.
pub fn list_files(root: &str, limit: usize) -> Vec<String> {
    let mut hits: Vec<(String, u128)> = Vec::new();
    for entry in crate::walk::project_files(root) {
        let full = entry.path();
        let rel = full.strip_prefix(root).unwrap_or(full);
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        let mtime = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis())
            .unwrap_or(0);
        hits.push((rel_str, mtime));
    }
    hits.sort_by_key(|h| std::cmp::Reverse(h.1));
    hits.into_iter().map(|(p, _)| p).take(limit).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    struct Dir(PathBuf);

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn project(tag: &str, files: &[(&str, &[u8])]) -> Dir {
        let dir = std::env::temp_dir().join(format!("nyxs-grep-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        for (name, bytes) in files {
            let p = dir.join(name);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, bytes).unwrap();
        }
        Dir(dir)
    }

    fn run(dir: &Dir, pattern: &str, f: impl FnOnce(&mut GrepOptions)) -> String {
        let root = dir.0.to_string_lossy().to_string();
        let mut o = GrepOptions {
            pattern: pattern.into(),
            cwd: root.clone(),
            ..Default::default()
        };
        f(&mut o);
        let shown = |p: &str| {
            p.strip_prefix(&root)
                .unwrap_or(p)
                .trim_start_matches(['/', '\\'])
                .replace('\\', "/")
        };
        match grep(&o, &shown) {
            Ok(out) => out,
            Err(e) => e.message(),
        }
    }

    #[test]
    fn finds_text_in_files_that_arent_utf8_and_skips_binaries() {
        let dir = project(
            "latin1",
            &[
                ("latin1.txt", b"caf\xe9 needle\r\nother\r\n"),
                ("bin.dat", b"needle\0\0\0"),
            ],
        );
        assert_eq!(run(&dir, "needle", |_| {}), "latin1.txt");
        assert_eq!(
            run(&dir, "needle$", |o| o.output_mode = Some("content".into())),
            "latin1.txt:1:caf\u{fffd} needle"
        );
    }

    #[test]
    fn multiline_matches_report_the_lines_they_span() {
        let dir = project(
            "multi",
            &[("a.rs", b"one\ntwo {\nthree\n}\nfour\nx {\n}\n")],
        );
        let out = run(&dir, r"\{\n[^}]*\}", |o| {
            o.output_mode = Some("content".into());
            o.multiline = Some(true);
        });
        assert_eq!(
            out,
            "a.rs:2:two {\na.rs:3:three\na.rs:4:}\n--\na.rs:6:x {\na.rs:7:}"
        );
    }

    #[test]
    fn context_windows_merge_and_files_come_in_path_order() {
        let dir = project(
            "ctx",
            &[
                ("b.txt", b"hit\n"),
                ("a.txt", b"1\nhit\n3\nhit\n5\n6\n7\nhit\n"),
            ],
        );
        let out = run(&dir, "hit", |o| {
            o.output_mode = Some("content".into());
            o.context_lines = Some(1);
        });
        assert_eq!(
            out,
            "a.txt-1-1\na.txt:2:hit\na.txt-3-3\na.txt:4:hit\na.txt-5-5\n--\na.txt-7-7\na.txt:8:hit\n--\nb.txt:1:hit"
        );
    }

    fn git_init(dir: &Dir) {
        let ok = std::process::Command::new("git")
            .args(["init", "-q"])
            .current_dir(&dir.0)
            .output()
            .is_ok_and(|o| o.status.success());
        assert!(ok, "git init failed");
    }

    fn globbed(dir: &Dir, pattern: &str) -> Vec<String> {
        let root = dir.0.to_string_lossy().to_string();
        let shown = |p: &str| {
            p.strip_prefix(&root)
                .unwrap_or(p)
                .trim_start_matches(['/', '\\'])
                .replace('\\', "/")
        };
        let mut found = glob(pattern, &root, &shown).unwrap_or_default();
        found.sort();
        found
    }

    /// A monorepo: code in a folder named `build`, a `dist/` kept in git on purpose, a package
    /// whose own `.gitignore` leaves its `dist/` out, and cargo's `target/` nobody ignored.
    fn repository_with_output_folders(tag: &str) -> Dir {
        let dir = project(
            tag,
            &[
                ("src/app/build/page.tsx", b"needle\n"),
                ("dist/kept.js", b"needle\n"),
                ("packages/web/.gitignore", b"dist/\n"),
                ("packages/web/src/a.ts", b"needle\n"),
                ("packages/web/dist/bundle.js", b"needle\n"),
                (
                    "target/CACHEDIR.TAG",
                    b"Signature: 8a477f597d28d172789f06886806bc55\n",
                ),
                ("target/debug/out.rs", b"needle\n"),
                ("node_modules/pkg/index.js", b"needle\n"),
            ],
        );
        git_init(&dir);
        dir
    }

    #[test]
    fn in_a_repository_output_folders_are_searched_unless_git_ignores_them() {
        let dir = repository_with_output_folders("output-git");
        let want = vec![
            "dist/kept.js",
            "packages/web/src/a.ts",
            "src/app/build/page.tsx",
        ];
        assert_eq!(globbed(&dir, "**/*.{ts,tsx,js,rs}"), want);
        let mut grepped: Vec<String> = run(&dir, "needle", |_| {})
            .lines()
            .map(str::to_string)
            .collect();
        grepped.sort();
        assert_eq!(grepped, want);
        assert_eq!(
            list_files(&dir.0.to_string_lossy(), 100)
                .iter()
                .filter(|f| f.contains("build/"))
                .count(),
            1
        );
    }

    #[test]
    fn outside_a_repository_output_folders_are_left_out() {
        let dir = project(
            "output-nogit",
            &[
                ("src/app/build/page.tsx", b"needle\n"),
                ("src/main.ts", b"needle\n"),
            ],
        );
        assert_eq!(globbed(&dir, "**/*.{ts,tsx}"), vec!["src/main.ts"]);
        assert_eq!(run(&dir, "needle", |_| {}), "src/main.ts");
    }

    #[test]
    fn says_when_the_folder_asked_for_was_left_out() {
        let dir = repository_with_output_folders("output-note");
        let root = dir.0.to_string_lossy().to_string();
        let note = |p: &str| skipped_note(&root, &[p]);
        let ignored = note("packages/web/dist/**/*.js").expect("git ignores it");
        assert!(ignored.contains("`packages/web/dist/`"), "{ignored}");
        assert!(note("target/debug/*.rs").is_some(), "tagged as a cache");
        assert!(note("node_modules/pkg/*.js").is_some());
        assert!(note("**/node_modules/**").is_some());
        assert!(note("src/app/build/*.tsx").is_none(), "searched");
        assert!(note("dist/*.js").is_none(), "kept in git, searched");
        assert!(note("src/**/*.ts").is_none());
        let absolute = format!("{}/packages/web/dist/*.js", root.replace('\\', "/"));
        assert!(note(&absolute).is_some());

        let plain = project("output-note-nogit", &[("build/out.js", b"x\n")]);
        let root = plain.0.to_string_lossy().to_string();
        assert!(skipped_note(&root, &["build/*.js"]).is_some());
    }

    #[test]
    fn stops_at_the_head_limit_and_says_so() {
        let files: Vec<(String, Vec<u8>)> = (0..30)
            .map(|i| (format!("f{i:02}.txt"), b"needle\nneedle\n".to_vec()))
            .collect();
        let refs: Vec<(&str, &[u8])> = files
            .iter()
            .map(|(n, b)| (n.as_str(), b.as_slice()))
            .collect();
        let dir = project("cap", &refs);
        let content = run(&dir, "needle", |o| {
            o.output_mode = Some("content".into());
            o.head_limit = Some(3);
        });
        assert_eq!(content.lines().filter(|l| l.contains(":needle")).count(), 3);
        assert!(content.contains("[Truncated at 3 matches."), "{content}");
        let files = run(&dir, "needle", |o| o.head_limit = Some(5));
        assert_eq!(files.lines().filter(|l| l.ends_with(".txt")).count(), 5);
        assert!(files.contains("[Truncated at 5 files."));
        let count = run(&dir, "needle", |o| {
            o.output_mode = Some("count".into());
            o.head_limit = Some(5);
        });
        assert_eq!(count, "30 file(s) with matches");
    }
}
