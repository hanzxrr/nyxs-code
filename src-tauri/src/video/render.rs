//! Rendering videos and stills: the runtime's `nyxs/render.mjs` drives `@remotion/renderer`
//! against a project (`--project <dir>`) and prints one JSON line per event.

use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use super::env;
use super::project;
use super::runtime;

const STILL_TIMEOUT: Duration = Duration::from_secs(5 * 60);
/// Share of the overall progress given to bundling; frames and encoding get the rest.
const BUNDLE_SHARE: f64 = 0.1;
/// Remotion reports every frame, 30 to 60 times a second, and each report was an event the page
/// parsed and rendered the queue for: the bar is told at most this often (about 7 a second).
const PROGRESS_EVERY: Duration = Duration::from_millis(150);

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RenderOpts {
    pub composition_id: String,
    pub codec: String,
    pub crf: Option<u32>,
    pub scale: Option<f64>,
    pub frame_range: Option<[u32; 2]>,
    /// Only GIFs can drop frames (Remotion's `everyNthFrame`); other codecs keep the
    /// composition's rate.
    pub fps: Option<f64>,
    pub audio_codec: Option<String>,
    pub muted: Option<bool>,
    /// The panned WAVs the app made for this render, by asset id and pan, as file paths.
    pub pan_sources: Option<Value>,
    pub output_name: String,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RenderProgress {
    pub render_id: String,
    pub stage: &'static str,
    /// Of the whole job, bundling included.
    pub progress: f64,
    pub rendered_frames: u64,
    pub total_frames: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub eta_secs: Option<u64>,
    /// The ffmpeg encoder in use (`h264_nvenc`, `libx264`...), once it's known.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub encoder: Option<String>,
    /// What draws the frames, `gpu` or `cpu`, once it's known.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub graphics: Option<String>,
    /// The project draws with WebGL: the card builds its shaders before the first frame.
    pub webgl: bool,
    /// What isn't done on the graphics card, as codes the queue puts into words: `graphicsCpu`,
    /// `graphicsOnePage`, `graphicsPlain`, `graphicsFailed`, `encoderCpu`, `encoderFailed`.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub notices: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

struct Job {
    child: Arc<Mutex<Child>>,
    cancelled: Arc<AtomicBool>,
}

/// Stills running now, whose bundles `clean_bundles` must leave alone.
fn stills() -> &'static Mutex<std::collections::HashSet<String>> {
    static S: OnceLock<Mutex<std::collections::HashSet<String>>> = OnceLock::new();
    S.get_or_init(Default::default)
}

/// Keeps `clean_bundles` off a job's bundle while it runs outside this module (posters).
pub(super) fn mark_busy(job: &str, on: bool) {
    let mut s = stills().lock().unwrap_or_else(|e| e.into_inner());
    if on {
        s.insert(job.to_string());
    } else {
        s.remove(job);
    }
}

fn jobs() -> &'static Mutex<HashMap<String, Job>> {
    static J: OnceLock<Mutex<HashMap<String, Job>>> = OnceLock::new();
    J.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn extension(codec: &str) -> Result<&'static str, String> {
    Ok(match codec {
        "h264" | "h265" => "mp4",
        "vp8" | "vp9" => "webm",
        "prores" => "mov",
        "gif" => "gif",
        other => return Err(format!("Unsupported codec: {other}")),
    })
}

/// `out/<name>.<ext>`, with the name reduced to a plain file name and the codec's extension. A name
/// starting with `drafts/` goes to the project's drafts folder instead, which a publish empties.
pub fn output_path(dir: &Path, name: &str, ext: &str) -> PathBuf {
    let name = name.trim();
    let (folder, name) = match name
        .strip_prefix("drafts/")
        .or_else(|| name.strip_prefix("drafts\\"))
    {
        Some(rest) => (super::sweep::DRAFTS_DIR, rest),
        None => ("out", name),
    };
    // Split by hand: on Windows `Path` would read `a:b` as drive `a:` and file `b`.
    let base = name
        .trim()
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .to_string();
    let lower = base.to_ascii_lowercase();
    let stem = lower
        .strip_suffix(&format!(".{ext}"))
        .map(|s| base[..s.len()].to_string())
        .unwrap_or(base);
    let stem: String = stem
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"|?*".contains(c) {
                '-'
            } else {
                c
            }
        })
        .collect();
    let stem = stem.trim().trim_matches('.');
    let stem = if stem.is_empty() { "render" } else { stem };
    dir.join(folder).join(format!("{stem}.{ext}"))
}

