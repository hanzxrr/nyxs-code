//! Nyxs Video: light video projects under `<workspace>/videos/<slug>/` (data only) played and
//! rendered through one shared runtime (`~/.nyxs/video-runtime/<version>/`), plus adopted
//! Remotion projects. The contract with the frontend is `docs/video-editor-spec.md`; the typed
//! wrappers are `src/lib/video/videoApi.ts`.

mod asset_library;
mod channel;
mod convert;
#[cfg(test)]
mod e2e_tests;
mod env;
mod export;
mod manage;
mod media;
mod player;
mod playing;
mod posters;
mod project;
mod publish;
mod publish_check;
mod publish_upload;
mod reframe;
mod reframe_engine;
mod render;
mod runtime;
mod scene_check;
mod scene_preview;
#[cfg(test)]
mod scene_preview_e2e_tests;
mod scene_source;
mod sfx_library;
mod sources;
mod sweep;
mod tools;
#[cfg(test)]
mod tools_e2e_tests;
mod voice;
mod voice_choices;
#[cfg(test)]
mod voice_e2e_tests;
mod voice_engine;
mod voice_keys;
mod voice_plan;
mod voice_services;

use tauri::AppHandle;

pub use channel::*;
pub use env::VideoEnv;
pub use media::Asset;
pub use player::PlayerInfo;
pub use project::{Preset, VideoProjectInfo};
pub use publish::*;
pub use render::RenderOpts;
pub use runtime::RuntimeStatus;
pub use scene_check::SceneCheck;
pub use scene_preview::{ScenePreviewRequest, ScenePreviewStatus};

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("The video task stopped: {e}"))?
}

#[tauri::command(async)]
pub async fn video_check_env() -> Result<VideoEnv, String> {
    blocking(|| Ok(env::check_env())).await
}

#[tauri::command(async)]
pub async fn video_runtime_status(app: AppHandle) -> Result<RuntimeStatus, String> {
    blocking(move || runtime::status(&app)).await
}

/// Installs the shared runtime once (npm install + the headless browser), with
/// `video-runtime-progress` events. Calls while it installs wait for that same install.
#[tauri::command(async)]
pub async fn video_runtime_install(app: AppHandle) -> Result<RuntimeStatus, String> {
    blocking(move || runtime::install(&app)).await
}

/// Instant: thumbnails whose timeline changed are rendered afterwards in the background and
/// announced with `video-thumbnail-ready { slug, path }`, and the most recent project's player
/// is pre-started.
#[tauri::command(async)]
pub async fn video_list_projects(
    app: AppHandle,
    workspace: String,
) -> Result<Vec<VideoProjectInfo>, String> {
    blocking(move || {
        let list = project::list(&workspace)?;
        posters::refresh(&app, &workspace, &list);
        player::warm_up(&app, &workspace, &list);
        let ws = workspace.clone();
        std::thread::spawn(move || sweep::sweep_workspace(&ws));
        Ok(list)
    })
    .await
}

/// Moves a project under `videos/` to the OS trash (an adopted one is only forgotten), after
/// stopping its player; its cache goes too.
#[tauri::command(async)]
pub async fn video_delete_project(workspace: String, slug: String) -> Result<(), String> {
    blocking(move || manage::delete(&workspace, &slug)).await
}

/// New display name; the folder follows it when that slug is free.
#[tauri::command(async)]
pub async fn video_rename_project(
    workspace: String,
    slug: String,
    name: String,
) -> Result<VideoProjectInfo, String> {
    blocking(move || manage::rename(&workspace, &slug, &name)).await
}

/// A copy of a light project; `name` defaults to "<name> (copy)".
#[tauri::command(async)]
pub async fn video_duplicate_project(
    workspace: String,
    slug: String,
    name: Option<String>,
) -> Result<VideoProjectInfo, String> {
    blocking(move || manage::duplicate(&workspace, &slug, name.as_deref())).await
}

#[tauri::command(async)]
pub async fn video_reveal_project(workspace: String, slug: String) -> Result<(), String> {
    blocking(move || manage::reveal(&workspace, &slug)).await
}

/// Writes a light project (no npm): instant.
#[tauri::command(async)]
pub async fn video_create_project(
    app: AppHandle,
    workspace: String,
    name: String,
    preset: Preset,
) -> Result<VideoProjectInfo, String> {
    blocking(move || project::create(&app, &workspace, &name, preset)).await
}

