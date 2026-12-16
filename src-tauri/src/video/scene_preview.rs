//! The smooth preview of the scene clips: `nyxs/scenePreview.mjs` draws what a scene shows as short
//! MP4s, which the player plays instead of drawing the scene live. A render never uses them. The
//! contract with the player is `src/lib/video/scenePreview.ts`.
//!
//! One scene at a time on the whole app, in the background. Each version of a clip has a key
//! (`scene_source.rs`) and a folder of its own, `<cache>/scene-preview/<key>/`, where every finished
//! stretch stays; the script takes from the earlier ones what is still right.

use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant, SystemTime};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use super::{asset_library, env, player, project, runtime, scene_source};

const EVENT: &str = "video-scene-preview";
pub const DIR: &str = "scene-preview";
/// Versions of a project's clips kept, the last ones used, and the room they may take. A minute of 3D
/// takes about 27 MB; a video with many scene clips needs one version of each.
const KEEP_VERSIONS: usize = 80;
const KEEP_BYTES: u64 = 1024 * 1024 * 1024;
/// A version that failed isn't tried again before this: the player asks every time it needs it.
const RETRY_AFTER: Duration = Duration::from_secs(60);
/// The project changed while it was being drawn: whoever is editing may not have finished.
const CHANGED_PAUSE: Duration = Duration::from_secs(1);

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScenePreviewRequest {
    pub composition_id: String,
    pub clip_id: String,
    #[serde(default)]
    pub near_frame: Option<f64>,
    #[serde(default)]
    pub force: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub from: u32,
    pub duration_in_frames: u32,
    pub url: String,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum PreviewState {
    NotNeeded,
    Unsupported,
    Queued,
    Drawing,
    Ready,
    Error,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScenePreviewStatus {
    pub workspace: String,
    pub slug: String,
    pub composition_id: String,
    pub clip_id: String,
    pub key: String,
    pub state: PreviewState,
    pub done: u32,
    pub total: u32,
    pub segments: Vec<Segment>,
    pub transparent: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// A clip that is waiting for a version.
#[derive(Clone, Debug, PartialEq)]
struct Asker {
    composition_id: String,
    clip_id: String,
}

/// One version of a scene to draw. Two clips that show the same share it.
#[derive(Clone, Debug)]
struct Job {
    workspace: String,
    slug: String,
    key: String,
    total: u32,
    near: u32,
    askers: Vec<Asker>,
    request: Value,
}

impl Job {
    fn is_for(&self, workspace: &str, slug: &str) -> bool {
        self.workspace == workspace && self.slug == slug
    }
}

struct Running {
    job: Job,
    /// None while it starts.
    child: Option<Arc<Mutex<Child>>>,
    stdin: Option<ChildStdin>,
    /// Nobody wants it any more.
    cancelled: bool,
}

#[derive(Default)]
struct Queue {
    waiting: VecDeque<Job>,
    running: Option<Running>,
    working: bool,
    /// What came of versions that can't be drawn, by project and key.
    verdicts: HashMap<(String, String), (PreviewState, String, Instant)>,
    closing: bool,
}

fn queue() -> MutexGuard<'static, Queue> {
    static Q: OnceLock<Mutex<Queue>> = OnceLock::new();
    Q.get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

impl Queue {
    /// `asker` wants `key` now: what it wanted before goes, and what nobody wants stops. Answers the
    /// process to end, if the one drawing was for nothing else.
    fn forget(
        &mut self,
        workspace: &str,
        slug: &str,
        asker: &Asker,
        key: &str,
    ) -> Option<Arc<Mutex<Child>>> {
        let leave = |job: &mut Job| {
            if job.is_for(workspace, slug) && job.key != key {
                job.askers.retain(|a| a != asker);
            }
        };
        self.waiting.iter_mut().for_each(leave);
        self.waiting.retain(|j| !j.askers.is_empty());
        let running = self.running.as_mut()?;
        leave(&mut running.job);
        if running.job.askers.is_empty() && !running.cancelled {
            running.cancelled = true;
            return running.child.clone();
        }
        None
    }

    /// Adds a version to draw, or joins it when it's already there. Answers how it is now.
    fn add(&mut self, job: Job) -> PreviewState {
        let join = |to: &mut Job| {
            for a in &job.askers {
                if !to.askers.contains(a) {
                    to.askers.push(a.clone());
                }
            }
            to.near = job.near;
        };
        if let Some(r) = self.running.as_mut() {
            if r.job.key == job.key && r.job.is_for(&job.workspace, &job.slug) && !r.cancelled {
                join(&mut r.job);
                if let Some(stdin) = r.stdin.as_mut() {
                    // Broken when it's just ending: then there is nothing left to choose.
                    let _ = writeln!(stdin, "{}", json!({ "near": job.near }));
                }
                return PreviewState::Drawing;
            }
        }
        match self
            .waiting
            .iter_mut()
            .find(|j| j.key == job.key && j.is_for(&job.workspace, &job.slug))
        {
            Some(waiting) => join(waiting),
            None => self.waiting.push_back(job),
        }
        PreviewState::Queued
    }

    fn stop(&mut self, wanted: impl Fn(&Job) -> bool) -> Option<Arc<Mutex<Child>>> {
        self.waiting.retain(|j| !wanted(j));
        let running = self.running.as_mut()?;
        if !wanted(&running.job) || running.cancelled {
            return None;
        }
        running.cancelled = true;
        running.child.clone()
    }
}

fn kill(child: Option<Arc<Mutex<Child>>>) {
    if let Some(child) = child {
        crate::agent::kill_tree(&mut child.lock().unwrap_or_else(|e| e.into_inner()));
    }
}

fn folder(workspace: &str, slug: &str, key: &str) -> Result<PathBuf, String> {
    Ok(project::cache_dir(workspace, slug)?.join(DIR).join(key))
}

/// What is drawn of a version: its stretches in order, and whether it lets the background through.
fn drawn(dir: &Path, key: &str) -> (Vec<Segment>, bool) {
    let Some(m) = fs::read_to_string(dir.join("manifest.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
    else {
        return (Vec::new(), false);
    };
    let number = |v: &Value, k: &str| {
        v.get(k)
            .and_then(Value::as_u64)
            .and_then(|n| u32::try_from(n).ok())
    };
    let segments = m
        .get("segments")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|s| {
            let file = s.get("file")?.as_str()?;
            let safe = file.strip_suffix(".mp4").is_some_and(|n| {
                !n.is_empty() && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
            });
            if !safe || !dir.join(file).is_file() {
                return None;
            }
            Some(Segment {
                from: number(s, "from")?,
                duration_in_frames: number(s, "durationInFrames")?,
                url: format!("/{DIR}/{key}/{file}"),
            })
        })
        .collect();
    (
        segments,
        m.get("transparent").and_then(Value::as_bool) == Some(true),
    )
}

/// Marks a version as used now: the folder's own time is what the sweeps look at.
fn touch(dir: &Path) {
    let mark = dir.join("used");
    let _ = fs::remove_file(&mark);
    let _ = fs::write(&mark, b"");
}

/// The versions of a project to drop, newest first in `versions` (folder, size): the ones past the
/// count or the room. The newest always stays.
fn surplus(versions: &[(PathBuf, u64)], keep: usize, room: u64) -> Vec<PathBuf> {
    let mut total = 0;
    versions
        .iter()
        .enumerate()
        .filter(|(i, (_, size))| {
            total += size;
            *i > 0 && (*i >= keep || total > room)
        })
        .map(|(_, (dir, _))| dir.clone())
        .collect()
}

/// Drops a project's oldest versions. A stretch shared by two of them is one file on disk and counts
/// in both, so this errs on the side of keeping less.
fn prune(root: &Path, in_use: &HashSet<String>) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    let mut versions: Vec<(SystemTime, PathBuf, u64)> = entries
        .flatten()
        .filter(|e| !in_use.contains(&*e.file_name().to_string_lossy()))
        .filter_map(|e| {
            let used = e.metadata().ok()?.modified().ok()?;
            let size = fs::read_dir(e.path())
                .ok()?
                .flatten()
                .filter_map(|f| f.metadata().ok())
                .map(|m| m.len())
                .sum();
            Some((used, e.path(), size))
        })
        .collect();
    versions.sort_by_key(|v| std::cmp::Reverse(v.0));
    let versions: Vec<_> = versions.into_iter().map(|(_, d, s)| (d, s)).collect();
    for dir in surplus(&versions, KEEP_VERSIONS, KEEP_BYTES) {
        if let Err(e) = fs::remove_dir_all(&dir) {
            log::info!("video: couldn't drop {}: {e}", dir.display());
        }
    }
}

struct Told<'a> {
    workspace: &'a str,
    slug: &'a str,
    asker: &'a Asker,
    key: &'a str,
    total: u32,
}

fn status(of: &Told, state: PreviewState, reason: Option<String>) -> ScenePreviewStatus {
    let (segments, transparent) = folder(of.workspace, of.slug, of.key)
        .map(|d| drawn(&d, of.key))
        .unwrap_or_default();
    let done = segments.iter().map(|s| s.duration_in_frames).sum();
    ScenePreviewStatus {
        workspace: of.workspace.into(),
        slug: of.slug.into(),
        composition_id: of.asker.composition_id.clone(),
        clip_id: of.asker.clip_id.clone(),
        key: of.key.into(),
        state: if of.total > 0 && done >= of.total {
            PreviewState::Ready
        } else {
            state
        },
        done,
        total: of.total,
        segments,
        transparent,
        reason,
    }
}

/// Where the worker says what happens, and where it finds the runtime: the app, or a test.
pub(super) trait Host: Send + Sync {
    fn runtime(&self) -> Result<PathBuf, String>;
    fn tell(&self, status: ScenePreviewStatus);
}

impl Host for AppHandle {
    fn runtime(&self) -> Result<PathBuf, String> {
        runtime::ready_dir(self)
    }
    fn tell(&self, status: ScenePreviewStatus) {
        let _ = self.emit(EVENT, status);
    }
}

fn tell_all(host: &dyn Host, job: &Job, state: PreviewState, reason: Option<&str>) {
    for asker in &job.askers {
        let of = Told {
            workspace: &job.workspace,
            slug: &job.slug,
            asker,
            key: &job.key,
            total: job.total,
        };
        host.tell(status(&of, state, reason.map(str::to_string)));
    }
}

/// A clip's preview as it is saved now: what there is, at once, and the rest goes to the queue.
pub(super) fn request(
    host: &Arc<dyn Host>,
    workspace: &str,
    slug: &str,
    request: &ScenePreviewRequest,
) -> Result<ScenePreviewStatus, String> {
    let dir = project::project_dir(workspace, slug)?;
    let asker = Asker {
        composition_id: request.composition_id.clone(),
        clip_id: request.clip_id.clone(),
    };
    let answer = |key: &str, total: u32, state, reason: Option<String>| {
        let of = Told {
            workspace,
            slug,
            asker: &asker,
            key,
            total,
        };
        status(&of, state, reason)
    };
    if !project::is_light(&dir) {
        // A Remotion project of its own: its scenes aren't built by the runtime.
        let why = Some("project".into());
        return Ok(answer("-", 0, PreviewState::Unsupported, why));
    }
    let timeline = project::read_timeline_value(&dir)?;
    let runtime = host.runtime()?;
    let library = asset_library::items_dir(&asset_library::library_dir()?);
    let scene = scene_source::read(
        &dir,
        &timeline,
        &runtime,
        &library,
        &request.composition_id,
        &request.clip_id,
    )?;
    let old = queue().forget(workspace, slug, &asker, &scene.key);
    kill(old);

    if let Some(why) = scene.unsupported {
        let why = Some(why.into());
        return Ok(answer(
            &scene.key,
            scene.total,
            PreviewState::Unsupported,
            why,
        ));
    }
    let at = folder(workspace, slug, &scene.key)?;
    if at.is_dir() {
        touch(&at);
    }
    let now = answer(&scene.key, scene.total, PreviewState::NotNeeded, None);
    if now.state == PreviewState::Ready || !(scene.heavy || request.force) {
        return Ok(now);
    }
    if player::is_moving(workspace, slug) {
        return Err("The project is being moved or deleted.".into());
    }
    let job = Job {
        workspace: workspace.into(),
        slug: slug.into(),
        key: scene.key.clone(),
        total: scene.total,
        near: request.near_frame.unwrap_or(0.0).max(0.0) as u32,
        askers: vec![asker.clone()],
        request: scene.request,
    };
    let place = (dir.to_string_lossy().into_owned(), scene.key.clone());
    let (state, start) = {
        let mut q = queue();
        if q.closing {
            return Err("Nyxs is closing.".into());
        }
        if let Some((state, reason, when)) = q.verdicts.get(&place).cloned() {
            // What can't be drawn never will, with the same code; a fault may have been passing.
            if state == PreviewState::Unsupported || when.elapsed() < RETRY_AFTER {
                drop(q);
                return Ok(answer(&scene.key, scene.total, state, Some(reason)));
            }
            q.verdicts.remove(&place);
        }
        let state = q.add(job);
        let start = !q.working;
        q.working = true;
        (state, start)
    };
    if start {
        let host = host.clone();
        std::thread::spawn(move || work(&host));
    }
    Ok(answer(&scene.key, scene.total, state, None))
}

/// Draws what is waiting, one version after another, and ends when there is nothing left.
fn work(host: &Arc<dyn Host>) {
    loop {
        let job = {
            let mut q = queue();
            let Some(job) = q.waiting.pop_front() else {
                q.working = false;
                return;
            };
            q.running = Some(Running {
                job: job.clone(),
                child: None,
                stdin: None,
                cancelled: false,
            });
            job
        };
        tell_all(host.as_ref(), &job, PreviewState::Drawing, None);
        let outcome = draw(host.as_ref(), &job);
        let (job, cancelled) = {
            let mut q = queue();
            let Some(r) = q.running.take() else { continue };
            (r.job, r.cancelled)
        };
        if let Ok(root) = project::cache_dir(&job.workspace, &job.slug) {
            prune(&root.join(DIR), &HashSet::from([job.key.clone()]));
        }
        if cancelled {
            continue;
        }
        let (state, why) = match outcome {
            Ok(Outcome::Done) => {
                tell_all(host.as_ref(), &job, PreviewState::Ready, None);
                continue;
            }
            Ok(Outcome::Changed) => {
                std::thread::sleep(CHANGED_PAUSE);
                ask_again(host, &job);
                continue;
            }
            Ok(Outcome::Unsupported(why)) => (PreviewState::Unsupported, why),
            Err(e) => {
                log::warn!("video: the scene preview of {} failed: {e}", job.slug);
                (PreviewState::Error, e)
            }
        };
        if let Ok(dir) = project::project_dir(&job.workspace, &job.slug) {
            let place = (dir.to_string_lossy().into_owned(), job.key.clone());
            let verdict = (state, why.clone(), Instant::now());
            queue().verdicts.insert(place, verdict);
        }
        tell_all(host.as_ref(), &job, state, Some(&why));
    }
}

/// The project changed under the script: its clips as they are now take its place.
fn ask_again(host: &Arc<dyn Host>, job: &Job) {
    for asker in &job.askers {
        let again = ScenePreviewRequest {
            composition_id: asker.composition_id.clone(),
            clip_id: asker.clip_id.clone(),
            near_frame: Some(f64::from(job.near)),
            force: true,
        };
        // A clip deleted meanwhile has nothing to tell.
        if let Ok(status) = request(host, &job.workspace, &job.slug, &again) {
            host.tell(status);
        }
    }
}

enum Outcome {
    Done,
    Changed,
    Unsupported(String),
}

fn draw(host: &dyn Host, job: &Job) -> Result<Outcome, String> {
    let cache = project::cache_dir(&job.workspace, &job.slug)?;
    // Chrome's profile and the like, removed even when the script is stopped halfway.
    let work = cache
        .join("tools")
        .join(format!("work-{}", super::media::new_id("preview")));
    fs::create_dir_all(&work).map_err(|e| format!("Couldn't create {}: {e}", work.display()))?;
    let result = draw_in(host, job, &cache, &work);
    let _ = fs::remove_dir_all(&work);
    result
}

fn draw_in(host: &dyn Host, job: &Job, cache: &Path, work: &Path) -> Result<Outcome, String> {
    let runtime = host.runtime()?;
    let dir = project::project_dir(&job.workspace, &job.slug)?;
    let script = runtime.join("nyxs").join("scenePreview.mjs");
    if !script.is_file() {
        return Err(format!("The script is missing: {}", script.display()));
    }
    let mut options = job.request.clone();
    options["nearFrame"] = json!(job.near);
    options["watchStdin"] = json!(true);
    options["cacheRoot"] = json!(cache.to_string_lossy());
    options["outDir"] = json!(cache.join(DIR).join(&job.key).to_string_lossy());
    let file = work.join("options.json");
    project::write_json(&file, &options)?;
    let (dir, file) = (dir.to_string_lossy(), file.to_string_lossy());
    let mut cmd = env::toolchain().node_script(&runtime, &script, &["--project", &dir, &file])?;
    for var in ["TMP", "TEMP", "TMPDIR"] {
        cmd.env(var, work);
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // Below normal, as renders: a scene's preview draws in Chrome and encodes with ffmpeg, and at
    // normal priority three of them took the CPU from the window (freezes in the error reports).
    let mut child = super::render::spawn_render_process(&mut cmd)
        .map_err(|e| format!("Couldn't start the scene preview: {e}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let stdin = child.stdin.take();
    let child = Arc::new(Mutex::new(child));
    let wanted = {
        let mut q = queue();
        match q.running.as_mut() {
            Some(r) if !r.cancelled => {
                r.child = Some(child.clone());
                r.stdin = stdin;
                true
            }
            // Cancelled between leaving the queue and starting.
            _ => false,
        }
    };
    if !wanted {
        kill(Some(child));
        return Ok(Outcome::Done);
    }
    let errors = std::thread::spawn(move || {
        let mut tail: VecDeque<String> = VecDeque::new();
        let lines = stderr.map(|e| BufReader::new(e).lines().map_while(Result::ok));
        for line in lines.into_iter().flatten() {
            tail.push_back(line);
            if tail.len() > 12 {
                tail.pop_front();
            }
        }
        Vec::from(tail).join("\n")
    });

    let mut outcome = None;
    let lines = stdout.map(|o| BufReader::new(o).lines().map_while(Result::ok));
    for line in lines.into_iter().flatten() {
        let Ok(event) = serde_json::from_str::<Value>(line.trim()) else {
            continue;
        };
        let text = |k: &str| {
            let v = event.get(k).and_then(Value::as_str);
            v.unwrap_or_default().to_string()
        };
        match event.get("type").and_then(Value::as_str) {
            Some("ready") => {
                // With the clips that want it now: one may have joined since it started.
                let now = queue()
                    .running
                    .as_ref()
                    .filter(|r| !r.cancelled)
                    .map(|r| r.job.clone());
                if let Some(job) = now {
                    tell_all(host, &job, PreviewState::Drawing, None);
                }
            }
            Some("done") => outcome = Some(Ok(Outcome::Done)),
            Some("stale") => outcome = Some(Ok(Outcome::Changed)),
            Some("unsupported") => outcome = Some(Ok(Outcome::Unsupported(text("reason")))),
            Some("error") => outcome = Some(Err(text("message"))),
            _ => {}
        }
    }
    let code = child
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .wait()
        .ok()
        .and_then(|s| s.code());
    let tail = errors.join().unwrap_or_default();
    outcome.unwrap_or_else(|| {
        Err(format!(
            "The scene preview stopped (exit {}): {}",
            code.map_or("?".into(), |c| c.to_string()),
            env::tail_lines(&tail, 12)
        ))
    })
}

/// The project was closed, moved or deleted: nothing more of it is drawn. What is ready stays.
pub fn stop(workspace: &str, slug: &str) {
    let old = queue().stop(|j| j.is_for(workspace, slug));
    kill(old);
}

pub fn shutdown_all() {
    let old = {
        let mut q = queue();
        q.closing = true;
        q.stop(|_| true)
    };
    kill(old);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asker(clip: &str) -> Asker {
        Asker {
            composition_id: "Main".into(),
            clip_id: clip.into(),
        }
    }

    fn job(slug: &str, key: &str, clip: &str) -> Job {
        Job {
            workspace: "/w".into(),
            slug: slug.into(),
            key: key.into(),
            total: 100,
            near: 0,
            askers: vec![asker(clip)],
            request: Value::Null,
        }
    }

    fn run(q: &mut Queue) {
        let job = q.waiting.pop_front().unwrap();
        q.running = Some(Running {
            job,
            child: None,
            stdin: None,
            cancelled: false,
        });
    }

    #[test]
    fn a_new_version_of_a_clip_stops_the_one_before() {
        let mut q = Queue::default();
        assert_eq!(q.add(job("a", "k1", "c1")), PreviewState::Queued);
        q.add(job("a", "other", "c2"));
        run(&mut q);
        q.forget("/w", "a", &asker("c1"), "k2");
        assert!(q.running.as_ref().unwrap().cancelled);
        q.add(job("a", "k2", "c1"));
        let keys: Vec<&str> = q.waiting.iter().map(|j| j.key.as_str()).collect();
        assert_eq!(keys, ["other", "k2"]);
        // Another version again, before its turn came: only the last one waits.
        q.forget("/w", "a", &asker("c1"), "k3");
        assert_eq!(q.waiting.len(), 1);
    }

    #[test]
    fn asking_again_joins_what_is_being_drawn() {
        let mut q = Queue::default();
        q.add(job("a", "k1", "c1"));
        run(&mut q);
        q.forget("/w", "a", &asker("c1"), "k1");
        assert!(!q.running.as_ref().unwrap().cancelled);
        let mut again = job("a", "k1", "c2");
        again.near = 70;
        assert_eq!(q.add(again), PreviewState::Drawing);
        let r = q.running.as_ref().unwrap();
        assert_eq!((r.job.askers.len(), r.job.near), (2, 70));
        // Two clips show it: one changing doesn't stop it for the other.
        q.forget("/w", "a", &asker("c1"), "k9");
        assert!(!q.running.as_ref().unwrap().cancelled);
        // The same key in another project is another version.
        assert_eq!(q.add(job("b", "k1", "c1")), PreviewState::Queued);
    }

    #[test]
    fn closing_a_project_drops_only_its_work() {
        let mut q = Queue::default();
        for (slug, key) in [("a", "k1"), ("a", "k2"), ("b", "k3")] {
            q.add(job(slug, key, key));
        }
        run(&mut q);
        q.stop(|j| j.is_for("/w", "a"));
        assert!(q.running.as_ref().unwrap().cancelled);
        assert_eq!(q.waiting.len(), 1);
        assert_eq!(q.waiting[0].slug, "b");
    }

    #[test]
    fn keeps_the_last_versions_that_fit() {
        let v = |n: &str, size| (PathBuf::from(n), size);
        let list = [v("new", 900), v("b", 60), v("c", 10), v("d", 10)];
        assert_eq!(
            surplus(&list, 12, 950),
            [PathBuf::from("b"), "c".into(), "d".into()]
        );
        assert_eq!(surplus(&list, 2, 5000), [PathBuf::from("c"), "d".into()]);
        assert!(surplus(&list, 12, 5000).is_empty());
        assert!(surplus(&list[..1], 12, 1).is_empty());
    }

    #[test]
    fn reads_only_stretches_that_are_there_and_stay_in_their_folder() {
        let dir = std::env::temp_dir().join(super::super::media::new_id("nyxs-preview"));
        fs::create_dir_all(&dir).unwrap();
        for f in ["0-60.mp4", "90-30.mp4"] {
            fs::write(dir.join(f), "x").unwrap();
        }
        let s = |from: u32, len: u32, file: &str| json!({ "from": from, "durationInFrames": len, "file": file });
        let manifest = json!({ "transparent": true, "segments": [
            s(0, 60, "0-60.mp4"), s(60, 30, "60-30.mp4"), s(90, 30, "90-30.mp4"), s(0, 9, "../0-60.mp4"),
        ] });
        fs::write(dir.join("manifest.json"), manifest.to_string()).unwrap();
        let (segments, transparent) = drawn(&dir, "abc");
        let _ = fs::remove_dir_all(&dir);
        assert!(transparent);
        let urls: Vec<&str> = segments.iter().map(|s| s.url.as_str()).collect();
        assert_eq!(
            urls,
            [
                "/scene-preview/abc/0-60.mp4",
                "/scene-preview/abc/90-30.mp4"
            ]
        );
    }
}