/// What render.mjs is asked to do, written to a JSON file it reads (no quoting to get wrong).
pub fn script_opts(
    opts: &RenderOpts,
    output: &Path,
    bundle_dir: &Path,
    comp_fps: Option<f64>,
) -> Value {
    let crf = matches!(opts.codec.as_str(), "h264" | "h265" | "vp8" | "vp9")
        .then_some(opts.crf)
        .flatten();
    let every_nth = match (opts.codec.as_str(), opts.fps, comp_fps) {
        ("gif", Some(f), Some(c)) if f > 0.0 && f < c => Some((c / f).round().max(1.0) as u32),
        _ => None,
    };
    json!({
        "compositionId": opts.composition_id,
        "codec": opts.codec,
        "crf": crf,
        "scale": opts.scale,
        "frameRange": opts.frame_range,
        "everyNthFrame": every_nth,
        "audioCodec": opts.audio_codec,
        "muted": opts.muted.unwrap_or(false),
        "panSources": opts.pan_sources,
        "output": output.to_string_lossy(),
        "bundleDir": bundle_dir.to_string_lossy(),
    })
}

/// One event from render.mjs: `{"type":"progress"|"done"|"error", ...}`.
#[derive(Debug, PartialEq)]
pub enum ScriptEvent {
    Progress {
        stage: &'static str,
        progress: f64,
        rendered: u64,
        total: u64,
    },
    Encoder(String),
    Graphics {
        graphics: String,
        webgl: bool,
    },
    Notice(String),
    Done(String),
    Error(String),
}

pub fn parse_script_line(line: &str) -> Option<ScriptEvent> {
    let v: Value = serde_json::from_str(line.trim()).ok()?;
    let num = |k: &str| v.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    match v.get("type")?.as_str()? {
        "progress" => {
            let stage = match v.get("stage").and_then(Value::as_str) {
                Some("bundling") => "bundling",
                Some("encoding") => "encoding",
                // Another heavy video job on the computer goes first (`nyxs/lib/heavyLock.mjs`).
                Some(s) if super::tools::is_waiting(s) => "queued",
                _ => "rendering",
            };
            Some(ScriptEvent::Progress {
                stage,
                progress: num("progress").clamp(0.0, 1.0),
                rendered: num("renderedFrames") as u64,
                total: num("totalFrames") as u64,
            })
        }
        "encoder" => Some(ScriptEvent::Encoder(
            v.get("encoder")?.as_str()?.to_string(),
        )),
        "graphics" => Some(ScriptEvent::Graphics {
            graphics: v.get("graphics")?.as_str()?.to_string(),
            webgl: v.get("webgl").and_then(Value::as_bool).unwrap_or(false),
        }),
        "notice" => Some(ScriptEvent::Notice(v.get("code")?.as_str()?.to_string())),
        "done" => Some(ScriptEvent::Done(
            v.get("output")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
        )),
        "error" => Some(ScriptEvent::Error(
            v.get("message")
                .and_then(Value::as_str)
                .unwrap_or("The render failed.")
                .to_string(),
        )),
        _ => None,
    }
}

/// Seconds left, from how long the frame stages took to reach `progress`.
pub fn eta(elapsed: Duration, progress: f64) -> Option<u64> {
    (progress > 0.02 && progress < 1.0)
        .then(|| (elapsed.as_secs_f64() * (1.0 - progress) / progress).round() as u64)
}

/// Which of the script's progress reports go to the page (`PROGRESS_EVERY`).
#[derive(Default)]
struct ProgressPace {
    last_sent: Option<Instant>,
}