/// Makes a project playable: the shared runtime for a Nyxs project, `npm install` in an adopted
/// Remotion project's own folder (with `video-install-progress` events).
#[tauri::command(async)]
pub async fn video_install(
    app: AppHandle,
    workspace: String,
    slug: String,
) -> Result<VideoProjectInfo, String> {
    blocking(move || {
        let dir = project::project_dir(&workspace, &slug)?;
        if project::is_light(&dir) {
            runtime::install(&app)?;
        } else {
            project::install_own(&app, &slug, &dir)?;
        }
        Ok(project::project_info(&workspace, &slug, &dir))
    })
    .await
}

#[tauri::command(async)]
pub async fn video_player_start(
    app: AppHandle,
    workspace: String,
    slug: String,
) -> Result<PlayerInfo, String> {
    blocking(move || player::start(&app, &workspace, &slug)).await
}

/// The panel let go of the project: its server stays warm for a while (see `player.rs`).
#[tauri::command(async)]
pub async fn video_player_stop(workspace: String, slug: String) -> Result<(), String> {
    blocking(move || player::release(&workspace, &slug)).await
}

/// Really stops the server, for a Retry: the next start gets a new one.
#[tauri::command(async)]
pub async fn video_player_kill(workspace: String, slug: String) -> Result<(), String> {
    blocking(move || player::kill(&workspace, &slug)).await
}

/// The window says every few seconds that its player is running (`since`, ms since the epoch), and
/// once that it stopped (none): see `playing.rs`.
#[tauri::command(async)]
pub async fn video_playing(window: tauri::WebviewWindow, since: Option<f64>) -> Result<(), String> {
    let label = window.label().to_string();
    blocking(move || playing::set(&label, since)).await
}

/// A scene clip's smooth preview as the clip is saved now: what there is at once, and the rest in
/// `video-scene-preview` events while it's drawn in the background (`src/lib/video/scenePreview.ts`).
#[tauri::command(async)]
pub async fn video_scene_preview(
    app: AppHandle,
    workspace: String,
    slug: String,
    request: ScenePreviewRequest,
) -> Result<ScenePreviewStatus, String> {
    let host: std::sync::Arc<dyn scene_preview::Host> = std::sync::Arc::new(app);
    blocking(move || scene_preview::request(&host, &workspace, &slug, &request)).await
}

/// The project was closed: none of its scenes is drawn any more. What is ready stays on disk.
#[tauri::command(async)]
pub async fn video_scene_preview_stop(workspace: String, slug: String) -> Result<(), String> {
    blocking(move || {
        scene_preview::stop(&workspace, &slug);
        Ok(())
    })
    .await
}

/// The page is reloading (Ctrl+R): see `player::mark_all_idle`.
pub fn player_mark_all_idle() {
    player::mark_all_idle();
}

/// Compiles a scene without writing anything: `code` checks a candidate before it replaces the
/// file, and no code checks the file already in `scenes/`.
#[tauri::command(async)]
pub async fn video_check_scene(
    app: AppHandle,
    workspace: String,
    slug: String,
    file: String,
    code: Option<String>,
) -> Result<SceneCheck, String> {
    blocking(move || scene_check::check(&app, &workspace, &slug, &file, code.as_deref())).await
}

/// A timeline.json's text and `timeline_hash` of it.
#[derive(serde::Serialize, Debug, PartialEq)]
pub struct TimelineText {
    pub text: String,
    pub hash: String,
}

/// What `video_read_timeline` answers: the text alone, or, asked with `known`, `null` when the
/// file is one of those or else the text and its hash.
#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(untagged)]
pub enum TimelineRead {
    Text(String),
    Checked(Option<TimelineText>),
}

/// Stands for a timeline.json's content in `known`: the open editor re-reads the file on every
/// change on disk, and most are the echo of its own save. Only compared within one run.
fn timeline_hash(text: &str) -> String {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    text.hash(&mut h);
    format!("{:016x}-{}", h.finish(), text.len())
}

fn read_timeline_checked(text: String, known: Option<&[String]>) -> TimelineRead {
    let Some(known) = known else {
        return TimelineRead::Text(text);
    };
    let hash = timeline_hash(&text);
    TimelineRead::Checked((!known.contains(&hash)).then_some(TimelineText { text, hash }))
}

