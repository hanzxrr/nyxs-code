//! Bringing a sub-agent's patch back into the project, as a three-way merge per file.

use std::fs;
use std::path::{Path, PathBuf};

use super::git::{git, git_bytes, is_git_repo, repo_root};
use super::paths::{data_dir, unique_name};
use super::remote;

/// One file of a sub-agent's patch, read off its header. `--binary` implies `--full-index`, so
/// `base` and `theirs` are full blob ids, all in the object store the worktree shares with the project.
pub(super) struct FilePatch {
    pub(super) path: String,
    pub(super) base: Option<String>,
    pub(super) theirs: Option<String>,
    pub(super) binary: bool,
}

pub(super) fn parse_patch(patch: &str) -> Result<Vec<FilePatch>, String> {
    let mut files = Vec::new();
    let mut sections: Vec<Vec<&str>> = Vec::new();
    for line in patch.lines() {
        if line.starts_with("diff --git ") {
            sections.push(vec![line]);
        } else if let Some(cur) = sections.last_mut() {
            cur.push(line);
        }
    }
    for lines in sections {
        let rest = &lines[0]["diff --git ".len()..];
        // Without renames both sides name the same file: "a/<path> b/<path>".
        let n = rest.len().saturating_sub(5) / 2;
        let path = match (
            rest.get(..2),
            rest.get(2..2 + n),
            rest.get(2 + n..5 + n),
            rest.get(5 + n..),
        ) {
            (Some("a/"), Some(a), Some(" b/"), Some(b)) if a == b && rest.len() == 5 + 2 * n => {
                a.to_string()
            }
            _ => return Err(format!("Couldn't parse the header \"{}\"", lines[0])),
        };
        let mut ids: Option<(String, String)> = None;
        let mut binary = false;
        for l in &lines[1..] {
            if l.starts_with("@@") {
                break;
            }
            if l.starts_with("rename from") || l.starts_with("copy from") {
                return Err(format!("{path}: renamed"));
            }
            if l.starts_with("GIT binary patch") || l.starts_with("Binary files ") {
                binary = true;
            }
            if let Some(v) = l.strip_prefix("index ") {
                let range = v.split(' ').next().unwrap_or("");
                if let Some((a, b)) = range.split_once("..") {
                    ids = Some((a.to_string(), b.to_string()));
                }
            }
        }
        // Only the mode changed: there is no content to bring back.
        let Some((a, b)) = ids else { continue };
        let blob = |id: String| {
            if id.chars().all(|c| c == '0') {
                None
            } else {
                Some(id)
            }
        };
        files.push(FilePatch {
            path,
            base: blob(a),
            theirs: blob(b),
            binary,
        });
    }
    Ok(files)
}

/// A blob as it would be checked out at `path` (line endings and other filters applied), so it
/// compares byte for byte with the file on disk.
pub(super) fn blob_for(root: &Path, id: &str, path: &str) -> Result<Vec<u8>, String> {
    let path_arg = format!("--path={path}");
    match git_bytes(root, &["cat-file", "--filters", &path_arg, id])? {
        (0, bytes) => Ok(bytes),
        _ => Err(format!("{path}: version {id} is missing")),
    }
}

pub(super) enum Merged {
    Write(PathBuf, Vec<u8>),
    Delete(PathBuf),
}

/// What merging one file of a patch takes, from its three versions (None: not there): base is
/// what the agent started from, theirs what it left, ours the project's file now.
pub(super) enum FilePlan {
    /// The project already has the agent's version.
    Same,
    /// Only the agent changed it: write its version (None: delete the file).
    Take(Option<Vec<u8>>),
    /// Both changed it, in text: merge line by line.
    Merge {
        ours: Vec<u8>,
        base: Vec<u8>,
        theirs: Vec<u8>,
    },
    Conflict,
}

pub(super) fn plan_file(
    binary: bool,
    ours: Option<Vec<u8>>,
    base: Option<Vec<u8>>,
    theirs: Option<Vec<u8>>,
) -> FilePlan {
    if ours == theirs {
        return FilePlan::Same;
    }
    if ours == base {
        return FilePlan::Take(theirs);
    }
    // Both sides changed it: only two text versions of the same file can be merged line by line.
    match (ours, base, theirs) {
        (Some(ours), Some(base), Some(theirs)) if !binary => FilePlan::Merge { ours, base, theirs },
        _ => FilePlan::Conflict,
    }
}