impl ProgressPace {
    /// A new stage and a stage's end (`stage_done`: its last frame) always go, so the bar never
    /// stays behind a step; the rest once `PROGRESS_EVERY` has passed since the last one sent.
    fn due(
        &mut self,
        prev: &RenderProgress,
        next: &RenderProgress,
        stage_done: bool,
        now: Instant,
    ) -> bool {
        let due = next.stage != prev.stage
            || stage_done
            || self
                .last_sent
                .is_none_or(|t| now.saturating_duration_since(t) >= PROGRESS_EVERY);
        if due {
            self.last_sent = Some(now);
        }
        due
    }
}

fn overall(stage: &str, progress: f64) -> f64 {
    let p = match stage {
        "bundling" => BUNDLE_SHARE * progress,
        // Waiting comes right after bundling: the bar stays where bundling left it.
        "queued" => BUNDLE_SHARE,
        _ => BUNDLE_SHARE + (1.0 - BUNDLE_SHARE) * progress,
    };
    (p * 1000.0).round() / 1000.0
}

fn composition_fps(dir: &Path, id: &str) -> Option<f64> {
    project::read_timeline_value(dir)
        .ok()?
        .get("compositions")?
        .as_array()?
        .iter()
        .find(|c| c.get("id").and_then(Value::as_str) == Some(id))?
        .get("fps")?
        .as_f64()
}

fn new_render_id() -> String {
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("render-{ms}-{}", SEQ.fetch_add(1, Ordering::Relaxed))
}

/// Writes render.mjs's options in the cache and builds `node <runtime>/nyxs/render.mjs
/// --project <dir> <options.json>`. A Nyxs project renders through the runtime's entry; an
/// adopted one through its own entry and packages.
fn render_command(
    app: &AppHandle,
    workspace: &str,
    slug: &str,
    dir: &Path,
    job: &str,
    request: Value,
) -> Result<std::process::Command, String> {
    let runtime = runtime::ready_dir(app)?;
    script_command(&runtime, workspace, slug, dir, job, request)
}

/// `render_command` with the runtime given.
pub(super) fn script_command(
    runtime: &Path,
    workspace: &str,
    slug: &str,
    dir: &Path,
    job: &str,
    mut request: Value,
) -> Result<std::process::Command, String> {
    let light = project::is_light(dir);
    if !light && !dir.join("node_modules").is_dir() {
        return Err(
            "This Remotion project's dependencies are not installed: install them first.".into(),
        );
    }
    request["light"] = json!(light);
    if !light {
        request["entryPoint"] = json!(project::entry_point(dir));
    }
    let script = runtime.join("nyxs").join("render.mjs");
    if !script.is_file() {
        return Err(format!(
            "The render script is missing: {}",
            script.display()
        ));
    }
    let work = project::cache_dir(workspace, slug)?.join("render");
    std::fs::create_dir_all(&work)
        .map_err(|e| format!("Couldn't create {}: {e}", work.display()))?;
    let opts_file = work.join(format!("{job}.json"));
    project::write_json(&opts_file, &request)?;
    let project_arg = dir.to_string_lossy().into_owned();
    let file = opts_file.to_string_lossy().into_owned();
    env::toolchain().node_script(runtime, &script, &["--project", &project_arg, &file])
}

/// Puts a render started with a plain `spawn` (the end-to-end tests') in the renders' job, which
/// keeps it below normal priority: Chrome's GPU process raises itself to above normal, and a
/// job's priority limit is the one thing it can't undo.
#[cfg(all(test, windows))]
pub(super) fn keep_below_normal(child: &Child) {
    crate::agent::cli_process::join_render_job(child);
}

/// Starts a render's Node already in the renders' job: what it starts (Chrome, ffmpeg) is born
/// there too, ends with Nyxs however Nyxs ends, and stays below normal priority.
pub(super) fn spawn_render_process(cmd: &mut std::process::Command) -> std::io::Result<Child> {
    crate::agent::cli_process::spawn_render(cmd)
}