/// `known`: hashes of contents the caller already has (from earlier reads and from
/// `video_write_timeline`). With them a file that is one of those costs the page a `null`
/// instead of the whole document over IPC.
#[tauri::command(async)]
pub async fn video_read_timeline(
    workspace: String,
    slug: String,
    known: Option<Vec<String>>,
) -> Result<TimelineRead, String> {
    blocking(move || {
        let text = project::read_timeline(&project::project_dir(&workspace, &slug)?)?;
        Ok(read_timeline_checked(text, known.as_deref()))
    })
    .await
}

/// Off the main thread: a document of a few MB is parsed and fsynced here, every save while
/// the user edits. Writes to the file go one at a time (`edit_lock`), and the editor sends its
/// next save only once this one has answered (`flushSave` in `timelineStore.ts`), so an older
/// document never lands after a newer one. Answers the hash of what it wrote.
#[tauri::command(async)]
pub async fn video_write_timeline(
    workspace: String,
    slug: String,
    json: String,
) -> Result<String, String> {
    blocking(move || {
        let dir = project::project_dir(&workspace, &slug)?;
        let lock = crate::agent::text_io::edit_lock(&dir.join(project::TIMELINE).to_string_lossy());
        let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
        project::write_timeline(&dir, &json)?;
        Ok(timeline_hash(&json))
    })
    .await
}

#[tauri::command(async)]
pub async fn video_import_media(
    app: AppHandle,
    workspace: String,
    slug: String,
    paths: Vec<String>,
) -> Result<Vec<Asset>, String> {
    blocking(move || media::import(&app, &workspace, &slug, &paths)).await
}

/// The files in the project's media folder, registered in the timeline or not.
#[tauri::command(async)]
pub async fn video_list_media(
    workspace: String,
    slug: String,
) -> Result<Vec<media::MediaFile>, String> {
    blocking(move || Ok(media::list_files(&project::project_dir(&workspace, &slug)?))).await
}

#[tauri::command(async)]
pub async fn video_thumbnails(
    app: AppHandle,
    workspace: String,
    slug: String,
    asset_id: String,
    count: u32,
) -> Result<Vec<String>, String> {
    blocking(move || media::thumbnails(&app, &workspace, &slug, &asset_id, count)).await
}

/// Consecutive frames of a video asset (the timeline's frame strip), cached outside the project.
#[tauri::command(async)]
pub async fn video_frames(
    app: AppHandle,
    workspace: String,
    slug: String,
    asset_id: String,
    from: u32,
    count: u32,
) -> Result<Vec<String>, String> {
    blocking(move || media::frames(&app, &workspace, &slug, &asset_id, from, count)).await
}

/// A clip's audio moved left or right: the asset as a stereo WAV in the project's cache.
#[tauri::command(async)]
pub async fn video_panned_audio(
    app: AppHandle,
    workspace: String,
    slug: String,
    asset_id: String,
    pan: f64,
) -> Result<String, String> {
    blocking(move || media::panned_audio(&app, &workspace, &slug, &asset_id, pan)).await
}

#[tauri::command(async)]
pub async fn video_waveform(
    app: AppHandle,
    workspace: String,
    slug: String,
    asset_id: String,
    buckets: u32,
) -> Result<Vec<f32>, String> {
    blocking(move || media::waveform(&app, &workspace, &slug, &asset_id, buckets)).await
}

/// Starts a render and returns its id at once; progress comes as `video-render-progress`.
#[tauri::command(async)]
pub async fn video_render(
    app: AppHandle,
    workspace: String,
    slug: String,
    opts: RenderOpts,
) -> Result<String, String> {
    blocking(move || render::start(&app, &workspace, &slug, opts)).await
}

/// Off the main thread: killing a process tree takes `taskkill` a moment.
#[tauri::command(async)]
pub async fn video_render_cancel(render_id: String) -> Result<(), String> {
    blocking(move || render::cancel(&render_id)).await
}

#[tauri::command(async)]
pub async fn video_still(
    app: AppHandle,
    workspace: String,
    slug: String,
    composition_id: String,
    frame: u32,
    output_name: Option<String>,
) -> Result<String, String> {
    blocking(move || {
        render::still(
            &app,
            &workspace,
            &slug,
            &composition_id,
            frame,
            output_name.as_deref(),
        )
    })
    .await
}

