//! A scene's smooth preview through its real path: the request, the queue, the script and Chrome.
//! Ignored by default: point `NYXS_VIDEO_TOOLS_RUNTIME` at an installed runtime whose `nyxs/` is
//! current and run `cargo test --lib video::scene_preview_e2e -- --ignored --nocapture`.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::project;
use super::scene_preview::{
    request, stop, Host, PreviewState, ScenePreviewRequest, ScenePreviewStatus, DIR,
};

struct Test {
    runtime: PathBuf,
    heard: Mutex<Sender<ScenePreviewStatus>>,
}

impl Host for Test {
    fn runtime(&self) -> Result<PathBuf, String> {
        Ok(self.runtime.clone())
    }
    fn tell(&self, status: ScenePreviewStatus) {
        let _ = self.heard.lock().unwrap().send(status);
    }
}

const SHORT: &str = r#"
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { First } from "./first";
import { Second } from "./second";
const PARTS = [First, Second];
export const Short = () => (
  <AbsoluteFill style={{ background: "navy" }}>
    {PARTS.map((Part, i) => <Sequence key={i} from={i * 60} durationInFrames={60}><Part /></Sequence>)}
  </AbsoluteFill>
);
"#;

fn part(name: &str, color: &str) -> String {
    format!(
        r#"import {{ AbsoluteFill, useCurrentFrame }} from "remotion";
const STYLE = {{ background: "{color}", width: 100, height: 100 }};
export const {name} = () => <AbsoluteFill><div style={{{{ ...STYLE, marginLeft: useCurrentFrame() * 4 }}}} /></AbsoluteFill>;
"#
    )
}

fn ask(near: f64) -> ScenePreviewRequest {
    ScenePreviewRequest {
        composition_id: "Main".into(),
        clip_id: "short".into(),
        near_frame: Some(near),
        force: true,
    }
}

fn until(heard: &Receiver<ScenePreviewStatus>, state: PreviewState) -> Vec<ScenePreviewStatus> {
    let mut all = Vec::new();
    let end = Instant::now() + Duration::from_secs(300);
    while Instant::now() < end {
        let Ok(s) = heard.recv_timeout(Duration::from_secs(300)) else {
            break;
        };
        println!("{:?} {}/{} {:?}", s.state, s.done, s.total, s.reason);
        let last = s.state == state;
        all.push(s);
        if last {
            return all;
        }
    }
    panic!("never {state:?}: {all:?}");
}

#[test]
#[ignore]
fn draws_a_scene_and_redraws_only_what_changed() {
    let runtime = PathBuf::from(
        std::env::var("NYXS_VIDEO_TOOLS_RUNTIME").expect("NYXS_VIDEO_TOOLS_RUNTIME is not set"),
    );
    let base = std::env::temp_dir().join("nyxs-preview-e2e");
    let _ = fs::remove_dir_all(&base);
    std::env::set_var("NYXS_PROJECTS_ROOT", base.join("projects"));
    std::env::set_var("NYXS_ASSET_LIBRARY", base.join("library"));
    let ws = base.join("ws").to_string_lossy().into_owned();
    let dir = base.join("ws").join("videos").join("demo");
    fs::create_dir_all(dir.join("scenes")).unwrap();
    let write = |file: &str, text: &str| fs::write(dir.join("scenes").join(file), text).unwrap();
    write("Short.tsx", SHORT);
    write("first.tsx", &part("First", "red"));
    write("second.tsx", &part("Second", "green"));
    fs::write(
        dir.join("shots.json"),
        r#"{"shots":[{"n":1,"from":0,"to":60},{"n":2,"from":60,"to":120}]}"#,
    )
    .unwrap();
    let timeline = json!({ "version": 1, "assets": [], "compositions": [{
        "id": "Main", "name": "demo", "width": 640, "height": 360, "fps": 30, "durationInFrames": 120, "background": "#000000", "markers": [],
        "tracks": [{ "id": "v", "name": "V", "kind": "video", "clips": [
            { "id": "short", "type": "scene", "file": "Short.tsx", "exportName": "Short", "from": 0, "durationInFrames": 120 },
        ] }],
    }] });
    project::write_json(&dir.join(project::TIMELINE), &timeline).unwrap();

    let (tx, heard) = channel();
    let host: Arc<dyn Host> = Arc::new(Test {
        runtime,
        heard: Mutex::new(tx),
    });
    let started = Instant::now();
    let first = request(&host, &ws, "demo", &ask(70.0)).unwrap();
    assert_eq!((first.state, first.done), (PreviewState::Queued, 0));
    let heard_first = until(&heard, PreviewState::Ready);
    println!("first version in {:?}", started.elapsed());
    // What the user was about to watch came first.
    let one = heard_first.iter().find(|s| s.segments.len() == 1).unwrap();
    assert_eq!(one.segments[0].from, 60);
    let cache = project::cache_dir(&ws, "demo").unwrap().join(DIR);
    let record = |key: &str| -> Value {
        serde_json::from_str(&fs::read_to_string(cache.join(key).join("manifest.json")).unwrap())
            .unwrap()
    };
    let bytes = |key: &str, file: &str| fs::read(cache.join(key).join(file)).unwrap();
    let clean = |dir: &Path| {
        fs::read_dir(dir)
            .unwrap()
            .flatten()
            .all(|e| !e.file_name().to_string_lossy().contains(".part"))
    };
    assert!(!record(&first.key)["transparent"].as_bool().unwrap());
    assert!(clean(&cache.join(&first.key)));
    // Asked again, unchanged: there at once.
    let again = request(&host, &ws, "demo", &ask(0.0)).unwrap();
    assert_eq!((again.state, again.done), (PreviewState::Ready, 120));

    // Only the second shot changes: the first one is the same file.
    write("second.tsx", &part("Second", "gold"));
    let started = Instant::now();
    let second = request(&host, &ws, "demo", &ask(0.0)).unwrap();
    assert_ne!(second.key, first.key);
    let heard_second = until(&heard, PreviewState::Ready);
    println!("one shot changed in {:?}", started.elapsed());
    assert!(heard_second
        .iter()
        .any(|s| s.segments.len() == 1 && s.segments[0].from == 0));
    assert_eq!(
        bytes(&first.key, "0-60.mp4"),
        bytes(&second.key, "0-60.mp4")
    );
    assert_ne!(
        bytes(&first.key, "60-60.mp4"),
        bytes(&second.key, "60-60.mp4")
    );

    // Closed while it draws another version: it stops, and leaves nothing half done.
    write("first.tsx", &part("First", "pink"));
    let third = request(&host, &ws, "demo", &ask(0.0)).unwrap();
    while let Ok(s) = heard.recv_timeout(Duration::from_secs(60)) {
        if s.key == third.key && s.done > 0 {
            break;
        }
    }
    stop(&ws, "demo");
    std::thread::sleep(Duration::from_secs(3));
    assert!(clean(&cache.join(&third.key)));

    // A scene that fails says so, instead of keeping a picture of the fault.
    write(
        "first.tsx",
        "export const First = () => { throw new Error(\"broken on purpose\"); };\n",
    );
    request(&host, &ws, "demo", &ask(0.0)).unwrap();
    let failed = until(&heard, PreviewState::Error);
    assert!(failed
        .last()
        .unwrap()
        .reason
        .as_ref()
        .unwrap()
        .contains("broken on purpose"));
    let _ = fs::remove_dir_all(&base);
}