pub fn start(
    app: &AppHandle,
    workspace: &str,
    slug: &str,
    opts: RenderOpts,
) -> Result<String, String> {
    let dir = project::project_dir(workspace, slug)?;
    let ext = extension(&opts.codec)?;
    if opts.composition_id.trim().is_empty() {
        return Err("No composition to render.".into());
    }
    let output = output_path(&dir, &opts.output_name, ext);
    if let Some(parent) = output.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Couldn't create {}: {e}", parent.display()))?;
    }
    let id = new_render_id();
    let bundle_dir = project::cache_dir(workspace, slug)?
        .join("render")
        .join(format!("bundle-{id}"));
    let request = script_opts(
        &opts,
        &output,
        &bundle_dir,
        composition_fps(&dir, &opts.composition_id),
    );
    let mut cmd = render_command(app, workspace, slug, &dir, &id, request)?;
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child =
        spawn_render_process(&mut cmd).map_err(|e| format!("Couldn't start the render: {e}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let child = Arc::new(Mutex::new(child));
    let cancelled = Arc::new(AtomicBool::new(false));
    jobs().lock().unwrap_or_else(|e| e.into_inner()).insert(
        id.clone(),
        Job {
            child: child.clone(),
            cancelled: cancelled.clone(),
        },
    );

    let err_tail = Arc::new(Mutex::new(Vec::<String>::new()));
    let err_reader = stderr.map(|err| {
        let tail = err_tail.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(err).lines().map_while(Result::ok) {
                let mut t = tail.lock().unwrap_or_else(|e| e.into_inner());
                t.push(line);
                let excess = t.len().saturating_sub(20);
                t.drain(..excess);
            }
        })
    });

    let app = app.clone();
    let (workspace, slug) = (workspace.to_string(), slug.to_string());
    let render_id = id.clone();
    let output_str = output.to_string_lossy().into_owned();
    std::thread::spawn(move || {
        let emit = |p: RenderProgress| {
            let _ = app.emit("video-render-progress", p);
        };
        let base = RenderProgress {
            render_id: render_id.clone(),
            stage: "bundling",
            ..Default::default()
        };
        emit(base.clone());
        let mut frames_start: Option<Instant> = None;
        let mut pace = ProgressPace::default();
        // The latest state, sent or not: the end event and the other events build on it.
        let mut last = base.clone();
        let mut done_output: Option<String> = None;
        let mut script_error: Option<String> = None;
        let mut handle_event = |ev: ScriptEvent, last: &mut RenderProgress| match ev {
            ScriptEvent::Progress {
                stage,
                progress,
                rendered,
                total,
            } => {
                if stage == "queued" {
                    // The time left is measured from when its turn comes.
                    frames_start = None;
                } else if stage != "bundling" && frames_start.is_none() {
                    frames_start = Some(Instant::now());
                }
                let p = RenderProgress {
                    render_id: render_id.clone(),
                    stage,
                    progress: overall(stage, progress),
                    rendered_frames: rendered,
                    total_frames: total,
                    eta_secs: frames_start.and_then(|s| eta(s.elapsed(), progress)),
                    encoder: last.encoder.clone(),
                    graphics: last.graphics.clone(),
                    webgl: last.webgl,
                    notices: last.notices.clone(),
                    output_path: None,
                    error: None,
                };
                if p != *last {
                    let due = pace.due(last, &p, progress >= 1.0, Instant::now());
                    *last = p.clone();
                    if due {
                        emit(p);
                    }
                }
            }
            ScriptEvent::Encoder(encoder) => {
                // A CPU retry starts the frames over: the time left is measured from here.
                frames_start = None;
                last.encoder = Some(encoder);
                emit(last.clone());
            }
            ScriptEvent::Graphics { graphics, webgl } => {
                frames_start = None;
                last.graphics = Some(graphics);
                last.webgl = webgl;
                emit(last.clone());
            }
            ScriptEvent::Notice(code) => {
                if !last.notices.contains(&code) {
                    last.notices.push(code);
                    emit(last.clone());
                }
            }
            ScriptEvent::Done(out) => done_output = Some(out),
            ScriptEvent::Error(e) => script_error = Some(e),
        };
        if let Some(out) = stdout {
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                if let Some(ev) = parse_script_line(&line) {
                    handle_event(ev, &mut last);
                }
            }
        }
        if let Some(handle) = err_reader {
            let _ = handle.join();
        }
        let code = child
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .wait()
            .ok()
            .and_then(|s| s.code());
        jobs()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&render_id);
        let mut end = RenderProgress {
            total_frames: last.total_frames,
            rendered_frames: last.rendered_frames,
            encoder: last.encoder.clone(),
            graphics: last.graphics.clone(),
            webgl: last.webgl,
            notices: last.notices.clone(),
            ..base
        };
        if cancelled.load(Ordering::SeqCst) {
            end.stage = "cancelled";
            end.progress = last.progress;
        } else if script_error.is_none() && code == Some(0) && Path::new(&output_str).is_file() {
            end.stage = "done";
            end.progress = 1.0;
            end.rendered_frames = end.total_frames;
            end.output_path = Some(done_output.filter(|o| !o.is_empty()).unwrap_or(output_str));
        } else {
            let tail = env::tail_lines(
                &err_tail
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .join("\n"),
                12,
            );
            end.stage = "error";
            end.progress = last.progress;
            end.error = Some(script_error.unwrap_or_else(|| {
                if tail.is_empty() {
                    format!(
                        "The render stopped (exit {}).",
                        code.map_or("?".into(), |c| c.to_string())
                    )
                } else {
                    tail
                }
            }));
        }
        emit(end);
        clean_bundles(&workspace, &slug);
    });
    Ok(id)
}