#[tauri::command(async)]
pub async fn video_open_output(path: String) -> Result<(), String> {
    crate::agent::agent_reveal_path(path)
}

/// Turns a project of the first design (own node_modules, engine copy) into a light one; the old
/// code goes to a backup in the cache.
#[tauri::command(async)]
pub async fn video_convert_to_light(
    app: AppHandle,
    workspace: String,
    slug: String,
) -> Result<VideoProjectInfo, String> {
    blocking(move || convert::convert(&app, &workspace, &slug)).await
}

/// Copies a Nyxs project with the runtime's sources into `dest`, so it runs outside Nyxs.
#[tauri::command(async)]
pub async fn video_export_standalone(
    app: AppHandle,
    workspace: String,
    slug: String,
    dest: String,
) -> Result<String, String> {
    blocking(move || export::export_standalone(&app, &workspace, &slug, &dest)).await
}

/// A new project from existing files: sized after the first video, the files on its tracks.
#[tauri::command(async)]
pub async fn video_create_from_media(
    app: AppHandle,
    workspace: String,
    paths: Vec<String>,
    name: Option<String>,
) -> Result<VideoProjectInfo, String> {
    blocking(move || sources::create_from_media(&app, &workspace, &paths, name.as_deref())).await
}

#[tauri::command(async)]
pub async fn video_adopt_project(
    app: AppHandle,
    workspace: String,
    path: String,
) -> Result<VideoProjectInfo, String> {
    blocking(move || sources::adopt(&app, &workspace, &path)).await
}

#[tauri::command(async)]
pub async fn video_detect_silences(
    app: AppHandle,
    workspace: String,
    slug: String,
    asset_id: String,
    threshold_db: f64,
    min_duration_ms: u64,
) -> Result<Vec<[u32; 2]>, String> {
    blocking(move || {
        media::detect_silences(
            &app,
            &workspace,
            &slug,
            &asset_id,
            threshold_db,
            min_duration_ms,
        )
    })
    .await
}

#[tauri::command(async)]
pub async fn video_extract_audio(
    app: AppHandle,
    workspace: String,
    slug: String,
    asset_id: String,
    start_ms: Option<u64>,
    end_ms: Option<u64>,
) -> Result<String, String> {
    blocking(move || media::extract_audio(&app, &workspace, &slug, &asset_id, start_ms, end_ms))
        .await
}

#[tauri::command(async)]
pub async fn video_asset_frame(
    app: AppHandle,
    workspace: String,
    slug: String,
    asset_id: String,
    time_secs: f64,
) -> Result<String, String> {
    blocking(move || media::asset_frame(&app, &workspace, &slug, &asset_id, time_secs)).await
}

/// `%E2%82%AC` → `€`. Header values are ASCII, so the panel percent-encodes paths and names.
pub(crate) fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = |c: u8| (c as char).to_digit(16);
        if b[i] == b'%' && i + 2 < b.len() {
            if let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2])) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The bytes of a file dropped from the OS, sent as a raw body with `x-workspace` and
/// `x-name` headers (no JSON: a video is hundreds of MB). Returns the path of the copy.
#[tauri::command]
pub async fn video_stage_file(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("video_stage_file expects the file's bytes as a raw body.".into());
    };
    let header = |k: &str| {
        request
            .headers()
            .get(k)
            .and_then(|v| v.to_str().ok())
            .map(percent_decode)
            .ok_or_else(|| format!("video_stage_file is missing the {k} header."))
    };
    let workspace = header("x-workspace")?;
    let name = header("x-name")?;
    let bytes = bytes.clone();
    blocking(move || media::stage_file(&workspace, &name, &bytes)).await
}

/// N frames of a composition or a media asset as one labeled image in the cache.
#[tauri::command(async)]
pub async fn video_contact_sheet(
    app: AppHandle,
    workspace: String,
    slug: String,
    request: serde_json::Value,
    job_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || {
        tools::run(
            &app,
            tools::Kind::ContactSheet,
            &workspace,
            &slug,
            request,
            job_id,
        )
    })
    .await
}

