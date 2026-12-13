// Shared with the remote helper (`remote/`), which compiles this file on its own and doesn't
// use all of it.
#![allow(dead_code)]

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use ignore::gitignore::Gitignore;
use ignore::{DirEntry, Match, WalkBuilder};

/// Folders that never hold the project's own code: left out wherever they are.
pub const IGNORED_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    ".next",
    ".nyxs",
    ".venv",
    "venv",
    "__pycache__",
    ".cache",
    ".turbo",
];

/// Named like a build's output, but some projects keep code in such a folder
/// (`src/app/build/`). In a git repository they follow git: walked unless a `.gitignore` leaves
/// them out. Outside one, nothing tells them from a build's output, so they are left out; so is
/// one tagged as a cache (`CACHEDIR.TAG`, which cargo writes in `target/`), ignored or not.
pub const OUTPUT_DIRS: &[&str] = &["target", "dist", "build", "coverage"];

const SECRET_EXTS: &[&str] = &[
    "pem", "key", "p12", "pfx", "keystore", "jks", "kdbx", "asc", "gpg", "ppk",
];

const SECRET_NAMES: &[&str] = &[
    ".npmrc",
    ".pypirc",
    ".netrc",
    ".git-credentials",
    "credentials",
    "credentials.json",
    "secrets.json",
    "secrets.yaml",
    "secrets.yml",
    "service-account.json",
    "id_rsa",
    "id_dsa",
    "id_ecdsa",
    "id_ed25519",
];

