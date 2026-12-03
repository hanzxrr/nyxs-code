//! A whole narration with the real local voice, downloaded for real (about 115 MB the first time).
//! Ignored by default: point `NYXS_VIDEO_TOOLS_RUNTIME` at a runtime whose `nyxs/` is current and
//! `NYXS_VOICE_ROOT` at a temp folder, and run
//! `cargo test --lib video::voice_e2e_tests -- --ignored --nocapture`.

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::{json, Value};

use super::voice::{narrate, recall, Ctx, VoiceRequest};
use super::{project, tools};

fn request(v: Value) -> VoiceRequest {
    serde_json::from_value(v).unwrap()
}

#[test]
#[ignore]
fn narrates_for_real() {
    let runtime =
        PathBuf::from(std::env::var("NYXS_VIDEO_TOOLS_RUNTIME").expect("NYXS_VIDEO_TOOLS_RUNTIME"));
    std::env::var("NYXS_VOICE_ROOT").expect("NYXS_VOICE_ROOT");
    let base = std::env::temp_dir().join("nyxs-voice-e2e");
    let _ = fs::remove_dir_all(&base);
    std::env::set_var("NYXS_PROJECTS_ROOT", base.join("projects"));
    let dir = base.join("videos").join("demo");
    fs::create_dir_all(dir.join("media")).unwrap();
    let ws = base.to_string_lossy().into_owned();
    let t = project::initial_timeline(
        None,
        "demo",
        &project::Preset {
            width: 360,
            height: 640,
            fps: 30.0,
            duration_in_frames: 90,
        },
    );
    project::write_json(&dir.join(project::TIMELINE), &t).unwrap();
    let stages = std::sync::Mutex::new(Vec::<String>::new());
    let report = |p: tools::ToolProgress| stages.lock().unwrap().push(p.stage);
    let cancelled = AtomicBool::new(false);
    let run = |job: &str, v: Value| {
        narrate(
            &Ctx {
                runtime: &runtime,
                workspace: &ws,
                slug: "demo",
                job,
                report: &report,
                access: Vec::new(),
                now: 0,
                cancelled: &cancelled,
            },
            request(v),
        )
    };
    let lines = json!([
        {"text": "This king built the biggest warship in the world."},
        {"text": "It cost $1,000,000, and it sank in 20 minutes!", "pauseMs": 300},
        {"text": "Nobody was punished."},
    ]);
    let first = run("v1", json!({"lines": lines, "pace": 3.7, "name": "Story"})).unwrap();
    println!("first: {first:#}");
    assert_eq!(first["made"], 3);
    assert_eq!(first["asset"]["src"], "media/Story.wav");
    let pace = first["pace"].as_f64().unwrap();
    assert!((pace / 3.7 - 1.0).abs() < 0.06, "pace {pace}");
    assert!((first["lufs"].as_f64().unwrap() + 16.0).abs() < 0.6);
    assert!(first["peakDb"].as_f64().unwrap() <= -1.0);
    let secs = first["durationSecs"].as_f64().unwrap();
    let wav = fs::metadata(first["path"].as_str().unwrap()).unwrap().len() as f64;
    assert!(
        (wav / (48_000.0 * 4.0) - secs).abs() < 0.05,
        "{wav} bytes, {secs} s"
    );
    let mut last = 0.0;
    for l in first["lines"].as_array().unwrap() {
        for w in l["words"].as_array().unwrap() {
            let (a, b) = (w["start"].as_f64().unwrap(), w["end"].as_f64().unwrap());
            assert!(a >= last - 0.03 && b > a && b <= secs + 0.01, "{w}");
            last = a;
        }
    }

    // Redoing a line makes only that one.
    let kept = recall(&ws, "demo", "media/Story.wav").unwrap();
    let mut again = kept["request"].clone();
    again["lines"][2]["text"] = json!("And nobody was ever punished.");
    let second = run("v2", again).unwrap();
    assert_eq!(second["made"], 1);
    assert_eq!(
        second["lines"][1]["words"], first["lines"][1]["words"],
        "the other lines don't move"
    );
    assert!(recall(&ws, "demo", "media/none.wav").unwrap().is_null());

    let preview = run(
        "v3",
        json!({"lines": [{"text": "Nobody was punished."}], "preview": true}),
    )
    .unwrap();
    assert!(preview.get("asset").is_none());
    assert_eq!(
        fs::read_dir(dir.join("media")).unwrap().count(),
        2,
        "a preview leaves media/ alone"
    );
    let no_key = run(
        "v4",
        json!({"lines": [{"text": "Hi."}], "engine": "cartesia"}),
    )
    .unwrap_err();
    assert!(no_key.contains("no Cartesia API key"), "{no_key}");
    let spanish = run(
        "v5",
        json!({"lines": [{"text": "Hola."}], "language": "es"}),
    )
    .unwrap_err();
    assert!(spanish.contains("only speak English"), "{spanish}");
    cancelled.store(true, Ordering::SeqCst);
    let stopped = run("v6", json!({"lines": [{"text": "Something new."}]})).unwrap_err();
    assert!(stopped.contains("Cancelled"), "{stopped}");
    let stages = stages.lock().unwrap();
    println!(
        "stages: {:?}",
        stages.iter().collect::<std::collections::BTreeSet<_>>()
    );
}

/// Says any request with the real pipeline: `NYXS_VOICE_REQUEST` is a JSON file with the requests by
/// name, and each one's WAV and times are left next to it.
#[test]
#[ignore]
fn says_a_request() {
    let runtime =
        PathBuf::from(std::env::var("NYXS_VIDEO_TOOLS_RUNTIME").expect("NYXS_VIDEO_TOOLS_RUNTIME"));
    std::env::var("NYXS_VOICE_ROOT").expect("NYXS_VOICE_ROOT");
    let file = PathBuf::from(std::env::var("NYXS_VOICE_REQUEST").expect("NYXS_VOICE_REQUEST"));
    let base = std::env::temp_dir().join("nyxs-voice-request");
    std::env::set_var("NYXS_PROJECTS_ROOT", base.join("projects"));
    let dir = base.join("videos").join("demo");
    fs::create_dir_all(dir.join("media")).unwrap();
    let ws = base.to_string_lossy().into_owned();
    let t = project::initial_timeline(
        None,
        "demo",
        &project::Preset {
            width: 1080,
            height: 1920,
            fps: 30.0,
            duration_in_frames: 90,
        },
    );
    project::write_json(&dir.join(project::TIMELINE), &t).unwrap();
    let all: std::collections::BTreeMap<String, Value> =
        serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    for (name, v) in all {
        let made = narrate(
            &Ctx {
                runtime: &runtime,
                workspace: &ws,
                slug: "demo",
                job: &name,
                report: &|_| {},
                access: Vec::new(),
                now: 0,
                cancelled: &AtomicBool::new(false),
            },
            request(v),
        )
        .unwrap();
        println!(
            "{name}: {} s, pace {}, speed {}, {} LUFS, cast {}, made {}, guessed {}",
            made["durationSecs"],
            made["pace"],
            made["speed"],
            made["lufs"],
            made["cast"],
            made["made"],
            made["guessed"]
        );
        let out = file.with_file_name(format!("{name}.wav"));
        fs::copy(made["path"].as_str().unwrap(), out).unwrap();
        project::write_json(&file.with_file_name(format!("{name}.json")), &made).unwrap();
    }
}