/// Every frame drawn once, and the faults found in them.
#[tauri::command(async)]
pub async fn video_check(
    app: AppHandle,
    workspace: String,
    slug: String,
    request: serde_json::Value,
    job_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || tools::run(&app, tools::Kind::Check, &workspace, &slug, request, job_id)).await
}

/// A small, low-fps review clip of a frame range, in the cache.
#[tauri::command(async)]
pub async fn video_proxy(
    app: AppHandle,
    workspace: String,
    slug: String,
    request: serde_json::Value,
    job_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || tools::run(&app, tools::Kind::Proxy, &workspace, &slug, request, job_id)).await
}

/// Films a web page through scripted steps into `media/`; read-only unless writes are allowed.
#[tauri::command(async)]
pub async fn video_record(
    app: AppHandle,
    workspace: String,
    slug: String,
    request: serde_json::Value,
    job_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || {
        tools::run(
            &app,
            tools::Kind::Record,
            &workspace,
            &slug,
            request,
            job_id,
        )
    })
    .await
}

/// Writes an original music bed into `media/`.
#[tauri::command(async)]
pub async fn video_music(
    app: AppHandle,
    workspace: String,
    slug: String,
    request: serde_json::Value,
    job_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || tools::run(&app, tools::Kind::Music, &workspace, &slug, request, job_id)).await
}

/// Writes sound effects into `media/`: recordings from the user's sound library (made with their
/// ElevenLabs key the first time a kind is asked for, see `sfx_library.rs`), else synthesized.
#[tauri::command(async)]
pub async fn video_sfx(
    app: AppHandle,
    workspace: String,
    slug: String,
    mut request: serde_json::Value,
    user_id: Option<String>,
    job_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || {
        let cancelled = std::sync::atomic::AtomicBool::new(false);
        let access = sfx_library::access(&app, user_id.as_deref(), &cancelled)?;
        let sounds = request["sounds"].as_array().cloned().unwrap_or_default();
        let mut warnings = Vec::new();
        let recordings = sfx_library::recordings_for(
            &sfx_library::library_dir()?,
            access.as_ref(),
            &sounds,
            &mut warnings,
        );
        if let Some(map) = request.as_object_mut() {
            map.insert("recordings".into(), serde_json::json!(recordings));
        }
        let mut made = tools::run(&app, tools::Kind::Sfx, &workspace, &slug, request, job_id)?;
        if !warnings.is_empty() {
            made["warnings"] = serde_json::json!(warnings);
        }
        Ok(made)
    })
    .await
}

/// The user's sound library: what it has, making the takes it lacks, removing the ones they
/// didn't like (see `sfx_library.rs`).
#[tauri::command(async)]
pub async fn video_sound_library(
    app: AppHandle,
    request: serde_json::Value,
    user_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || sfx_library::run(&app, user_id.as_deref(), request)).await
}

/// The user's library of 3D models, textures and HDR skies: search it, search Poly Haven and
/// Sketchfab, import, review and remove (see `asset_library.rs`).
#[tauri::command(async)]
pub async fn video_asset_library(request: serde_json::Value) -> Result<serde_json::Value, String> {
    blocking(move || asset_library::run(request)).await
}

/// Measures a finished render's loudness and brings it to a target, in place.
#[tauri::command(async)]
pub async fn video_loudness(
    app: AppHandle,
    workspace: String,
    slug: String,
    request: serde_json::Value,
    job_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || {
        tools::run(
            &app,
            tools::Kind::Loudness,
            &workspace,
            &slug,
            request,
            job_id,
        )
    })
    .await
}

/// Says a narration into `media/` with the time of every word (see `voice.rs`).
#[tauri::command(async)]
pub async fn video_voice(
    app: AppHandle,
    workspace: String,
    slug: String,
    request: voice::VoiceRequest,
    user_id: Option<String>,
    job_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || voice::run(&app, &workspace, &slug, request, user_id.as_deref(), job_id)).await
}

/// What a narration was made from, to redo a line or caption it; null when it isn't known here.
#[tauri::command(async)]
pub async fn video_voice_recall(
    workspace: String,
    slug: String,
    src: String,
) -> Result<serde_json::Value, String> {
    blocking(move || voice::recall(&workspace, &slug, &src)).await
}