pub fn cancel(render_id: &str) -> Result<(), String> {
    let job = jobs()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(render_id)
        .map(|j| (j.child.clone(), j.cancelled.clone()));
    let Some((child, cancelled)) = job else {
        return Ok(());
    };
    cancelled.store(true, Ordering::SeqCst);
    // The waiting thread only takes this lock after the output ends, which the kill causes.
    crate::agent::kill_tree(&mut child.lock().unwrap_or_else(|e| e.into_inner()));
    Ok(())
}

pub fn shutdown_all() {
    let all: Vec<(Arc<Mutex<Child>>, Arc<AtomicBool>)> = jobs()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .values()
        .map(|j| (j.child.clone(), j.cancelled.clone()))
        .collect();
    for (child, cancelled) in all {
        cancelled.store(true, Ordering::SeqCst);
        crate::agent::kill_tree(&mut child.lock().unwrap_or_else(|e| e.into_inner()));
    }
}

/// Renders one frame to PNG: into `out/<name>.png` when a name is given, else into the cache
/// (which also becomes the project's thumbnail in the list).
pub fn still(
    app: &AppHandle,
    workspace: &str,
    slug: &str,
    composition_id: &str,
    frame: u32,
    output_name: Option<&str>,
) -> Result<String, String> {
    let dir = project::project_dir(workspace, slug)?;
    let cache = project::cache_dir(workspace, slug)?;
    let output = match output_name.filter(|n| !n.trim().is_empty()) {
        Some(name) => output_path(&dir, name, "png"),
        None => {
            let safe: String = composition_id
                .chars()
                .map(|c| {
                    if c.is_ascii_alphanumeric() || c == '-' {
                        c
                    } else {
                        '_'
                    }
                })
                .collect();
            cache.join("stills").join(format!("{safe}-{frame}.png"))
        }
    };
    if let Some(parent) = output.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Couldn't create {}: {e}", parent.display()))?;
    }
    let _ = std::fs::remove_file(&output);
    let job = new_render_id().replace("render", "still");
    let request = json!({
        "still": true,
        "compositionId": composition_id,
        "frame": frame,
        "output": output.to_string_lossy(),
        "bundleDir": cache.join("render").join(format!("bundle-{job}")).to_string_lossy(),
    });
    let cmd = render_command(app, workspace, slug, &dir, &job, request)?;
    stills()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(job.clone());
    let out = env::run_capture(cmd, STILL_TIMEOUT);
    stills()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&job);
    clean_bundles(workspace, slug);
    let out = out?;
    let script_error =
        String::from_utf8_lossy(&out.stdout)
            .lines()
            .find_map(|l| match parse_script_line(l) {
                Some(ScriptEvent::Error(e)) => Some(e),
                _ => None,
            });
    if let Some(e) = script_error {
        return Err(format!("The still failed: {e}"));
    }
    if !out.ok() || !output.is_file() {
        return Err(format!("The still failed: {}", out.tail()));
    }
    let _ = std::fs::copy(&output, project::poster_path(workspace, slug)?);
    Ok(output.to_string_lossy().into_owned())
}

