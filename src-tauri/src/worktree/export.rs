//! A sub-agent's work as a patch that keeps every byte.

use std::fs;
use std::path::Path;

use super::git::{git, git_raw_bytes};
use super::paths::{data_dir, sanitize_id, unique_name, worktree_path};
use super::remote;

/// The files whose part of `patch` isn't UTF-8 (text in Latin-1, Shift_JIS…), named as in
/// their `--- a/` or `+++ b/` line.
pub(super) fn non_utf8_files(patch: &[u8]) -> Vec<String> {
    let mut starts: Vec<usize> = Vec::new();
    for (i, w) in patch.windows(11).enumerate() {
        if w == b"diff --git " && (i == 0 || patch[i - 1] == b'\n') {
            starts.push(i);
        }
    }
    let mut files = Vec::new();
    for (n, &start) in starts.iter().enumerate() {
        let end = starts.get(n + 1).copied().unwrap_or(patch.len());
        let section = &patch[start..end];
        if std::str::from_utf8(section).is_ok() {
            continue;
        }
        let name = section.split(|&b| b == b'\n').find_map(|line| {
            let line = line.strip_suffix(b"\r").unwrap_or(line);
            line.strip_prefix(b"+++ b/")
                .or_else(|| line.strip_prefix(b"--- a/"))
        });
        if let Some(name) = name {
            files.push(String::from_utf8_lossy(name).into_owned());
        }
    }
    files
}

/// A gitattributes file that makes git treat `files` as binary (`-diff`), so `diff --binary`
/// writes them as base85 binary patches, which keep every byte.
pub(super) fn binary_attributes(files: &[String]) -> String {
    files
        .iter()
        .map(|f| {
            let quoted = f.replace('\\', "\\\\").replace('"', "\\\"");
            format!("\"/{quoted}\" -diff\n")
        })
        .collect()
}

/// The text of a patch `run` exports (`run(None)`), as UTF-8 that keeps every byte: if a file
/// in it isn't UTF-8, it's exported again (`run(Some(attributes))`) with those files as binary.
pub(super) fn utf8_patch(
    run: impl Fn(Option<&str>) -> Result<Vec<u8>, String>,
) -> Result<String, String> {
    let bytes = run(None)?;
    let bytes = match String::from_utf8(bytes) {
        Ok(text) => return Ok(text),
        Err(e) => e.into_bytes(),
    };
    let files = non_utf8_files(&bytes);
    let again = run(Some(&binary_attributes(&files)))?;
    String::from_utf8(again).map_err(|_| {
        format!(
            "The sub-agent's changes to {} aren't UTF-8 text and couldn't be exported as binary.",
            files.join(", ")
        )
    })
}

#[tauri::command(async)]
pub fn worktree_export_patch(
    workspace: String,
    id: String,
    location: Option<String>,
) -> Result<String, String> {
    if let Some(r) = crate::remote::parse(&workspace) {
        return remote::export_patch(&r, &id, location.as_deref());
    }
    let path = worktree_path(&workspace, &id, location.as_deref());
    if !path.exists() {
        return Err(format!(
            "The worktree '{}' doesn't exist.",
            sanitize_id(&id)
        ));
    }

    git(&path, &["add", "-A"])?;

    // Unquoted paths (accents, spaces) so the caller can read the changed files off the headers, and
    // no rename detection: every file is an add, a delete or a change, which the merge can handle.
    let diff = ["diff", "--cached", "--binary", "--no-renames"];
    let attrs_dir = data_dir(Path::new(&workspace))?;
    let patch = utf8_patch(|attributes| {
        let mut args = vec!["-c", "core.quotePath=false"];
        let Some(attributes) = attributes else {
            args.extend(diff);
            return git_raw_bytes(&path, &args);
        };
        let file = attrs_dir.join(unique_name("worktree-attributes", "txt"));
        fs::write(&file, attributes)
            .map_err(|e| format!("Couldn't write the attributes for the patch: {e}"))?;
        let setting = format!(
            "core.attributesFile={}",
            file.to_string_lossy().replace('\\', "/")
        );
        args.extend(["-c", &setting]);
        args.extend(diff);
        let out = git_raw_bytes(&path, &args);
        let _ = fs::remove_file(&file);
        out
    });

    let _ = git(&path, &["reset", "-q"]);
    patch
}