/// A three-way merge per file, entirely in memory: base is the snapshot the agent started from,
/// theirs what it left, ours the project's file now, uncommitted edits included. `git apply --3way`
/// wants the file to match the index, and on a conflict writes markers into it (its `--check`
/// passes all the same), so it can't be used on the user's project.
pub(super) fn merge_patch(root: &Path, dir: &Path, patch: &str) -> Result<Vec<Merged>, String> {
    let conflict = |path: &str| {
        format!("{path}: the project changed on those same lines while the agent was running")
    };
    let mut out = Vec::new();
    for f in parse_patch(patch)? {
        let target = root.join(&f.path);
        let ours = fs::read(&target).ok();
        let base = f
            .base
            .as_deref()
            .map(|id| blob_for(root, id, &f.path))
            .transpose()?;
        let theirs = f
            .theirs
            .as_deref()
            .map(|id| blob_for(root, id, &f.path))
            .transpose()?;
        let (ours, base, theirs) = match plan_file(f.binary, ours, base, theirs) {
            FilePlan::Same => continue,
            FilePlan::Take(Some(bytes)) => {
                out.push(Merged::Write(target, bytes));
                continue;
            }
            FilePlan::Take(None) => {
                out.push(Merged::Delete(target));
                continue;
            }
            FilePlan::Conflict => return Err(conflict(&f.path)),
            FilePlan::Merge { ours, base, theirs } => (ours, base, theirs),
        };
        let stem = unique_name("merge", "tmp");
        let sides: Vec<PathBuf> = ["ours", "base", "theirs"]
            .iter()
            .map(|s| dir.join(format!("{s}-{stem}")))
            .collect();
        let merged = (|| {
            for (p, bytes) in sides.iter().zip([&ours, &base, &theirs]) {
                fs::write(p, bytes)
                    .map_err(|e| format!("Couldn't prepare the merge of {}: {e}", f.path))?;
            }
            let s: Vec<String> = sides
                .iter()
                .map(|p| p.to_string_lossy().to_string())
                .collect();
            git_bytes(
                root,
                &[
                    "merge-file",
                    "-p",
                    "-L",
                    "project",
                    "-L",
                    "base",
                    "-L",
                    "agent",
                    &s[0],
                    &s[1],
                    &s[2],
                ],
            )
        })();
        for p in &sides {
            let _ = fs::remove_file(p);
        }
        match merged? {
            (0, bytes) => out.push(Merged::Write(target, bytes)),
            _ => return Err(conflict(&f.path)),
        }
    }
    Ok(out)
}

/// Brings a sub-agent's patch back into the project, all or nothing: on a conflict nothing is
/// written and the patch is kept for review. `dry_run` only checks, so the caller can record the
/// files' "before" knowing the apply will go through.
pub(super) fn apply_patch(workspace: &str, patch: &str, dry_run: bool) -> Result<(), String> {
    if let Some(r) = crate::remote::parse(workspace) {
        return remote::apply_patch(&r, patch, dry_run);
    }
    if patch.trim().is_empty() {
        return Ok(());
    }
    if !is_git_repo(workspace) {
        return Err("The workspace isn't a git repository.".into());
    }
    let root = repo_root(Path::new(workspace));
    let dir = data_dir(Path::new(workspace))?;
    let tmp = dir.join(unique_name("apply", "patch"));
    let patch = if patch.ends_with('\n') {
        patch.to_string()
    } else {
        format!("{patch}\n")
    };
    fs::write(&tmp, &patch).map_err(|e| format!("Couldn't write the patch: {e}"))?;
    let tmp_str = tmp.to_string_lossy().to_string();

    // Plain apply goes by context and works over the user's uncommitted edits, the usual case. When
    // the project moved on in those spots (the user, or another agent merged first), merge per file.
    let plan = if git(
        &root,
        &["apply", "--check", "--whitespace=nowarn", &tmp_str],
    )
    .is_ok()
    {
        Ok(None)
    } else {
        merge_patch(&root, &dir, &patch).map(Some)
    };
    let written = match plan {
        Ok(_) if dry_run => Ok(()),
        Ok(None) => git(&root, &["apply", "--whitespace=nowarn", &tmp_str]).map(|_| ()),
        Ok(Some(merged)) => {
            for m in merged {
                let res = match m {
                    Merged::Write(p, bytes) => p
                        .parent()
                        .map_or(Ok(()), fs::create_dir_all)
                        .and_then(|_| fs::write(&p, bytes))
                        .map_err(|e| format!("Couldn't write {}: {e}", p.to_string_lossy())),
                    Merged::Delete(p) => fs::remove_file(&p)
                        .map_err(|e| format!("Couldn't delete {}: {e}", p.to_string_lossy())),
                };
                if let Err(e) = res {
                    let _ = fs::remove_file(&tmp);
                    return Err(format!(
                        "the sub-agent's patch was only partly applied: {e}"
                    ));
                }
            }
            Ok(())
        }
        Err(reason) => {
            // A name of its own: with several agents failing, a shared one kept only the last patch.
            let kept = dir.join(unique_name("apply-failed", "patch"));
            let _ = fs::rename(&tmp, &kept);
            return Err(format!(
                "The sub-agent's patch couldn't be applied ({reason}). The project was left as it was; the patch is saved at {} for manual review.",
                kept.to_string_lossy()
            ));
        }
    };
    let _ = fs::remove_file(&tmp);
    written
}

#[tauri::command(async)]
pub fn worktree_check_patch(workspace: String, patch: String) -> Result<(), String> {
    apply_patch(&workspace, &patch, true)
}

#[tauri::command(async)]
pub fn worktree_apply_patch(workspace: String, patch: String) -> Result<(), String> {
    apply_patch(&workspace, &patch, false)
}
