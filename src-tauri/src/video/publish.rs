//! Publishing to YouTube: one package per video (texts, sources, the answers YouTube asks for,
//! date). Packages are the machine's state, so they live in the app's data folder
//! (`project_feature_dir(workspace, "video-publish")`), never in the user's project.
//!
//! Nothing here uploads by itself: `video_publish_upload` is only called by the button of the
//! publish dialog, with the revision of the package and the stamp of the file that dialog showed.
//! Anything changed since then is refused, so what goes out is what the user read.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use super::publish_check::{check, frame, full_description, Check, Level};
use super::publish_upload::{self, Outcome, UploadError};
use super::{media, project, runtime};
use crate::error::CmdError;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Visibility {
    #[default]
    Private,
    /// Private until `publish_at`, then public.
    Scheduled,
    Unlisted,
    Public,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    #[default]
    Draft,
    Uploading,
    Uploaded,
    Failed,
    /// Every byte went out but YouTube's answer never came: it may be there already.
    Unconfirmed,
}

/// YouTube's video categories, as `videos.insert` writes them. Without one it uses its own default
/// (seen on 2026-12-03: People & Blogs, whatever the channel's upload settings said). The frontend's list is
/// `PUBLISH_CATEGORIES`; an id that isn't here is read as the default.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Category {
    #[serde(rename = "1")]
    Film,
    #[serde(rename = "2")]
    Autos,
    #[serde(rename = "10")]
    Music,
    #[serde(rename = "15")]
    Pets,
    #[serde(rename = "17")]
    Sports,
    #[serde(rename = "19")]
    Travel,
    #[serde(rename = "20")]
    Gaming,
    #[serde(rename = "22")]
    People,
    #[serde(rename = "23")]
    Comedy,
    #[serde(rename = "24")]
    Entertainment,
    #[serde(rename = "25")]
    News,
    #[serde(rename = "26")]
    Howto,
    #[serde(rename = "28")]
    Science,
    #[default]
    #[serde(rename = "27", other)]
    Education,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Source {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub url: String,
}

/// A date and time as the user wrote them, in their time zone (IANA name).
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Slot {
    pub date: String,
    pub time: String,
    pub time_zone: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Package {
    pub id: String,
    /// Goes up with every change, so a dialog knows whether what it shows is still current.
    pub revision: u64,
    /// The video project it came from.
    pub project: Option<String>,
    pub video_path: String,
    pub title: String,
    pub description: String,
    pub sources: Vec<Source>,
    /// What goes before the sources in the description ("Sources:"), in the video's language.
    pub sources_label: String,
    /// What goes before the credits of the library's CC BY models the video shows ("Credits:"), in
    /// the video's language. The credits themselves come from the render (`<video>.assets.json`).
    pub credits_label: String,
    /// BCP-47 language of the video and its texts.
    pub language: String,
    pub category: Category,
    /// Whether it has realistic AI content, which YouTube asks to declare. Unanswered at first.
    pub realistic_ai: Option<bool>,
    pub made_for_kids: Option<bool>,
    pub visibility: Visibility,
    pub publish_at: Option<Slot>,
    pub status: Status,
    pub video_id: Option<String>,
    /// What YouTube answered it left the video as.
    pub answered_privacy: Option<String>,
    pub error: Option<String>,
    pub created_at: u64,
    pub updated_at: u64,
    pub uploaded_at: Option<u64>,
    /// The file that went up: a new export over the same path is another video.
    pub uploaded_stamp: Option<String>,
}

/// What the dialog showed and the user confirmed.
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Confirmed {
    pub id: String,
    pub revision: u64,
    pub file_stamp: String,
    pub publish_at_utc: Option<String>,
}

/// A finished MP4 of a project.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Export {
    pub path: String,
    pub name: String,
    pub modified_at: u64,
}

pub(super) fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

// The store.

fn store_lock() -> &'static Mutex<()> {
    static L: OnceLock<Mutex<()>> = OnceLock::new();
    L.get_or_init(Default::default)
}

fn store_file(workspace: &str) -> Result<PathBuf, String> {
    crate::project_paths::project_feature_dir(workspace, "video-publish")
        .map(|d| d.join("packages.json"))
        .ok_or_else(|| "Couldn't find the home folder for the publish list.".to_string())
}