/// The compositions a project's own code registers, read through a bundle by render.mjs.
pub fn list_compositions(
    app: &AppHandle,
    workspace: &str,
    slug: &str,
    dir: &Path,
) -> Result<Vec<project::CompositionInfo>, String> {
    let job = new_render_id().replace("render", "list");
    let cache = project::cache_dir(workspace, slug)?;
    let request = json!({
        "list": true,
        "bundleDir": cache.join("render").join(format!("bundle-{job}")).to_string_lossy(),
    });
    let cmd = render_command(app, workspace, slug, dir, &job, request)?;
    stills()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(job.clone());
    let out = env::run_capture(cmd, STILL_TIMEOUT);
    stills()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&job);
    clean_bundles(workspace, slug);
    let out = out?;
    let stdout = String::from_utf8_lossy(&out.stdout);
    for line in stdout.lines() {
        if let Some(ScriptEvent::Error(e)) = parse_script_line(line) {
            return Err(format!("Couldn't list the compositions: {e}"));
        }
        if let Some(list) = parse_compositions_line(line) {
            return Ok(list);
        }
    }
    Err(format!("Couldn't list the compositions: {}", out.tail()))
}

/// `{"type":"compositions","compositions":[{id,width,height,fps,durationInFrames}]}`.
pub fn parse_compositions_line(line: &str) -> Option<Vec<project::CompositionInfo>> {
    let v: Value = serde_json::from_str(line.trim()).ok()?;
    if v.get("type")?.as_str()? != "compositions" {
        return None;
    }
    Some(
        v.get("compositions")?
            .as_array()?
            .iter()
            .filter_map(|c| {
                let id = c.get("id")?.as_str()?.to_string();
                Some(project::CompositionInfo {
                    name: id.clone(),
                    width: c.get("width")?.as_u64()?,
                    height: c.get("height")?.as_u64()?,
                    fps: c.get("fps")?.as_f64()?,
                    duration_in_frames: c.get("durationInFrames")?.as_u64()?,
                    source: "project".into(),
                    id,
                })
            })
            .collect(),
    )
}

