//! Artifacts ("Artefactos"): pages the agent makes (documents, slides, sheets, designs, data,
//! whiteboards) that live outside any repo. Machine state of the app:
//! `<app data>/artifacts/<id>/` holds `artifact.json` (the frontend's metadata, kept whole),
//! `index.html` (the current page), `versions/<n>.html` (every version) and `thumb.png`; the
//! folders they're sorted into are `<app data>/artifacts/folders.json`.
//!
//! The pages are served to the app's sandboxed iframes on the preview protocol at
//! `/__nyxs/artifact/<id>[/v/<n>][/canvas]`, like the chat's visuals (`mockup.rs`).

use super::*;

const MAX_META_BYTES: usize = 256 * 1024;
const MAX_PAGE_BYTES: usize = 5 * 1024 * 1024;
const MAX_THUMB_BYTES: usize = 2 * 1024 * 1024;
const MAX_FOLDERS_BYTES: usize = 256 * 1024;
/// The oldest versions go once an artifact has more.
const MAX_VERSIONS: u32 = 100;

const META_FILE: &str = "artifact.json";
const PAGE_FILE: &str = "index.html";
const THUMB_FILE: &str = "thumb.png";
const FOLDERS_FILE: &str = "folders.json";
const VERSIONS_DIR: &str = "versions";

pub(crate) const ARTIFACT_PATH: &str = "/__nyxs/artifact/";

/// `~/.nyxs[/accounts/<uid>]/artifacts`. Tests point `NYXS_PROJECTS_ROOT` at a temp folder.
pub(crate) fn artifacts_root() -> Result<PathBuf, String> {
    match std::env::var("NYXS_PROJECTS_ROOT") {
        Ok(p) if !p.is_empty() => Ok(PathBuf::from(p).join(".artifacts")),
        _ => Ok(account_scoped(home_dir()?.join(".nyxs")).join("artifacts")),
    }
}

/// An artifact id as a folder name: only ids the app makes (letters, digits, `-`, `_`).
fn checked_id(id: &str) -> Result<&str, String> {
    if id.is_empty() || id.len() > 80 || safe_component(id) != id {
        return Err(format!("Invalid artifact id: {id}"));
    }
    Ok(id)
}

fn dir_in(root: &Path, id: &str) -> Result<PathBuf, String> {
    Ok(root.join(checked_id(id)?))
}