fn load(file: &Path) -> Result<Vec<Package>, String> {
    let text = match fs::read_to_string(file) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Couldn't read {}: {e}", file.display())),
    };
    serde_json::from_str(&text).map_err(|e| {
        let aside = file.with_file_name(format!("packages.json.corrupt-{}", now_ms()));
        match fs::rename(file, &aside) {
            Ok(()) => format!(
                "The publish list was damaged ({e}); it was kept as {} and a new one starts empty.",
                aside.display()
            ),
            Err(_) => format!("The publish list is damaged ({e}): {}", file.display()),
        }
    })
}

fn store(file: &Path, list: &[Package]) -> Result<(), String> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Couldn't create {}: {e}", parent.display()))?;
    }
    let json = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    crate::agent::text_io::write_atomic(file, json.as_bytes())
        .map_err(|e| format!("Couldn't write {}: {e}", file.display()))
}

type Running = Mutex<HashMap<String, Arc<AtomicBool>>>;

/// Uploads running in this process, with the flag that stops each.
fn running() -> &'static Running {
    static R: OnceLock<Running> = OnceLock::new();
    R.get_or_init(Default::default)
}

fn is_running(id: &str) -> bool {
    running()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .contains_key(id)
}

/// Nyxs closed in the middle of an upload: whether it arrived is for the user to look at.
fn settle(mut p: Package) -> Package {
    if p.status == Status::Uploading && !is_running(&p.id) {
        p.status = Status::Unconfirmed;
    }
    p
}

fn missing(id: &str) -> String {
    format!("There is no publish package {id:?}.")
}

pub(super) fn list(file: &Path) -> Result<Vec<Package>, String> {
    let _lock = store_lock().lock().unwrap_or_else(|e| e.into_inner());
    let all = load(file)?;
    Ok(all.into_iter().map(settle).collect())
}

/// Adds a package (no id) or replaces the one with its id. What an upload decides (status, video
/// id) is kept from the stored one: an edit can't say a video was uploaded.
pub(super) fn save(file: &Path, mut next: Package) -> Result<Package, CmdError> {
    let _lock = store_lock().lock().unwrap_or_else(|e| e.into_inner());
    let mut all = load(file)?;
    let old = if next.id.is_empty() {
        None
    } else {
        let found = all.iter().find(|p| p.id == next.id);
        Some(settle(found.ok_or_else(|| missing(&next.id))?.clone()))
    };
    if let Some(old) = &old {
        match old.status {
            Status::Uploading => return Err(CmdError::publish_busy()),
            Status::Uploaded => return Err(CmdError::publish_done()),
            _ => {}
        }
        if old.revision != next.revision {
            return Err(CmdError::publish_changed());
        }
    }
    let kept = old.clone().unwrap_or_default();
    let now = now_ms();
    next.updated_at = now;
    next.revision = kept.revision + 1;
    next.created_at = if old.is_some() { kept.created_at } else { now };
    next.status = kept.status;
    next.video_id = kept.video_id;
    next.answered_privacy = kept.answered_privacy;
    next.error = kept.error;
    next.uploaded_at = kept.uploaded_at;
    next.uploaded_stamp = kept.uploaded_stamp;
    match all.iter_mut().find(|p| p.id == next.id) {
        Some(slot) => *slot = next.clone(),
        None => {
            next.id = media::new_id("pub");
            all.push(next.clone());
        }
    }
    store(file, &all)?;
    Ok(next)
}

pub(super) fn delete(file: &Path, id: &str) -> Result<(), String> {
    if is_running(id) {
        return Err("It's being uploaded now: stop the upload first.".into());
    }
    let _lock = store_lock().lock().unwrap_or_else(|e| e.into_inner());
    let mut all = load(file)?;
    let before = all.len();
    all.retain(|p| p.id != id);
    if all.len() == before {
        return Err(missing(id));
    }
    store(file, &all)
}

/// What the upload itself writes: it doesn't raise the revision and no state refuses it.
fn update(file: &Path, id: &str, f: impl FnOnce(&mut Package)) -> Result<Package, String> {
    let _lock = store_lock().lock().unwrap_or_else(|e| e.into_inner());
    let mut all = load(file)?;
    let p = all
        .iter_mut()
        .find(|p| p.id == id)
        .ok_or_else(|| missing(id))?;
    f(p);
    p.updated_at = now_ms();
    let out = p.clone();
    store(file, &all)?;
    Ok(out)
}