pub fn is_secret_file(path: &Path) -> bool {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if name.starts_with(".env") {
        return !(name.ends_with(".example")
            || name.ends_with(".sample")
            || name.ends_with(".template"));
    }
    if SECRET_NAMES.contains(&name.as_str())
        || name.starts_with("id_rsa")
        || name.starts_with("id_ed25519")
    {
        return true;
    }
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| SECRET_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Whether `dir` is in a git repository: its own `.git` (a folder, or a worktree's file) or a
/// parent's.
pub fn in_git_repo(dir: &Path) -> bool {
    dir.ancestors().any(|d| d.join(".git").exists())
}

fn is_cache_dir(dir: &Path) -> bool {
    dir.join("CACHEDIR.TAG").is_file()
}

/// Why the walk leaves out the folder `dir` by its name, whatever the `.gitignore` files say;
/// `None` when it doesn't.
pub fn skipped_by_name(dir: &Path) -> Option<Skipped> {
    let name = dir.file_name()?.to_str()?;
    if IGNORED_DIRS.contains(&name) {
        return Some(Skipped::NeverCode);
    }
    if !OUTPUT_DIRS.contains(&name) {
        return None;
    }
    if is_cache_dir(dir) {
        Some(Skipped::Cache)
    } else if !in_git_repo(dir) {
        Some(Skipped::OutsideGit)
    } else {
        None
    }
}

/// Why a folder is left out of the project walk.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Skipped {
    /// One of `IGNORED_DIRS`.
    NeverCode,
    /// An output folder tagged as a cache.
    Cache,
    /// An output folder outside a git repository.
    OutsideGit,
    /// A `.gitignore` leaves it out.
    GitIgnored,
}

/// The walker behind `project_files`, for a caller that walks in parallel (`build_parallel`).
/// It yields folders too: keep only files. Folders git ignores never reach the filter, so the
/// checks on disk of `skipped_by_name` only run for output folders git keeps.
pub fn project_walker(root: impl AsRef<Path>) -> WalkBuilder {
    let mut walker = WalkBuilder::new(root);
    walker
        .hidden(false)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .require_git(false)
        .parents(true)
        .filter_entry(|e| {
            !(e.file_type().is_some_and(|t| t.is_dir()) && skipped_by_name(e.path()).is_some())
        });
    walker
}

pub fn project_files(root: impl AsRef<Path>) -> impl Iterator<Item = DirEntry> {
    project_walker(root)
        .build()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
}

/// Which folders of a project git leaves out (its `.gitignore` files), and which the walk leaves
/// out, for callers that see paths one at a time (watchers, lists from git) rather than walking.
/// What it reads is remembered until `forget`: a `.gitignore` can change.
#[derive(Default)]
pub struct IgnoredDirs {
    /// The repository's top folder; `None` outside one, where nothing is ignored.
    top: Option<PathBuf>,
    rules: HashMap<PathBuf, Gitignore>,
    dirs: HashMap<PathBuf, bool>,
    output: HashMap<PathBuf, bool>,
}

impl IgnoredDirs {
    pub fn of(project: &Path) -> Self {
        let top = project.ancestors().find(|d| d.join(".git").exists());
        IgnoredDirs {
            top: top.map(Path::to_path_buf),
            ..Default::default()
        }
    }

    pub fn forget(&mut self) {
        self.rules.clear();
        self.dirs.clear();
        self.output.clear();
    }

    /// Whether `path` is one of the folders git ignores or something in one. Folders only: a
    /// file that matches a rule may have been added anyway.
    pub fn holds(&mut self, path: &Path) -> bool {
        self.top.is_some()
            && (path.parent().is_some_and(|d| self.leaves_out(d))
                || (path.is_dir() && self.leaves_out(path)))
    }

    /// Whether git leaves out the folder `dir`, itself or through a parent.
    pub fn leaves_out(&mut self, dir: &Path) -> bool {
        let Some(top) = self.top.clone() else {
            return false;
        };
        if dir == top || !dir.starts_with(&top) {
            return false;
        }
        if let Some(known) = self.dirs.get(dir) {
            return *known;
        }
        // Nothing inside an ignored folder can be brought back.
        let out = dir.parent().is_some_and(|d| self.leaves_out(d)) || self.matches(dir, &top);
        self.dirs.insert(dir.to_path_buf(), out);
        out
    }

    /// Whether a rule names `dir`; the closest `.gitignore` decides.
    fn matches(&mut self, dir: &Path, top: &Path) -> bool {
        for d in dir.ancestors().skip(1).take_while(|d| d.starts_with(top)) {
            let rules = self
                .rules
                .entry(d.to_path_buf())
                .or_insert_with(|| Gitignore::new(d.join(".gitignore")).0);
            match rules.matched(dir, true) {
                Match::Ignore(_) => return true,
                Match::Whitelist(_) => return false,
                Match::None => {}
            }
        }
        false
    }

    /// Whether `rel` (a path below `root`, with `/` or `\`) is in a folder the project walk
    /// leaves out that a `.gitignore` alone wouldn't: one of `IGNORED_DIRS`, or an output folder
    /// git ignores, tagged as a cache or outside a repository (`skipped_by_name`). A build
    /// writing in `target/` sends thousands of these; each folder is looked at once until
    /// `forget`. Only the part below `root` counts: a project under `D:\dist\app` is walked.
    pub fn skips(&mut self, root: &Path, rel: &str) -> bool {
        let mut dir = root.to_path_buf();
        for name in rel.split(['/', '\\']).filter(|n| !n.is_empty()) {
            dir.push(name);
            if IGNORED_DIRS.contains(&name) {
                return true;
            }
            if !OUTPUT_DIRS.contains(&name) {
                continue;
            }
            let skipped = match self.output.get(&dir) {
                Some(known) => *known,
                None => {
                    let s = skipped_by_name(&dir).is_some() || self.leaves_out(&dir);
                    self.output.insert(dir.clone(), s);
                    s
                }
            };
            if skipped {
                return true;
            }
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flags_secret_files() {
        for p in [
            ".env",
            ".env.local",
            "certs/server.pem",
            "nyxs.key",
            "id_rsa",
            "id_ed25519.pub",
            ".npmrc",
        ] {
            assert!(is_secret_file(Path::new(p)), "{p}");
        }
        for p in [
            ".env.example",
            "src/main.rs",
            "README.md",
            "keys.ts",
            "package.json",
        ] {
            assert!(!is_secret_file(Path::new(p)), "{p}");
        }
    }

    #[test]
    fn output_folders_are_skipped_one_path_at_a_time_as_the_walk_does() {
        let root = std::env::temp_dir().join(format!("nyxs-walk-skips-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        for d in [
            ".git",
            "src/app/build",
            "web/dist",
            "target/debug",
            "node_modules/x",
        ] {
            std::fs::create_dir_all(root.join(d)).unwrap();
        }
        std::fs::write(root.join("web/.gitignore"), "dist/\n").unwrap();
        std::fs::write(root.join("target/CACHEDIR.TAG"), "Signature\n").unwrap();
        let mut dirs = IgnoredDirs::of(&root);
        assert!(!dirs.skips(&root, "src/app/build/page.tsx"));
        assert!(dirs.skips(&root, "web/dist/bundle.js"));
        assert!(dirs.skips(&root, "target/debug/out.rs"));
        assert!(dirs.skips(&root, "node_modules/x/index.js"));
        assert!(!dirs.skips(&root, "web/src/a.ts"));
        // Outside a repository, by their names.
        std::fs::remove_dir_all(root.join(".git")).unwrap();
        let mut dirs = IgnoredDirs::of(&root);
        assert!(dirs.skips(&root, "src/app/build/page.tsx"));
        let _ = std::fs::remove_dir_all(&root);
    }
}