fn is_object(json: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(json).is_ok_and(|v| v.is_object())
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactEntry {
    /// The artifact's metadata, as the frontend saved it.
    meta: String,
    /// Whether it has a thumbnail (`/__nyxs/artifact/<id>/thumb.png`).
    thumb: bool,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactVersion {
    version: u32,
    /// When it was written, in ms since the epoch.
    at: u64,
}

fn list_in(root: &Path) -> Result<Vec<ArtifactEntry>, String> {
    let entries = match fs::read_dir(root) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Couldn't list the artifacts: {e}")),
    };
    let mut dirs: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    dirs.sort();
    let mut out = Vec::new();
    for dir in dirs {
        // A folder without valid metadata (half-deleted, hand-edited) isn't shown.
        let Ok(meta) = fs::read_to_string(dir.join(META_FILE)) else {
            continue;
        };
        if !is_object(&meta) {
            log::warn!("artifacts: {} has no valid metadata", dir.display());
            continue;
        }
        out.push(ArtifactEntry {
            meta,
            thumb: dir.join(THUMB_FILE).is_file(),
        });
    }
    Ok(out)
}

fn save_meta_in(root: &Path, id: &str, json: &str) -> Result<(), String> {
    let dir = dir_in(root, id)?;
    if json.len() > MAX_META_BYTES {
        return Err("The artifact's details are too large to save".into());
    }
    if !is_object(json) {
        return Err("An artifact's details must be a JSON object".into());
    }
    fs::create_dir_all(&dir).map_err(|e| format!("Couldn't create the artifact's folder: {e}"))?;
    text_io::write_atomic(&dir.join(META_FILE), json.as_bytes())
        .map_err(|e| format!("Couldn't save the artifact: {e}"))
}

/// The versions on disk, oldest first.
fn versions_in(dir: &Path) -> Vec<(u32, PathBuf)> {
    let mut out: Vec<(u32, PathBuf)> = fs::read_dir(dir.join(VERSIONS_DIR))
        .map(|rd| {
            rd.flatten()
                .filter_map(|e| {
                    let path = e.path();
                    let n = path
                        .file_name()?
                        .to_str()?
                        .strip_suffix(".html")?
                        .parse::<u32>()
                        .ok()?;
                    Some((n, path))
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort_by_key(|(n, _)| *n);
    out
}

/// Writes `html` as the artifact's page and as its next version; answers that version.
fn write_page_in(root: &Path, id: &str, html: &str) -> Result<u32, String> {
    let dir = dir_in(root, id)?;
    if html.len() > MAX_PAGE_BYTES {
        return Err("The artifact is too large (5 MB at most)".into());
    }
    let versions_dir = dir.join(VERSIONS_DIR);
    fs::create_dir_all(&versions_dir)
        .map_err(|e| format!("Couldn't create the artifact's folder: {e}"))?;
    let existing = versions_in(&dir);
    let next = existing.last().map(|(n, _)| n + 1).unwrap_or(1);
    text_io::write_atomic(&versions_dir.join(format!("{next}.html")), html.as_bytes())
        .map_err(|e| format!("Couldn't save the artifact: {e}"))?;
    text_io::write_atomic(&dir.join(PAGE_FILE), html.as_bytes())
        .map_err(|e| format!("Couldn't save the artifact: {e}"))?;
    let keep = MAX_VERSIONS as usize;
    if existing.len() + 1 > keep {
        for (_, old) in existing.iter().take(existing.len() + 1 - keep) {
            let _ = fs::remove_file(old);
        }
    }
    Ok(next)
}

fn read_page_in(root: &Path, id: &str, version: Option<u32>) -> Result<String, String> {
    let dir = dir_in(root, id)?;
    let path = match version {
        Some(n) => dir.join(VERSIONS_DIR).join(format!("{n}.html")),
        None => dir.join(PAGE_FILE),
    };
    fs::read_to_string(&path).map_err(|e| match (e.kind(), version) {
        (std::io::ErrorKind::NotFound, Some(n)) => format!("The artifact has no version {n}"),
        (std::io::ErrorKind::NotFound, None) => format!("No artifact {id}"),
        _ => format!("Couldn't read the artifact: {e}"),
    })
}

fn list_versions_in(root: &Path, id: &str) -> Result<Vec<ArtifactVersion>, String> {
    let dir = dir_in(root, id)?;
    Ok(versions_in(&dir)
        .into_iter()
        .map(|(version, path)| ArtifactVersion {
            version,
            at: fs::metadata(&path)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0),
        })
        .collect())
}

fn delete_in(root: &Path, id: &str) -> Result<(), String> {
    let dir = dir_in(root, id)?;
    match fs::remove_dir_all(&dir) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Couldn't delete the artifact: {e}")),
    }
}

/// A copy's page and thumbnail; its metadata is the frontend's to write. Answers its version (1).
fn duplicate_in(root: &Path, from: &str, to: &str) -> Result<u32, String> {
    let page = read_page_in(root, from, None)?;
    let src = dir_in(root, from)?;
    let dest = dir_in(root, to)?;
    if dest.exists() {
        return Err(format!("An artifact {to} already exists"));
    }
    let version = write_page_in(root, to, &page)?;
    let thumb = src.join(THUMB_FILE);
    if thumb.is_file() {
        let _ = fs::copy(&thumb, dest.join(THUMB_FILE));
    }
    Ok(version)
}

fn save_thumb_in(root: &Path, id: &str, png_base64: &str) -> Result<(), String> {
    use base64::Engine;
    let dir = dir_in(root, id)?;
    if !dir.is_dir() {
        return Err(format!("No artifact {id}"));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.trim())
        .map_err(|_| "The thumbnail isn't valid base64".to_string())?;
    if bytes.len() > MAX_THUMB_BYTES || !bytes.starts_with(b"\x89PNG") {
        return Err("The thumbnail must be a PNG under 2 MB".into());
    }
    text_io::write_atomic(&dir.join(THUMB_FILE), &bytes)
        .map_err(|e| format!("Couldn't save the thumbnail: {e}"))
}

fn read_folders_in(root: &Path) -> Result<String, String> {
    match fs::read_to_string(root.join(FOLDERS_FILE)) {
        Ok(text) => Ok(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok("[]".into()),
        Err(e) => Err(format!("Couldn't read the artifact folders: {e}")),
    }
}

fn write_folders_in(root: &Path, json: &str) -> Result<(), String> {
    if json.len() > MAX_FOLDERS_BYTES {
        return Err("Too many folders".into());
    }
    if !serde_json::from_str::<serde_json::Value>(json).is_ok_and(|v| v.is_array()) {
        return Err("The folders must be a JSON array".into());
    }
    fs::create_dir_all(root).map_err(|e| format!("Couldn't create the artifacts folder: {e}"))?;
    text_io::write_atomic(&root.join(FOLDERS_FILE), json.as_bytes())
        .map_err(|e| format!("Couldn't save the artifact folders: {e}"))
}

/// What the preview protocol answers for `/__nyxs/artifact/...`: `None` for any other path.
/// `<id>`, `<id>/v/<n>` and `<id>/b/<board>` are pages (the artifact's, one of its versions, an
/// artboard of its design); `.../canvas` is the same with the canvas's tools, `.../edit` with the
/// design editor's engine; `<id>/thumb.png` is the thumbnail.
fn response_in(root: &Path, path: &str) -> Option<(u16, &'static str, Vec<u8>)> {
    let rest = path.strip_prefix(ARTIFACT_PATH)?.trim_end_matches('/');
    let not_found = || {
        Some((
            404,
            "text/plain; charset=utf-8",
            b"Artifact not found".to_vec(),
        ))
    };
    let (rest, mode) = if let Some(r) = rest.strip_suffix("/canvas") {
        (r, Mode::Canvas)
    } else if let Some(r) = rest.strip_suffix("/edit") {
        (r, Mode::Edit)
    } else {
        (rest, Mode::Plain)
    };
    let mut parts = rest.split('/');
    let id = parts.next().unwrap_or_default();
    if checked_id(id).is_err() {
        return not_found();
    }
    let html = match (parts.next(), parts.next(), parts.next()) {
        (None, _, _) => read_page_in(root, id, None),
        (Some("thumb.png"), None, _) if mode == Mode::Plain => {
            return match fs::read(root.join(id).join(THUMB_FILE)) {
                Ok(bytes) => Some((200, "image/png", bytes)),
                Err(_) => not_found(),
            };
        }
        // A picture or video placed on the canvas or in an artboard (assets/).
        (Some(ASSETS_DIR), Some(name), None) if mode == Mode::Plain => {
            return match checked_asset(name).and_then(|n| {
                fs::read(root.join(id).join(ASSETS_DIR).join(n)).map_err(|e| e.to_string())
            }) {
                Ok(bytes) => Some((200, asset_mime(name), bytes)),
                Err(_) => not_found(),
            };
        }
        (Some("v"), Some(n), None) => match n.parse::<u32>() {
            Ok(n) => read_page_in(root, id, Some(n)),
            Err(_) => return not_found(),
        },
        (Some("b"), Some(board), None) => read_board_in(root, id, board),
        _ => return not_found(),
    };
    let Ok(html) = html else {
        return not_found();
    };
    let page = super::mockup::with_theme(&super::mockup::as_page(&html), "");
    // The editor may place an instance on any page; elsewhere only pages holding one need it.
    // The components' pages go in the page itself: an artboard's sandboxed frame can't fetch.
    let page = if mode == Mode::Edit || html.contains("<dc-import") {
        let sources = component_sources(root, id);
        at_body_end(
            &page,
            &format!("<script type=\"application/json\" data-nyxs-editor data-nyxs-components>{sources}</script><script data-nyxs-editor>{COMPONENTS_JS}</script>"),
        )
    } else {
        page
    };
    let page = match mode {
        Mode::Plain => page,
        Mode::Canvas => super::mockup::canvas_page(&page),
        Mode::Edit => edit_page(&page),
    };
    Some((200, "text/html; charset=utf-8", page.into_bytes()))
}

#[derive(PartialEq, Clone, Copy)]
enum Mode {
    Plain,
    Canvas,
    Edit,
}

/// The design editor's engine (selection, styles, the element menu) for an artboard's page, at
/// the end of its body so it runs after the page's own markup is there.
const EDITOR_JS: &str = include_str!("artifact_editor.js");

/// The pages of the design's components (artboards marked `component`), by title, as JSON safe
/// inside a `<script>`; `{}` when it has none. Up to 4 MB of them.
fn component_sources(root: &Path, id: &str) -> String {
    let mut out = serde_json::Map::new();
    let design = read_design_in(root, id).unwrap_or_default();
    let Ok(doc) = serde_json::from_str::<serde_json::Value>(&design) else {
        return "{}".into();
    };
    let mut total = 0;
    let pages = doc
        .get("pages")
        .and_then(|p| p.as_array())
        .cloned()
        .unwrap_or_default();
    for item in pages
        .iter()
        .filter_map(|p| p.get("items")?.as_array())
        .flatten()
    {
        let is_component = item.get("kind").and_then(|k| k.as_str()) == Some("artboard")
            && item.get("component").and_then(|c| c.as_bool()) == Some(true);
        let (Some(title), Some(board)) = (
            item.get("title").and_then(|t| t.as_str()),
            item.get("id").and_then(|b| b.as_str()),
        ) else {
            continue;
        };
        if !is_component || out.contains_key(title) {
            continue;
        }
        let html = if item.get("source").and_then(|s| s.as_str()) == Some("main") {
            read_page_in(root, id, None)
        } else {
            read_board_in(root, id, board)
        };
        let Ok(html) = html else { continue };
        total += html.len();
        if total > 4 * 1024 * 1024 {
            break;
        }
        out.insert(title.to_string(), serde_json::Value::String(html));
    }
    serde_json::Value::Object(out)
        .to_string()
        .replace("</", r"<\/")
}

/// Draws the design's component instances (`<dc-import>`) in a page, in every mode.
const COMPONENTS_JS: &str = include_str!("artifact_components.js");

fn at_body_end(page: &str, script: &str) -> String {
    let mut out = page.to_string();
    match out.rfind("</body>") {
        Some(at) => out.insert_str(at, script),
        None => out.push_str(script),
    }
    out
}

/// Records the page's script errors from its first line, for the editor's error notice.
const ERRORS_JS: &str = include_str!("artifact_errors.js");

/// Where a script that must run before the page's own goes: right after `<head>`, else after
/// `<html>` or the doctype (never before it: that's quirks mode), else at the very start.
fn head_start(page: &str) -> usize {
    let lower = page.to_ascii_lowercase();
    let lower = lower.as_bytes();
    super::preview::after_open_tag(lower, b"head")
        .or_else(|| super::preview::after_open_tag(lower, b"html"))
        .or_else(|| super::preview::after_open_tag(lower, b"!doctype"))
        .unwrap_or(0)
}

fn edit_page(page: &str) -> String {
    let mut out = at_body_end(
        page,
        &format!("<script data-nyxs-editor>{EDITOR_JS}</script>"),
    );
    out.insert_str(
        head_start(&out),
        &format!("<script data-nyxs-editor>{ERRORS_JS}</script>"),
    );
    out
}

const DESIGN_FILE: &str = "design.json";
const BOARDS_DIR: &str = "boards";
const MAX_DESIGN_BYTES: usize = 8 * 1024 * 1024;

/// A board id as a file name, like an artifact's.
fn checked_board(board: &str) -> Result<&str, String> {
    if board.is_empty() || board.len() > 80 || safe_component(board) != board {
        return Err(format!("Invalid artboard id: {board}"));
    }
    Ok(board)
}

/// The artifact's design document (its pages and what's on the canvas), as the frontend saved
/// it; empty when it has none yet.
fn read_design_in(root: &Path, id: &str) -> Result<String, String> {
    match fs::read_to_string(dir_in(root, id)?.join(DESIGN_FILE)) {
        Ok(text) => Ok(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(format!("Couldn't read the design: {e}")),
    }
}

fn write_design_in(root: &Path, id: &str, json: &str) -> Result<(), String> {
    let dir = dir_in(root, id)?;
    if json.len() > MAX_DESIGN_BYTES {
        return Err("The design is too large to save".into());
    }
    if !is_object(json) {
        return Err("A design must be a JSON object".into());
    }
    if !dir.is_dir() {
        return Err(format!("No artifact {id}"));
    }
    text_io::write_atomic(&dir.join(DESIGN_FILE), json.as_bytes())
        .map_err(|e| format!("Couldn't save the design: {e}"))
}

const ASSETS_DIR: &str = "assets";
const MAX_ASSET_BYTES: usize = 20 * 1024 * 1024;
const ASSET_KINDS: [(&str, &str); 10] = [
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("gif", "image/gif"),
    ("webp", "image/webp"),
    ("avif", "image/avif"),
    ("svg", "image/svg+xml"),
    ("mp4", "video/mp4"),
    ("webm", "video/webm"),
    ("mov", "video/quicktime"),
];

/// An asset's file name: a plain stem (letters, digits, `-`, `_`) and a picture or video
/// extension, so it can't leave `assets/` or be served as a page.
fn checked_asset(name: &str) -> Result<&str, String> {
    let ok = name.rsplit_once('.').is_some_and(|(stem, ext)| {
        !stem.is_empty()
            && stem.len() <= 80
            && safe_component(stem) == stem
            && ASSET_KINDS.iter().any(|(e, _)| e.eq_ignore_ascii_case(ext))
    });
    if ok {
        Ok(name)
    } else {
        Err(format!("Invalid asset name: {name}"))
    }
}

fn asset_mime(name: &str) -> &'static str {
    let ext = name.rsplit_once('.').map(|(_, e)| e).unwrap_or_default();
    ASSET_KINDS
        .iter()
        .find(|(e, _)| e.eq_ignore_ascii_case(ext))
        .map(|(_, m)| *m)
        .unwrap_or("application/octet-stream")
}

fn write_asset_in(root: &Path, id: &str, name: &str, bytes: &[u8]) -> Result<(), String> {
    let dir = dir_in(root, id)?;
    if bytes.len() > MAX_ASSET_BYTES {
        return Err("The file is too large (20 MB at most)".into());
    }
    if !dir.is_dir() {
        return Err(format!("No artifact {id}"));
    }
    let assets = dir.join(ASSETS_DIR);
    fs::create_dir_all(&assets).map_err(|e| format!("Couldn't save the file: {e}"))?;
    text_io::write_atomic(&assets.join(checked_asset(name)?), bytes)
        .map_err(|e| format!("Couldn't save the file: {e}"))
}

fn read_board_in(root: &Path, id: &str, board: &str) -> Result<String, String> {
    let path = dir_in(root, id)?
        .join(BOARDS_DIR)
        .join(format!("{}.html", checked_board(board)?));
    fs::read_to_string(&path).map_err(|_| format!("No artboard {board}"))
}

fn write_board_in(root: &Path, id: &str, board: &str, html: &str) -> Result<(), String> {
    let dir = dir_in(root, id)?;
    if html.len() > MAX_PAGE_BYTES {
        return Err("The artboard is too large (5 MB at most)".into());
    }
    if !dir.is_dir() {
        return Err(format!("No artifact {id}"));
    }
    let boards = dir.join(BOARDS_DIR);
    fs::create_dir_all(&boards).map_err(|e| format!("Couldn't save the artboard: {e}"))?;
    text_io::write_atomic(
        &boards.join(format!("{}.html", checked_board(board)?)),
        html.as_bytes(),
    )
    .map_err(|e| format!("Couldn't save the artboard: {e}"))
}

fn delete_board_in(root: &Path, id: &str, board: &str) -> Result<(), String> {
    let path = dir_in(root, id)?
        .join(BOARDS_DIR)
        .join(format!("{}.html", checked_board(board)?));
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Couldn't delete the artboard: {e}")),
    }
}

/// The preview protocol's answer for an artifact path, if `path` is one.
pub(crate) fn artifact_response(path: &str) -> Option<(u16, &'static str, Vec<u8>)> {
    if !path.starts_with(ARTIFACT_PATH) {
        return None;
    }
    let root = artifacts_root().ok()?;
    response_in(&root, path)
}

#[tauri::command(async)]
pub fn nyxs_artifacts_list() -> Result<Vec<ArtifactEntry>, String> {
    list_in(&artifacts_root()?)
}

#[tauri::command(async)]
pub fn nyxs_artifact_save_meta(id: String, json: String) -> Result<(), String> {
    save_meta_in(&artifacts_root()?, &id, &json)
}

#[tauri::command(async)]
pub fn nyxs_artifact_write(id: String, html: String) -> Result<u32, String> {
    write_page_in(&artifacts_root()?, &id, &html)
}

#[tauri::command(async)]
pub fn nyxs_artifact_read(id: String, version: Option<u32>) -> Result<String, String> {
    read_page_in(&artifacts_root()?, &id, version)
}

#[tauri::command(async)]
pub fn nyxs_artifact_versions(id: String) -> Result<Vec<ArtifactVersion>, String> {
    list_versions_in(&artifacts_root()?, &id)
}

#[tauri::command(async)]
pub fn nyxs_artifact_delete(id: String) -> Result<(), String> {
    delete_in(&artifacts_root()?, &id)
}

#[tauri::command(async)]
pub fn nyxs_artifact_duplicate(from: String, to: String) -> Result<u32, String> {
    duplicate_in(&artifacts_root()?, &from, &to)
}

#[tauri::command(async)]
pub fn nyxs_artifact_save_thumb(id: String, png: String) -> Result<(), String> {
    save_thumb_in(&artifacts_root()?, &id, &png)
}

/// Saves the artifact's current page as a standalone HTML file where the user chose.
#[tauri::command(async)]
pub fn nyxs_artifact_export(id: String, path: String) -> Result<(), String> {
    let html = read_page_in(&artifacts_root()?, &id, None)?;
    fs::write(&path, super::mockup::as_page(&html))
        .map_err(|e| format!("Couldn't save {path}: {e}"))
}

#[tauri::command(async)]
pub fn nyxs_artifact_design_read(id: String) -> Result<String, String> {
    read_design_in(&artifacts_root()?, &id)
}

#[tauri::command(async)]
pub fn nyxs_artifact_design_write(id: String, json: String) -> Result<(), String> {
    write_design_in(&artifacts_root()?, &id, &json)
}

#[tauri::command(async)]
pub fn nyxs_artifact_board_read(id: String, board: String) -> Result<String, String> {
    read_board_in(&artifacts_root()?, &id, &board)
}

#[tauri::command(async)]
pub fn nyxs_artifact_board_write(id: String, board: String, html: String) -> Result<(), String> {
    write_board_in(&artifacts_root()?, &id, &board, &html)
}

/// Saves a picture or video dropped or pasted into a design, served at
/// `/__nyxs/artifact/<id>/assets/<name>`.
#[tauri::command(async)]
pub fn nyxs_artifact_asset_write(id: String, name: String, base64: String) -> Result<(), String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64.as_bytes())
        .map_err(|_| "The file couldn't be read".to_string())?;
    write_asset_in(&artifacts_root()?, &id, &name, &bytes)
}

/// A picture saved in a design, as base64 (an export puts it in its zip).
#[tauri::command(async)]
pub fn nyxs_artifact_asset_read(id: String, name: String) -> Result<String, String> {
    use base64::Engine;
    let path = dir_in(&artifacts_root()?, &id)?
        .join(ASSETS_DIR)
        .join(checked_asset(&name)?);
    let bytes = fs::read(path).map_err(|_| format!("No file {name}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[tauri::command(async)]
pub fn nyxs_artifact_board_delete(id: String, board: String) -> Result<(), String> {
    delete_board_in(&artifacts_root()?, &id, &board)
}

/// A picture, font or stylesheet an artboard's page uses, for drawing it as an image: its type
/// and its bytes as base64.
#[derive(serde::Serialize)]
pub struct DesignResource {
    mime: String,
    base64: String,
}

/// The largest resource an image export takes in (15 MB).
const RESOURCE_MAX: usize = 15 * 1024 * 1024;

/// The page path a preview URL names, when it's one of an artifact's files (not a page).
fn artifact_file_path(url: &str) -> Option<String> {
    let rest = url
        .strip_prefix("http://nyxspreview.localhost")
        .or_else(|| url.strip_prefix("nyxspreview://localhost"))?;
    let path = rest.split(['?', '#']).next().unwrap_or("");
    (path.starts_with(ARTIFACT_PATH) && path.contains("/assets/")).then(|| path.to_string())
}

/// Fetches what an artboard's page uses (an artifact's file, or an https address), so a picture
/// of the page can be drawn without showing it on screen: the page itself can't read it.
#[tauri::command]
pub async fn nyxs_design_fetch_resource(url: String) -> Result<DesignResource, String> {
    use base64::Engine;
    let encode = |mime: &str, bytes: &[u8]| DesignResource {
        mime: mime.split(';').next().unwrap_or("").trim().to_string(),
        base64: base64::engine::general_purpose::STANDARD.encode(bytes),
    };
    if let Some(path) = artifact_file_path(&url) {
        let path = path.clone();
        let (status, mime, body) =
            tauri::async_runtime::spawn_blocking(move || artifact_response(&path))
                .await
                .map_err(|e| e.to_string())?
                .ok_or("Not an artifact's file")?;
        if status != 200 || body.len() > RESOURCE_MAX {
            return Err(format!("{url} isn't available"));
        }
        return Ok(encode(mime, &body));
    }
    if !url.starts_with("https://") {
        return Err("Only an artifact's files and https addresses are fetched.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Couldn't fetch {url}: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("{url} returned HTTP {}", res.status()));
    }
    let mime = res
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    let bytes = res.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() > RESOURCE_MAX {
        return Err(format!("{url} is too large"));
    }
    Ok(encode(&mime, &bytes))
}

/// One file of a zip export: its name in the zip, and its text or its bytes as base64.
#[derive(serde::Deserialize)]
pub struct ZipEntry {
    name: String,
    text: Option<String>,
    base64: Option<String>,
}

/// The bytes of a zip holding `files` (names are kept inside the zip: no `..`, no root).
fn zip_bytes(files: &[ZipEntry]) -> Result<Vec<u8>, String> {
    use base64::Engine;
    use std::io::Write;
    let mut out = std::io::Cursor::new(Vec::new());
    {
        let mut zip = zip::ZipWriter::new(&mut out);
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for f in files {
            let name = f.name.replace('\\', "/");
            if name.is_empty() || name.starts_with('/') || name.split('/').any(|p| p == "..") {
                return Err(format!("Invalid file name in the zip: {name}"));
            }
            let bytes = match (&f.text, &f.base64) {
                (Some(t), _) => t.as_bytes().to_vec(),
                (None, Some(b)) => base64::engine::general_purpose::STANDARD
                    .decode(b.trim())
                    .map_err(|_| format!("{name} isn't valid base64"))?,
                (None, None) => Vec::new(),
            };
            zip.start_file(name, opts).map_err(|e| e.to_string())?;
            zip.write_all(&bytes).map_err(|e| e.to_string())?;
        }
        zip.finish().map_err(|e| e.to_string())?;
    }
    Ok(out.into_inner())
}

/// Writes a zip export (an artboard as a web page, the whole project) at `path`.
#[tauri::command(async)]
pub fn nyxs_artifact_save_zip(path: String, files: Vec<ZipEntry>) -> Result<(), String> {
    let bytes = zip_bytes(&files)?;
    fs::write(&path, bytes).map_err(|e| format!("Couldn't save {path}: {e}"))
}

const MAX_GENERATED_IMAGE_BYTES: usize = 25 * 1024 * 1024;

/// `~/.nyxs[/accounts/<uid>]/generated-images`: the pictures the image tool makes. Machine state
/// like the artifacts, so it stays out of the user's projects; the chat offers to save a copy
/// wherever they want. Tests point `NYXS_PROJECTS_ROOT` at a temp folder.
fn generated_images_root() -> Result<PathBuf, String> {
    match std::env::var("NYXS_PROJECTS_ROOT") {
        Ok(p) if !p.is_empty() => Ok(PathBuf::from(p).join(".generated-images")),
        _ => Ok(account_scoped(home_dir()?.join(".nyxs")).join("generated-images")),
    }
}

fn save_generated_image_in(root: &Path, data: &str, ext: &str) -> Result<String, String> {
    use base64::Engine;
    let ext = ext.trim().trim_start_matches('.').to_ascii_lowercase();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp") {
        return Err(format!("Unsupported image type: {ext}"));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.trim())
        .map_err(|_| "The image isn't valid base64".to_string())?;
    if bytes.is_empty() || bytes.len() > MAX_GENERATED_IMAGE_BYTES {
        return Err("The image is empty or too large".to_string());
    }
    fs::create_dir_all(root).map_err(|e| format!("Couldn't create {}: {e}", root.display()))?;
    // Milliseconds plus the nanoseconds' low bits: two pictures made in the same turn don't collide.
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let name = format!(
        "image-{}-{:05x}.{ext}",
        now.as_millis(),
        now.subsec_nanos() & 0xfffff
    );
    let path = root.join(name);
    fs::write(&path, bytes).map_err(|e| format!("Couldn't save {}: {e}", path.display()))?;
    Ok(path.to_string_lossy().into_owned())
}

/// Saves a picture the image tool made (`data` is base64) and returns where it is.
#[tauri::command(async)]
pub fn nyxs_generated_image_save(data: String, ext: String) -> Result<String, String> {
    save_generated_image_in(&generated_images_root()?, &data, &ext)
}

/// Writes a file the user chose to save an export to (a PNG, a PDF). The bytes come as the raw
/// body with the path in `x-path` (bytes the page made: base64 cost its thread ~25 ms a MB), or
/// as `{ path, data }` with `data` in base64 (a picture that already is, like a capture's).
#[tauri::command(async)]
pub fn nyxs_artifact_save_bytes(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    const CMD: &str = "nyxs_artifact_save_bytes";
    let (path, bytes) = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => {
            let path = super::attachments::raw_header(&request, CMD, "x-path")?;
            (path, std::borrow::Cow::Borrowed(bytes.as_slice()))
        }
        tauri::ipc::InvokeBody::Json(args) => {
            use base64::Engine;
            let field = |k: &str| {
                args.get(k)
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| format!("{CMD} is missing {k}."))
            };
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(field("data")?.trim())
                .map_err(|_| "The file isn't valid base64".to_string())?;
            (field("path")?.to_string(), std::borrow::Cow::Owned(bytes))
        }
    };
    fs::write(&path, bytes).map_err(|e| format!("Couldn't save {path}: {e}"))
}

#[tauri::command(async)]
pub fn nyxs_artifact_folders_read() -> Result<String, String> {
    read_folders_in(&artifacts_root()?)
}

#[tauri::command(async)]
pub fn nyxs_artifact_folders_write(json: String) -> Result<(), String> {
    write_folders_in(&artifacts_root()?, &json)
}

#[cfg(test)]
mod resource_tests {
    use super::*;

    #[test]
    fn only_an_artifacts_files_are_read_from_the_preview() {
        assert_eq!(
            artifact_file_path(
                "http://nyxspreview.localhost/__nyxs/artifact/a1/assets/img.png?x=1"
            ),
            Some("/__nyxs/artifact/a1/assets/img.png".to_string())
        );
        assert_eq!(
            artifact_file_path("http://nyxspreview.localhost/__nyxs/artifact/a1/b/b1/edit"),
            None
        );
        assert_eq!(
            artifact_file_path("http://nyxspreview.localhost/project/file.png"),
            None
        );
        assert_eq!(
            artifact_file_path("https://example.com/__nyxs/artifact/a1/assets/x.png"),
            None
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Root(PathBuf);

    impl Root {
        fn new(name: &str) -> Self {
            let dir =
                std::env::temp_dir().join(format!("nyxs-artifacts-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Root(dir)
        }
    }

    impl Drop for Root {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

    #[test]
    fn saves_generated_images_under_their_own_folder() {
        let root = Root::new("generated");
        let dir = root.0.join("generated-images");
        let path = save_generated_image_in(&dir, PNG, ".PNG").unwrap();
        assert!(path.ends_with(".png"));
        assert!(Path::new(&path).starts_with(&dir));
        assert!(fs::read(&path).unwrap().starts_with(b"\x89PNG"));
        assert!(save_generated_image_in(&dir, PNG, "exe").is_err());
        assert!(save_generated_image_in(&dir, "not base64!", "png").is_err());
    }

    #[test]
    fn lists_only_artifacts_with_valid_details() {
        let root = Root::new("list");
        save_meta_in(&root.0, "a1", r#"{"id":"a1","name":"Plan"}"#).unwrap();
        fs::create_dir_all(root.0.join("broken")).unwrap();
        fs::write(root.0.join("broken").join(META_FILE), "nope").unwrap();
        let list = list_in(&root.0).unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].meta.contains("Plan"));
        assert!(!list[0].thumb);
        assert!(save_meta_in(&root.0, "a1", "[]").is_err());
        assert!(save_meta_in(&root.0, "../x", "{}").is_err());
    }

    #[test]
    fn every_write_is_a_new_version_and_old_ones_stay_readable() {
        let root = Root::new("versions");
        assert_eq!(write_page_in(&root.0, "a1", "<p>one</p>").unwrap(), 1);
        assert_eq!(write_page_in(&root.0, "a1", "<p>two</p>").unwrap(), 2);
        assert_eq!(read_page_in(&root.0, "a1", None).unwrap(), "<p>two</p>");
        assert_eq!(read_page_in(&root.0, "a1", Some(1)).unwrap(), "<p>one</p>");
        let versions: Vec<u32> = list_versions_in(&root.0, "a1")
            .unwrap()
            .iter()
            .map(|v| v.version)
            .collect();
        assert_eq!(versions, vec![1, 2]);
        assert!(read_page_in(&root.0, "a1", Some(9)).is_err());
    }

    #[test]
    fn keeps_at_most_the_newest_versions() {
        let root = Root::new("prune");
        for i in 0..(MAX_VERSIONS + 3) {
            write_page_in(&root.0, "a1", &format!("<p>{i}</p>")).unwrap();
        }
        let versions = list_versions_in(&root.0, "a1").unwrap();
        assert_eq!(versions.len(), MAX_VERSIONS as usize);
        assert_eq!(versions[0].version, 4);
    }

    #[test]
    fn duplicates_the_page_and_thumbnail_and_deletes_whole() {
        let root = Root::new("dup");
        save_meta_in(&root.0, "a1", "{}").unwrap();
        write_page_in(&root.0, "a1", "<p>x</p>").unwrap();
        write_page_in(&root.0, "a1", "<p>y</p>").unwrap();
        save_thumb_in(&root.0, "a1", PNG).unwrap();
        assert_eq!(duplicate_in(&root.0, "a1", "a2").unwrap(), 1);
        assert_eq!(read_page_in(&root.0, "a2", None).unwrap(), "<p>y</p>");
        assert!(root.0.join("a2").join(THUMB_FILE).is_file());
        assert!(duplicate_in(&root.0, "a1", "a2").is_err());
        delete_in(&root.0, "a1").unwrap();
        assert!(!root.0.join("a1").exists());
        delete_in(&root.0, "a1").unwrap();
    }

    #[test]
    fn thumbnails_must_be_png() {
        let root = Root::new("thumb");
        assert!(save_thumb_in(&root.0, "a1", PNG).is_err());
        save_meta_in(&root.0, "a1", "{}").unwrap();
        assert!(save_thumb_in(&root.0, "a1", "aGVsbG8=").is_err());
        save_thumb_in(&root.0, "a1", PNG).unwrap();
        assert!(list_in(&root.0).unwrap()[0].thumb);
    }

    #[test]
    fn folders_are_a_json_array() {
        let root = Root::new("folders");
        assert_eq!(read_folders_in(&root.0).unwrap(), "[]");
        write_folders_in(&root.0, r#"[{"id":"f1","name":"Clientes"}]"#).unwrap();
        assert!(read_folders_in(&root.0).unwrap().contains("Clientes"));
        assert!(write_folders_in(&root.0, "{}").is_err());
    }

    #[test]
    fn keeps_pictures_dropped_into_a_design_and_serves_them() {
        let root = Root::new("assets");
        save_meta_in(&root.0, "a1", "{}").unwrap();
        write_asset_in(&root.0, "a1", "img-x1.png", b"\x89PNG").unwrap();
        let (status, mime, body) =
            response_in(&root.0, "/__nyxs/artifact/a1/assets/img-x1.png").unwrap();
        assert_eq!(
            (status, mime, body),
            (200, "image/png", b"\x89PNG".to_vec())
        );
        assert!(write_asset_in(&root.0, "a1", "../evil.png", b"x").is_err());
        assert!(write_asset_in(&root.0, "a1", "page.html", b"x").is_err());
        assert!(write_asset_in(&root.0, "nope", "img.png", b"x").is_err());
        assert_eq!(
            response_in(&root.0, "/__nyxs/artifact/a1/assets/missing.png")
                .unwrap()
                .0,
            404
        );
    }

    #[test]
    fn keeps_the_design_and_its_artboards_and_serves_them_with_the_editor() {
        let root = Root::new("design");
        assert!(write_design_in(&root.0, "a1", "{}").is_err());
        save_meta_in(&root.0, "a1", "{}").unwrap();
        assert_eq!(read_design_in(&root.0, "a1").unwrap(), "");
        write_design_in(&root.0, "a1", r#"{"pages":[]}"#).unwrap();
        assert!(read_design_in(&root.0, "a1").unwrap().contains("pages"));
        assert!(write_design_in(&root.0, "a1", "[]").is_err());
        write_board_in(&root.0, "a1", "b1", "<p>Mesa</p>").unwrap();
        assert!(write_board_in(&root.0, "a1", "../x", "<p></p>").is_err());
        let (_, _, body) = response_in(&root.0, "/__nyxs/artifact/a1/b/b1/edit").unwrap();
        let body = String::from_utf8(body).unwrap();
        assert!(body.contains("<p>Mesa</p>") && body.contains("data-nyxs-editor"));
        // The error recorder runs before the page's own scripts.
        write_board_in(
            &root.0,
            "a1",
            "b2",
            "<!doctype html><html><head><script>boom()</script></head><body></body></html>",
        )
        .unwrap();
        let (_, _, errors) = response_in(&root.0, "/__nyxs/artifact/a1/b/b2/edit").unwrap();
        let errors = String::from_utf8(errors).unwrap();
        let recorder = errors.find("__nyxsPageErrors").unwrap();
        assert!(
            errors.find("<head>").unwrap() < recorder && recorder < errors.find("boom()").unwrap()
        );
        write_page_in(&root.0, "a1", "<h1>Main</h1>").unwrap();
        let (_, _, main) = response_in(&root.0, "/__nyxs/artifact/a1/v/1/edit").unwrap();
        assert!(String::from_utf8(main)
            .unwrap()
            .contains("data-nyxs-editor"));
        let (_, _, plain) = response_in(&root.0, "/__nyxs/artifact/a1/v/1").unwrap();
        assert!(!String::from_utf8(plain)
            .unwrap()
            .contains("data-nyxs-editor"));
        delete_board_in(&root.0, "a1", "b1").unwrap();
        assert_eq!(
            response_in(&root.0, "/__nyxs/artifact/a1/b/b1").unwrap().0,
            404
        );
    }

    #[test]
    fn serves_the_design_and_draws_component_instances() {
        let root = Root::new("components");
        save_meta_in(&root.0, "a1", "{}").unwrap();
        write_page_in(&root.0, "a1", r#"<dc-import name="Card"></dc-import>"#).unwrap();
        write_board_in(&root.0, "a1", "b1", "<p>Sin instancias</p>").unwrap();
        write_board_in(&root.0, "a1", "c1", "<b>{{title}}</b><script>x()</script>").unwrap();
        write_design_in(
            &root.0,
            "a1",
            r#"{"pages":[{"id":"p","items":[{"kind":"artboard","id":"main","source":"main","title":"Inicio"},{"kind":"artboard","id":"b1","source":"board","title":"B"},{"kind":"artboard","id":"c1","source":"board","title":"Card","component":true}]}]}"#,
        )
        .unwrap();
        let page = |path: &str| String::from_utf8(response_in(&root.0, path).unwrap().2).unwrap();
        let main = page("/__nyxs/artifact/a1");
        assert!(main.contains("__nyxsComponents"));
        // The component's page is in it, its closing tags unable to end the script.
        assert!(main.contains(r#"{"Card":"<b>{{title}}<\/b><script>x()<\/script>"}"#));
        assert!(!page("/__nyxs/artifact/a1/b/b1").contains("__nyxsComponents"));
        assert!(page("/__nyxs/artifact/a1/b/b1/edit").contains("__nyxsComponents"));
    }

    #[test]
    fn serves_pages_versions_canvas_and_thumbnails() {
        let root = Root::new("serve");
        save_meta_in(&root.0, "a1", "{}").unwrap();
        write_page_in(&root.0, "a1", "<h1>Uno</h1>").unwrap();
        write_page_in(&root.0, "a1", "<h1>Dos</h1>").unwrap();
        let (status, kind, body) = response_in(&root.0, "/__nyxs/artifact/a1").unwrap();
        let body = String::from_utf8(body).unwrap();
        assert_eq!((status, kind), (200, "text/html; charset=utf-8"));
        assert!(body.contains("<h1>Dos</h1>") && body.contains("nyxs-mockup"));
        assert!(!body.contains(super::super::preview::PREVIEW_PICKER_JS));
        let (_, _, v1) = response_in(&root.0, "/__nyxs/artifact/a1/v/1").unwrap();
        assert!(String::from_utf8(v1).unwrap().contains("<h1>Uno</h1>"));
        let (_, _, canvas) = response_in(&root.0, "/__nyxs/artifact/a1/canvas").unwrap();
        assert!(String::from_utf8(canvas)
            .unwrap()
            .contains(super::super::preview::PREVIEW_PICKER_JS));
        assert_eq!(
            response_in(&root.0, "/__nyxs/artifact/a1/thumb.png")
                .unwrap()
                .0,
            404
        );
        save_thumb_in(&root.0, "a1", PNG).unwrap();
        assert_eq!(
            response_in(&root.0, "/__nyxs/artifact/a1/thumb.png")
                .unwrap()
                .1,
            "image/png"
        );
        assert_eq!(
            response_in(&root.0, "/__nyxs/artifact/..%2Fx").unwrap().0,
            404
        );
        assert_eq!(response_in(&root.0, "/__nyxs/artifact/zz").unwrap().0, 404);
        assert_eq!(
            response_in(&root.0, "/__nyxs/artifact/a1/v/x").unwrap().0,
            404
        );
        assert!(response_in(&root.0, "/__nyxs/mockup/a1").is_none());
    }
    #[test]
    fn zips_text_and_bytes_and_refuses_paths_out_of_it() {
        let entry = |name: &str, text: Option<&str>, b64: Option<&str>| ZipEntry {
            name: name.into(),
            text: text.map(Into::into),
            base64: b64.map(Into::into),
        };
        let bytes = zip_bytes(&[
            entry("index.html", Some("<p>hi</p>"), None),
            entry("img/a.png", None, Some(PNG)),
        ])
        .unwrap();
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        assert_eq!(zip.len(), 2);
        let mut text = String::new();
        std::io::Read::read_to_string(&mut zip.by_name("index.html").unwrap(), &mut text).unwrap();
        assert_eq!(text, "<p>hi</p>");
        assert!(zip_bytes(&[entry("../x", Some("no"), None)]).is_err());
        assert!(zip_bytes(&[entry("/x", Some("no"), None)]).is_err());
        assert!(zip_bytes(&[entry("a.png", None, Some("@@"))]).is_err());
    }
}