// The upload.

/// The body of `videos.insert`. The privacy always goes in: without it YouTube publishes.
pub(super) fn request_body(p: &Package, publish_at_utc: Option<&str>) -> Value {
    let privacy = match p.visibility {
        Visibility::Private | Visibility::Scheduled => "private",
        Visibility::Unlisted => "unlisted",
        Visibility::Public => "public",
    };
    let mut status = json!({
        "privacyStatus": privacy,
        "selfDeclaredMadeForKids": p.made_for_kids.unwrap_or(false),
        "containsSyntheticMedia": p.realistic_ai.unwrap_or(false),
    });
    if let (Visibility::Scheduled, Some(at)) = (p.visibility, publish_at_utc) {
        status["publishAt"] = json!(at);
    }
    json!({
        "snippet": {
            "title": p.title.trim(),
            "description": full_description(p),
            "categoryId": p.category,
            "defaultLanguage": p.language.trim(),
            "defaultAudioLanguage": p.language.trim(),
        },
        "status": status,
    })
}

fn date_of<'a>(p: &Package, c: &'a Confirmed) -> Option<&'a str> {
    c.publish_at_utc
        .as_deref()
        .filter(|_| p.visibility == Visibility::Scheduled)
}

/// Checks that what would go out is what was confirmed.
fn confirmed_package(
    file: &Path,
    c: &Confirmed,
    check: &dyn Fn(&Package, Option<&str>) -> Check,
) -> Result<Package, CmdError> {
    let p = list(file)?
        .into_iter()
        .find(|p| p.id == c.id)
        .filter(|p| p.revision == c.revision)
        .ok_or_else(CmdError::publish_changed)?;
    if p.status == Status::Uploaded {
        return Err(CmdError::publish_done());
    }
    let checked = check(&p, date_of(&p, c));
    if checked.facts.map(|f| f.stamp) != Some(c.file_stamp.clone()) {
        return Err(CmdError::publish_changed());
    }
    match checked.issues.iter().find(|i| i.level == Level::Error) {
        Some(i) => Err(CmdError::publish_not_ready(&i.message)),
        None => Ok(p),
    }
}

struct Job(String);

impl Job {
    fn start(id: &str) -> Result<(Self, Arc<AtomicBool>), CmdError> {
        let stop = Arc::new(AtomicBool::new(false));
        let mut jobs = running().lock().unwrap_or_else(|e| e.into_inner());
        if jobs.contains_key(id) {
            return Err(CmdError::publish_busy());
        }
        jobs.insert(id.to_string(), stop.clone());
        Ok((Self(id.to_string()), stop))
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        running()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&self.0);
    }
}

/// Runs the upload and writes what came of it. `send` is the request itself.
pub(super) fn upload_with(
    file: &Path,
    c: &Confirmed,
    check: &dyn Fn(&Package, Option<&str>) -> Check,
    send: impl FnOnce(&Path, &Value, &AtomicBool) -> Result<Outcome, UploadError>,
) -> Result<Package, CmdError> {
    let (_job, stop) = Job::start(&c.id)?;
    let p = confirmed_package(file, c, check)?;
    let body = request_body(&p, date_of(&p, c));
    // Left uploading by a Nyxs that closed: that one may have arrived.
    let was = match p.status {
        Status::Uploading => Status::Unconfirmed,
        s => s,
    };
    update(file, &c.id, |p| {
        p.status = Status::Uploading;
        p.error = None;
    })?;
    let (status, err) = match send(Path::new(&p.video_path), &body, &stop) {
        Ok(o) => {
            return Ok(update(file, &c.id, |p| {
                p.status = Status::Uploaded;
                p.video_id = Some(o.video_id);
                p.answered_privacy = o.privacy;
                p.uploaded_at = Some(now_ms());
                p.uploaded_stamp = Some(c.file_stamp.clone());
            })?)
        }
        Err(UploadError::Cancelled) => (was, CmdError::publish_cancelled()),
        Err(UploadError::SignIn) => (was, CmdError::publish_sign_in()),
        Err(UploadError::Rejected(why)) => (Status::Failed, CmdError::publish_rejected(&why)),
        Err(UploadError::Network(why)) => (Status::Failed, CmdError::publish_network(&why)),
        Err(UploadError::Unconfirmed) => (Status::Unconfirmed, CmdError::publish_unconfirmed()),
    };
    let message = err.message.clone();
    update(file, &c.id, |p| {
        p.status = status;
        p.error = Some(message);
    })?;
    Err(err)
}

