//! `reframe`: where the faces are in a clip, frame by frame, for the editor's 9:16 dialog and the
//! agent's `reframe`. The detection itself is `nyxs/reframe.mjs` (YuNet, see `reframe_engine`).

use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use super::{project, reframe_engine as engine, runtime, tools};

const SCRIPT: &str = "reframe.mjs";
const TIMEOUT: Duration = Duration::from_secs(20 * 60);
const MAX_FPS: f64 = 12.0;

/// Finds the faces of the asset in `request.assetId` between `fromMs` and `toMs`, sampling at
/// `fps`. Answers `{width, height, frames: [{ms, faces: [{x, y, w, h, score}]}], tookMs}`, with the
/// boxes in the asset's pixels.
pub fn detect(
    app: &AppHandle,
    workspace: &str,
    slug: &str,
    request: &Value,
    job_id: Option<String>,
) -> Result<Value, String> {
    let dir = project::project_dir(workspace, slug)?;
    let asset_id = request.get("assetId").and_then(Value::as_str).unwrap_or("");
    let (asset, file) = project::find_asset(&dir, asset_id)?;
    if asset.get("kind").and_then(Value::as_str) != Some("video") {
        return Err(format!(
            "Asset {asset_id:?} is not a video: the 9:16 reframe tracks a video's faces."
        ));
    }
    let width = asset.get("width").and_then(Value::as_u64).unwrap_or(0);
    let height = asset.get("height").and_then(Value::as_u64).unwrap_or(0);
    if width == 0 || height == 0 {
        return Err(format!("Asset {asset_id:?} has no width and height in the timeline: re-import it and try again."));
    }
    let from_ms = request
        .get("fromMs")
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        .max(0.0);
    let to_ms = request.get("toMs").and_then(Value::as_f64).unwrap_or(0.0);
    if to_ms <= from_ms {
        return Err("The clip's range is empty.".into());
    }
    let fps = request
        .get("fps")
        .and_then(Value::as_f64)
        .unwrap_or(4.0)
        .clamp(1.0, MAX_FPS);

    let job = job_id.unwrap_or_else(tools::new_job_id);
    let emitter = app.clone();
    let job_for_report = job.clone();
    let report = move |p: tools::ToolProgress| {
        let _ = emitter.emit("video-tool-progress", p);
    };
    let paths = engine::ensure(
        &std::sync::atomic::AtomicBool::new(false),
        &|stage, progress| {
            report(tools::ToolProgress {
                job_id: job_for_report.clone(),
                stage: stage.to_string(),
                progress: Some(progress),
                rendered: None,
                total: None,
            });
        },
    )?;

    let runtime = runtime::ready_dir(app)?;
    let request = json!({
        "task": "detect",
        "model": paths.model.to_string_lossy(),
        "ortDir": paths.ort.to_string_lossy(),
        "file": file.to_string_lossy(),
        "width": width,
        "height": height,
        "fromMs": from_ms,
        "toMs": to_ms,
        "fps": fps,
    });
    let done = tools::run_task(
        tools::Task {
            runtime: &runtime,
            script: SCRIPT,
            project: &dir,
            workspace,
            slug,
            job: &job,
            request,
            timeout: TIMEOUT,
        },
        &report,
    )?;
    let mut out = done;
    if let Some(map) = out.as_object_mut() {
        map.remove("type");
        map.insert("model".into(), json!(engine::VERSION));
    }
    Ok(out)
}