/// Bundles from finished renders, which nothing reuses.
pub fn clean_bundles(workspace: &str, slug: &str) {
    let Ok(dir) = project::cache_dir(workspace, slug).map(|c| c.join("render")) else {
        return;
    };
    let mut busy: Vec<String> = jobs()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .keys()
        .cloned()
        .collect();
    busy.extend(
        stills()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .cloned(),
    );
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return;
    };
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        // `bundle-<job>`, its `bundle-<job>-public` staging folder, and `<job>.json`. The
        // webpack cache next to them matches none of these and stays.
        let job = name
            .strip_prefix("bundle-")
            .map(|j| j.strip_suffix("-public").unwrap_or(j))
            .or_else(|| name.strip_suffix(".json"))
            .unwrap_or("");
        if !job.is_empty() && !busy.iter().any(|b| b == job) {
            let p = e.path();
            let _ = if p.is_dir() {
                std::fs::remove_dir_all(p)
            } else {
                std::fs::remove_file(p)
            };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts(codec: &str) -> RenderOpts {
        RenderOpts {
            composition_id: "Main".into(),
            codec: codec.into(),
            crf: Some(18),
            scale: Some(0.5),
            frame_range: Some([0, 59]),
            fps: Some(15.0),
            audio_codec: None,
            muted: Some(true),
            pan_sources: None,
            output_name: "launch".into(),
        }
    }

    #[test]
    fn names_outputs() {
        let dir = Path::new("/p");
        assert_eq!(
            output_path(dir, "launch", "mp4"),
            dir.join("out").join("launch.mp4")
        );
        assert_eq!(
            output_path(dir, "Launch.MP4", "mp4"),
            dir.join("out").join("Launch.mp4")
        );
        assert_eq!(
            output_path(dir, "../../evil", "gif"),
            dir.join("out").join("evil.gif")
        );
        assert_eq!(
            output_path(dir, "  ", "webm"),
            dir.join("out").join("render.webm")
        );
        assert_eq!(
            output_path(dir, "a:b?", "mov"),
            dir.join("out").join("a-b-.mov")
        );
        assert_eq!(
            output_path(dir, "drafts/draft 1", "mp4"),
            dir.join("drafts").join("draft 1.mp4")
        );
        assert_eq!(
            output_path(dir, "drafts/../../x", "png"),
            dir.join("drafts").join("x.png")
        );
        assert_eq!(
            output_path(dir, "videos/drafts/x", "png"),
            dir.join("out").join("x.png")
        );
        assert_eq!(extension("prores").unwrap(), "mov");
        assert!(extension("mp3").is_err());
    }

    #[test]
    fn builds_script_options() {
        let v = script_opts(
            &opts("gif"),
            Path::new("/o.gif"),
            Path::new("/b"),
            Some(60.0),
        );
        assert_eq!(v["crf"], Value::Null);
        assert_eq!(v["everyNthFrame"], 4);
        assert_eq!(v["frameRange"], json!([0, 59]));
        let v = script_opts(
            &opts("h264"),
            Path::new("/o.mp4"),
            Path::new("/b"),
            Some(60.0),
        );
        assert_eq!(v["crf"], 18);
        assert_eq!(v["everyNthFrame"], Value::Null);
        assert_eq!(v["muted"], true);
    }

    #[test]
    fn parses_script_events() {
        assert_eq!(
            parse_script_line(
                r#"{"type":"progress","stage":"rendering","progress":0.5,"renderedFrames":30,"totalFrames":60}"#
            ),
            Some(ScriptEvent::Progress {
                stage: "rendering",
                progress: 0.5,
                rendered: 30,
                total: 60
            })
        );
        assert_eq!(
            parse_script_line(r#"{"type":"done","output":"C:/p/out/a.mp4"}"#),
            Some(ScriptEvent::Done("C:/p/out/a.mp4".into()))
        );
        assert_eq!(
            parse_script_line(r#"{"type":"error","message":"boom"}"#),
            Some(ScriptEvent::Error("boom".into()))
        );
        assert_eq!(
            parse_script_line(r#"{"type":"encoder","encoder":"h264_nvenc"}"#),
            Some(ScriptEvent::Encoder("h264_nvenc".into()))
        );
        assert_eq!(
            parse_script_line(
                r#"{"type":"graphics","graphics":"gpu","device":"RTX","webgl":true}"#
            ),
            Some(ScriptEvent::Graphics {
                graphics: "gpu".into(),
                webgl: true
            })
        );
        assert_eq!(
            parse_script_line(r#"{"type":"graphics","graphics":"cpu","device":null}"#),
            Some(ScriptEvent::Graphics {
                graphics: "cpu".into(),
                webgl: false
            })
        );
        assert_eq!(
            parse_script_line(r#"{"type":"notice","code":"graphicsFailed"}"#),
            Some(ScriptEvent::Notice("graphicsFailed".into()))
        );
        assert_eq!(parse_script_line(r#"{"type":"notice"}"#), None);
        assert_eq!(parse_script_line("Downloading Chrome Headless Shell"), None);
        // Another heavy job's turn: the queue shows it waiting, the bar where bundling left it.
        assert_eq!(
            parse_script_line(
                r#"{"type":"progress","stage":"waiting for render of agloe to finish","progress":0}"#
            ),
            Some(ScriptEvent::Progress {
                stage: "queued",
                progress: 0.0,
                rendered: 0,
                total: 0
            })
        );
        assert_eq!(overall("queued", 0.0), overall("bundling", 1.0));
    }

    #[cfg(windows)]
    #[test]
    fn the_job_holds_a_process_that_tries_to_raise_its_priority() {
        let script = "$p = [Diagnostics.Process]::GetCurrentProcess(); \
                      $p.PriorityClass = 'AboveNormal'; $p.Refresh(); $p.PriorityClass";
        let mut cmd = std::process::Command::new("powershell");
        cmd.args(["-NoProfile", "-Command", script])
            .stdout(Stdio::piped());
        let mut child = cmd.spawn().unwrap();
        keep_below_normal(&child);
        let mut out = String::new();
        std::io::Read::read_to_string(&mut child.stdout.take().unwrap(), &mut out).unwrap();
        child.wait().unwrap();
        assert_eq!(out.trim(), "BelowNormal");
    }

    /// A render's Node starts Chrome and ffmpeg: they all end with Nyxs and stay below normal.
    #[cfg(windows)]
    #[test]
    fn a_render_and_what_it_starts_end_with_the_app() {
        use crate::agent::cli_process::{children_named, in_render_job, yields_to_ui};
        let mut cmd = std::process::Command::new("cmd");
        cmd.args(["/c", "waitfor /T 6 NyxsRenderJobTest >nul"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let mut child = spawn_render_process(&mut cmd).unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let kid = loop {
            if let Some(&kid) = children_named(child.id(), "waitfor.exe").first() {
                break kid;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "cmd never started waitfor"
            );
            std::thread::sleep(Duration::from_millis(20));
        };
        let checks = [
            in_render_job(child.id()),
            in_render_job(kid),
            yields_to_ui(child.id()),
            yields_to_ui(kid),
        ];
        crate::agent::kill_tree(&mut child);
        let _ = child.wait();
        assert_eq!(checks, [true; 4]);
    }

    #[test]
    fn a_render_tells_the_bar_a_few_times_a_second_and_never_skips_a_step() {
        // 600 frames drawn at 30 a second, a report each, then the encoding's own 60.
        let start = Instant::now();
        let reports: Vec<(&'static str, u64, f64, Duration)> = (1..=600u64)
            .map(|f| {
                (
                    "rendering",
                    f,
                    f as f64 / 600.0,
                    Duration::from_millis(f * 1000 / 30),
                )
            })
            .chain((1..=60u64).map(|i| {
                let at = Duration::from_millis(20_000 + i * 50);
                ("encoding", 600, i as f64 / 60.0, at)
            }))
            .collect();
        let mut pace = ProgressPace::default();
        let mut last = RenderProgress::default();
        let (mut before, mut sent) = (0, Vec::new());
        for &(stage, rendered, progress, at) in &reports {
            let p = RenderProgress {
                stage,
                progress: overall(stage, progress),
                rendered_frames: rendered,
                total_frames: 600,
                ..Default::default()
            };
            if p != last {
                before += 1;
                if pace.due(&last, &p, progress >= 1.0, start + at) {
                    sent.push(p.clone());
                }
                last = p;
            }
        }
        let secs = reports.last().unwrap().3.as_secs_f64();
        eprintln!(
            "progress events for a 600-frame render at 30 fps: {before} before ({:.1}/s), {} after ({:.1}/s)",
            before as f64 / secs,
            sent.len(),
            sent.len() as f64 / secs
        );
        assert_eq!(before, 660);
        let rate = sent.len() as f64 / secs;
        assert!((5.0..=10.0).contains(&rate), "{rate} a second");
        // Each stage's first report and its end are sent.
        assert_eq!(
            sent.first().map(|p| (p.stage, p.rendered_frames)),
            Some(("rendering", 1))
        );
        assert!(sent
            .iter()
            .any(|p| p.stage == "rendering" && p.rendered_frames == 600));
        assert_eq!(
            sent.iter()
                .find(|p| p.stage == "encoding")
                .map(|p| p.progress),
            Some(overall("encoding", 1.0 / 60.0))
        );
        assert_eq!(
            sent.last().map(|p| (p.stage, p.progress)),
            Some(("encoding", 1.0))
        );
    }

    #[test]
    fn estimates_time_left() {
        assert_eq!(eta(Duration::from_secs(10), 0.5), Some(10));
        assert_eq!(eta(Duration::from_secs(10), 0.01), None);
        assert_eq!(eta(Duration::from_secs(10), 1.0), None);
        assert_eq!(overall("bundling", 0.5), 0.05);
        assert_eq!(overall("rendering", 1.0), 1.0);
    }

    #[test]
    fn parses_composition_lists() {
        let l = parse_compositions_line(
            r#"{"type":"compositions","compositions":[{"id":"Intro","width":1920,"height":1080,"fps":30,"durationInFrames":150}]}"#,
        )
        .unwrap();
        assert_eq!(l.len(), 1);
        assert_eq!(
            (l[0].id.as_str(), l[0].width, l[0].duration_in_frames),
            ("Intro", 1920, 150)
        );
        assert_eq!(l[0].source, "project");
        assert!(parse_compositions_line(r#"{"type":"done"}"#).is_none());
    }
}