// Commands.

#[tauri::command(async)]
pub async fn video_publish_list(workspace: String) -> Result<Vec<Package>, String> {
    super::blocking(move || list(&store_file(&workspace)?)).await
}

#[tauri::command(async)]
pub async fn video_publish_save(workspace: String, package: Package) -> Result<Package, CmdError> {
    tauri::async_runtime::spawn_blocking(move || save(&store_file(&workspace)?, package))
        .await
        .map_err(|e| CmdError::from(format!("The list couldn't be saved: {e}")))?
}

#[tauri::command(async)]
pub async fn video_publish_delete(workspace: String, id: String) -> Result<(), String> {
    super::blocking(move || delete(&store_file(&workspace)?, &id)).await
}

/// Everything to fix before a package can go out.
#[tauri::command(async)]
pub async fn video_publish_check(
    app: AppHandle,
    package: Package,
    publish_at_utc: Option<String>,
) -> Result<Check, String> {
    super::blocking(move || {
        let tools = runtime::ready_dir(&app)?;
        Ok(check(&tools, &package, publish_at_utc.as_deref()))
    })
    .await
}

/// The MP4 files a project exported, newest first.
pub(super) fn exports_in(out: &Path) -> Vec<Export> {
    let mut found: Vec<Export> = fs::read_dir(out)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            let meta = e.metadata().ok()?;
            let is_mp4 = path
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("mp4"));
            if !meta.is_file() || meta.len() == 0 || !is_mp4 {
                return None;
            }
            Some(Export {
                name: path.file_name()?.to_string_lossy().into_owned(),
                path: path.to_string_lossy().into_owned(),
                modified_at: meta
                    .modified()
                    .ok()?
                    .duration_since(UNIX_EPOCH)
                    .ok()?
                    .as_millis() as u64,
            })
        })
        .collect();
    found.sort_by_key(|e| std::cmp::Reverse(e.modified_at));
    found
}

#[tauri::command(async)]
pub async fn video_publish_exports(workspace: String, slug: String) -> Result<Vec<Export>, String> {
    super::blocking(move || {
        let dir = project::project_dir(&workspace, &slug)?;
        Ok(exports_in(&dir.join("out")))
    })
    .await
}

/// A picture of the video for the dialog, kept in the app's data folder (the WebView can't open
/// files of the project).
#[tauri::command(async)]
pub async fn video_publish_frame(
    app: AppHandle,
    workspace: String,
    path: String,
) -> Result<String, String> {
    super::blocking(move || {
        let tools = runtime::ready_dir(&app)?;
        let frames = store_file(&workspace)?.with_file_name("frames");
        frame(&tools, &frames, Path::new(&path))
    })
    .await
}

/// Sends one video to YouTube. Only the publish dialog's button calls it.
#[tauri::command(async)]
pub async fn video_publish_upload(
    app: AppHandle,
    workspace: String,
    confirmed: Confirmed,
) -> Result<Package, CmdError> {
    let token = crate::connectors::youtube_upload_token(&app).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let tools = runtime::ready_dir(&app)?;
        let id = confirmed.id.clone();
        let progress = |sent: u64, total: u64| {
            let event = json!({ "id": id, "sent": sent, "total": total });
            let _ = app.emit("video-publish-progress", event);
        };
        let done = upload_with(
            &store_file(&workspace)?,
            &confirmed,
            &|p, at| check(&tools, p, at),
            |video, body, stop| {
                publish_upload::send(
                    publish_upload::YOUTUBE_UPLOAD,
                    &token,
                    video,
                    body,
                    stop,
                    &progress,
                )
            },
        )?;
        // It's finished: what was left from making it goes.
        if let Some(slug) = done.project.clone() {
            let ws = workspace.clone();
            std::thread::spawn(move || super::sweep::after_publish(&ws, &slug));
        }
        Ok(done)
    })
    .await
    .map_err(|e| CmdError::from(format!("The upload stopped: {e}")))?
}

#[tauri::command]
pub fn video_publish_cancel(id: String) {
    if let Some(stop) = running().lock().unwrap_or_else(|e| e.into_inner()).get(&id) {
        stop.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
#[path = "publish_tests.rs"]
mod tests;