#[tauri::command(async)]
pub async fn video_voice_library(
    app: AppHandle,
    query: String,
    gender: String,
    language: String,
    user_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || {
        voice::library(&app, &query, &gender, &language, user_id.as_deref())
            .map(|v| serde_json::json!(v))
    })
    .await
}

#[tauri::command(async)]
pub async fn video_voice_add(
    app: AppHandle,
    voice: String,
    query: String,
    user_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || voice::add(&app, &voice, &query, user_id.as_deref())).await
}

/// The voice services that have a key saved.
#[tauri::command(async)]
pub async fn video_voice_connected(
    app: AppHandle,
    user_id: Option<String>,
) -> Result<Vec<&'static str>, String> {
    blocking(move || voice_keys::connected(&app, user_id.as_deref())).await
}

#[tauri::command(async)]
pub fn video_voice_connect(
    app: AppHandle,
    service: String,
    key: String,
    user_id: Option<String>,
) -> Result<(), crate::error::CmdError> {
    voice_keys::connect(&app, user_id.as_deref(), &service, &key)
}

#[tauri::command(async)]
pub fn video_voice_disconnect(
    app: AppHandle,
    service: String,
    user_id: Option<String>,
) -> Result<(), crate::error::CmdError> {
    voice_keys::disconnect(&app, user_id.as_deref(), &service)
}

/// Keeps what the user decided about a voice they heard.
#[tauri::command(async)]
pub async fn video_voice_mark(
    engine: String,
    voice: String,
    status: voice_choices::Status,
    note: String,
) -> Result<(), String> {
    blocking(move || voice_choices::mark(&engine, &voice, status, &note)).await
}

#[tauri::command(async)]
pub async fn video_voice_list(
    app: AppHandle,
    engine: String,
    query: String,
    gender: String,
    language: String,
    user_id: Option<String>,
) -> Result<voice::VoiceList, String> {
    blocking(move || {
        voice::list(
            &app,
            &engine,
            &query,
            &gender,
            &language,
            user_id.as_deref(),
        )
    })
    .await
}

/// Finds the faces of a video asset between two times, for the 9:16 reframe. Progress and errors
/// as any tool: `video-tool-progress` under `job_id`.
#[tauri::command(async)]
pub async fn video_reframe_detect(
    app: AppHandle,
    workspace: String,
    slug: String,
    request: serde_json::Value,
    job_id: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || reframe::detect(&app, &workspace, &slug, &request, job_id)).await
}

#[tauri::command]
pub fn video_tool_cancel(job_id: String) {
    // Killing a process tree can block for a moment: never on the main thread.
    std::thread::spawn(move || {
        voice::cancel(&job_id);
        tools::cancel(&job_id);
    });
}

/// Kills every player server, render and task: called when the app quits.
pub fn shutdown_all() {
    scene_preview::shutdown_all();
    player::shutdown_all();
    render::shutdown_all();
    voice::shutdown_all();
    tools::shutdown_all();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_percent_encoded_headers() {
        assert_eq!(percent_decode("D%3A%5Cwork%5Csite"), r"D:\work\site");
        assert_eq!(
            percent_decode("canci%C3%B3n%20final.mp4"),
            "canción final.mp4"
        );
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("a%zzb"), "a%zzb");
    }

    #[test]
    fn a_timeline_the_editor_already_has_comes_back_as_null() {
        let text = "{\n  \"version\": 1\n}\n".to_string();
        let hash = timeline_hash(&text);
        assert_ne!(hash, timeline_hash("{\"version\":1}"));
        // Without `known`, the text as always (the agent's tools and the captions read it so).
        assert_eq!(
            read_timeline_checked(text.clone(), None),
            TimelineRead::Text(text.clone())
        );
        assert_eq!(
            read_timeline_checked(text.clone(), Some(std::slice::from_ref(&hash))),
            TimelineRead::Checked(None)
        );
        assert_eq!(
            read_timeline_checked(text.clone(), Some(&["other".into()])),
            TimelineRead::Checked(Some(TimelineText {
                text: text.clone(),
                hash: hash.clone()
            }))
        );
        assert_eq!(
            serde_json::to_value(read_timeline_checked(text.clone(), None)).unwrap(),
            serde_json::json!(text)
        );
        assert_eq!(
            serde_json::to_value(TimelineRead::Checked(None)).unwrap(),
            serde_json::Value::Null
        );
    }
}
