//! What a scene clip draws, read from the project on disk: the files its code is made of, whether it
//! is heavy enough to need a preview, and the key that changes when its picture can. Used by
//! `scene_preview.rs`.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;

use regex::Regex;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

/// Goes up with `VERSION` in `nyxs/scenePreview.mjs`: previews made another way aren't used.
const VERSION: &str = "1";
const CODE: [&str; 5] = ["tsx", "ts", "jsx", "js", "mjs"];
/// What the bundler never takes from a project (`DATA` in `nyxs/bundle.mjs`).
const DATA: [&str; 9] = [
    "media",
    "out",
    "node_modules",
    "timeline.json",
    "nyxs.json",
    "build",
    "dist",
    "drafts",
    "shots.json",
];

/// A clip as the script draws it, and what Nyxs knows about it before drawing.
#[derive(Debug, Clone)]
pub struct Scene {
    pub key: String,
    /// The clip's frames, with those that stay on screen while the next clip comes in.
    pub total: u32,
    /// Draws 3D: too much work to play live.
    pub heavy: bool,
    /// Why a picture can't stand in for it.
    pub unsupported: Option<&'static str>,
    /// The script's options, all but where to write.
    pub request: Value,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn re(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("a valid pattern"))
}

/// The modules a file names, and whether it has an import this can't follow.
fn imports(code: &str) -> (Vec<String>, bool) {
    static STATIC: OnceLock<Regex> = OnceLock::new();
    static ODD: OnceLock<Regex> = OnceLock::new();
    let names = re(
        &STATIC,
        r#"(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([^"'\n]+)["']"#,
    )
    .captures_iter(code)
    .map(|c| c[1].to_string())
    .collect();
    let odd = re(
        &ODD,
        r#"\b(?:import|require)\s*\(\s*[^"'\s)]|import\.meta\.url|require\.context"#,
    );
    (names, odd.is_match(code))
}

/// Without `..` and `.`: the file may not exist, so `canonicalize` won't do.
fn clean(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for c in path.components() {
        match c {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            c => out.push(c),
        }
    }
    out
}

/// The project's file an import is for; `Err` when it should be one and isn't there.
fn resolve(dir: &Path, from: &Path, name: &str) -> Result<Option<PathBuf>, ()> {
    let name = name.split(['?', '#']).next().unwrap_or(name);
    let base = if let Some(rest) = name.strip_prefix("@project/") {
        dir.join(rest)
    } else if name.starts_with('.') {
        from.parent().unwrap_or(dir).join(name)
    } else {
        return Ok(None);
    };
    let base = clean(&base);
    let text = base.to_string_lossy().into_owned();
    let mut tries = vec![base.clone()];
    tries.extend(CODE.iter().map(|e| PathBuf::from(format!("{text}.{e}"))));
    tries.push(PathBuf::from(format!("{text}.json")));
    tries.extend(CODE.iter().map(|e| base.join(format!("index.{e}"))));
    // TypeScript's habit of naming the compiled file.
    for (js, ts) in [
        (".js", ".ts"),
        (".js", ".tsx"),
        (".jsx", ".tsx"),
        (".mjs", ".ts"),
    ] {
        if let Some(stem) = text.strip_suffix(js) {
            tries.push(PathBuf::from(format!("{stem}{ts}")));
        }
    }
    tries.into_iter().find(|p| p.is_file()).map(Some).ok_or(())
}

/// The scene's code: its file and every file of the project it imports. When one can't be followed,
/// everything the bundler could take.
fn sources(dir: &Path, entry: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut found = BTreeMap::new();
    let mut queue = vec![entry.to_path_buf()];
    let mut all = false;
    let rel = |p: &Path| {
        p.strip_prefix(dir)
            .ok()
            .map(|r| r.to_string_lossy().replace('\\', "/"))
    };
    while let Some(file) = queue.pop() {
        let Some(name) = rel(&file) else {
            // Outside the project: no telling what else it needs.
            all = true;
            continue;
        };
        if found.contains_key(&name) {
            continue;
        }
        let Ok(bytes) = fs::read(&file) else {
            all = true;
            continue;
        };
        let is_code = file
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| CODE.contains(&e));
        if is_code {
            let (names, odd) = imports(&String::from_utf8_lossy(&bytes));
            all |= odd;
            for n in names {
                match resolve(dir, &file, &n) {
                    Ok(Some(p)) => queue.push(p),
                    Ok(None) => {}
                    Err(()) => all = true,
                }
            }
        }
        found.insert(name, bytes);
    }
    if all {
        let keep = |e: &walkdir::DirEntry| {
            let name = e.file_name().to_string_lossy();
            e.depth() == 0
                || !(name.starts_with('.') || (e.depth() == 1 && DATA.contains(&name.as_ref())))
        };
        for e in walkdir::WalkDir::new(dir)
            .into_iter()
            .filter_entry(keep)
            .flatten()
            .filter(|e| e.file_type().is_file())
        {
            if let (Some(name), Ok(bytes)) = (rel(e.path()), fs::read(e.path())) {
                found.insert(name, bytes);
            }
        }
    }
    found
}

/// Names, sizes and times of the files in a folder: one replaced under the same name changes the
/// picture.
fn listing(dir: &Path, with_audio: bool) -> BTreeSet<String> {
    const AUDIO: [&str; 7] = ["mp3", "wav", "m4a", "aac", "ogg", "opus", "flac"];
    walkdir::WalkDir::new(dir)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file())
        .filter(|e| {
            let ext = e
                .path()
                .extension()
                .map(|x| x.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default();
            with_audio || !AUDIO.contains(&ext.as_str())
        })
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            let ms = meta
                .modified()
                .ok()?
                .duration_since(std::time::UNIX_EPOCH)
                .ok()?
                .as_millis();
            let rel = e.path().strip_prefix(dir).ok()?.to_string_lossy();
            Some(format!("{}|{}|{ms}", rel.replace('\\', "/"), meta.len()))
        })
        .collect()
}

/// The frames the clip stays on screen past its end, while the next one comes in (`Clip.tsx`).
fn tail_of(clips: &[Value], i: usize) -> u64 {
    let int = |v: &Value, k: &str| v.get(k).and_then(Value::as_u64);
    let Some(next) = clips.get(i + 1) else {
        return 0;
    };
    let end = int(&clips[i], "from").zip(int(&clips[i], "durationInFrames"));
    if end.map(|(a, b)| a + b) != int(next, "from") {
        return 0;
    }
    next.get("transitionIn")
        .filter(|t| t.get("kind").and_then(Value::as_str) != Some("none"))
        .and_then(|t| int(t, "durationInFrames"))
        .unwrap_or(0)
}

/// The fonts the timeline brings that the scene may write with: the project's own, and the families
/// its code names. A text style with nothing else from its clip, so restyling a caption changes
/// nothing here.
fn fonts(timeline: &Value, composition: &Value, code: &str) -> (Vec<Value>, Vec<Value>) {
    let list = |v: &Value, k: &str| {
        v.get(k)
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    };
    let assets = list(timeline, "assets")
        .into_iter()
        .filter(|a| a.get("kind").and_then(Value::as_str) == Some("font"))
        .collect();
    let mut seen = BTreeSet::new();
    for track in list(composition, "tracks") {
        if track.get("hidden").and_then(Value::as_bool) == Some(true) {
            continue;
        }
        for clip in list(&track, "clips") {
            let Some(style) = clip.get("style") else {
                continue;
            };
            let Some(stack) = style.get("fontFamily").and_then(Value::as_str) else {
                continue;
            };
            let first = stack.split(',').next().unwrap_or(stack);
            let family = first.trim().trim_matches(['"', '\'']);
            if !family.is_empty() && code.contains(family) {
                let weight = style
                    .get("fontWeight")
                    .and_then(Value::as_u64)
                    .unwrap_or(400);
                seen.insert((family.to_string(), weight));
            }
        }
    }
    let styles = seen
        .into_iter()
        .map(|(family, weight)| json!({ "fontFamily": family, "fontWeight": weight, "fontSize": 16, "color": "#000000", "align": "left" }))
        .collect();
    (assets, styles)
}

/// What a comment mentions isn't what the scene does.
fn without_comments(code: &str) -> String {
    static COMMENT: OnceLock<Regex> = OnceLock::new();
    re(&COMMENT, r"(?m)^\s*//.*$|/\*(?s:.*?)\*/")
        .replace_all(code, "")
        .into_owned()
}

/// The scene's own sound, which nobody would hear over a silent picture.
fn has_sound(code: &str) -> bool {
    static AUDIO: OnceLock<Regex> = OnceLock::new();
    static VIDEO: OnceLock<Regex> = OnceLock::new();
    re(&AUDIO, r"<(?:Html5)?Audio\b").is_match(code)
        || re(&VIDEO, r"<(?:Html5|Offthread)?Video\b[^>]*>")
            .find_iter(code)
            .any(|m| !m.as_str().contains("muted"))
}

/// Reads a scene clip as it is saved now. `library`: the asset library's items; `runtime`: the
/// installed runtime, whose folder is named after its content.
pub fn read(
    dir: &Path,
    timeline: &Value,
    runtime: &Path,
    library: &Path,
    composition_id: &str,
    clip_id: &str,
) -> Result<Scene, String> {
    static THREE: OnceLock<Regex> = OnceLock::new();
    static TIMELINE: OnceLock<Regex> = OnceLock::new();
    let id_is = |v: &&Value, id: &str| v.get("id").and_then(Value::as_str) == Some(id);
    let composition = timeline
        .get("compositions")
        .and_then(Value::as_array)
        .and_then(|l| l.iter().find(|c| id_is(c, composition_id)))
        .ok_or_else(|| format!("There is no composition \"{composition_id}\"."))?;
    let (clip, tail) = composition
        .get("tracks")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|t| t.get("clips")?.as_array())
        .find_map(|clips| {
            let i = clips.iter().position(|c| id_is(&c, clip_id))?;
            Some((&clips[i], tail_of(clips, i)))
        })
        .ok_or_else(|| format!("There is no clip \"{clip_id}\"."))?;
    if clip.get("type").and_then(Value::as_str) != Some("scene") {
        return Err(format!("The clip \"{clip_id}\" is not a scene."));
    }
    let text = |k: &str| {
        clip.get(k)
            .and_then(Value::as_str)
            .ok_or_else(|| format!("The clip \"{clip_id}\" has no {k}."))
    };
    let (file, export) = (text("file")?, text("exportName")?);
    let length = clip
        .get("durationInFrames")
        .and_then(Value::as_u64)
        .ok_or("The clip has no length.")?;
    let total = u32::try_from(length + tail).map_err(|_| "The clip is too long.")?;

    let module = CODE
        .iter()
        .find_map(|e| file.strip_suffix(&format!(".{e}")))
        .unwrap_or(file);
    let entry = dir.join("scenes").join(format!("{module}.tsx"));
    // Not in the project: one of the scenes every project has, which are part of the runtime.
    let own = clean(&entry).starts_with(dir.join("scenes")) && entry.is_file();
    let files = if own {
        sources(dir, &entry)
    } else {
        BTreeMap::new()
    };
    let code = files
        .iter()
        .filter(|(name, _)| CODE.iter().any(|e| name.ends_with(&format!(".{e}"))))
        .map(|(_, bytes)| String::from_utf8_lossy(bytes).into_owned())
        .collect::<Vec<_>>()
        .join("\n");
    let code = without_comments(&code);
    let heavy = re(
        &THREE,
        r#"["'](?:three(?:/[^"']*)?|@react-three/[^"']+|@remotion/three|@nyxs/3d)["']|webgl"#,
    )
    .is_match(&code);
    let unsupported = if has_sound(&code) {
        Some("sound")
    } else if re(
        &TIMELINE,
        r#"\bgetInputProps\b|["'][^"'\n]*timeline\.json["']"#,
    )
    .is_match(&code)
    {
        // It shows what is in the rest of the timeline, which its key knows nothing about.
        Some("timeline")
    } else {
        None
    };

    let (font_assets, font_clips) = fonts(timeline, composition, &code);
    let pick = |k: &str| composition.get(k).cloned().unwrap_or(Value::Null);
    let drawn_on = json!({
        "id": composition_id, "width": pick("width"), "height": pick("height"), "fps": pick("fps"), "background": pick("background"),
    });
    let sources: Vec<(String, String)> = files
        .iter()
        .map(|(name, bytes)| (name.clone(), hex(&Sha256::digest(bytes))))
        .collect();
    let props = clip.get("props").cloned().unwrap_or(Value::Null);

    let mut h = Sha256::new();
    let mut add = |s: &str| {
        h.update(s.as_bytes());
        h.update([0]);
    };
    add(VERSION);
    add(&runtime.file_name().unwrap_or_default().to_string_lossy());
    add(module);
    add(export);
    add(&props.to_string());
    add(&total.to_string());
    add(&drawn_on.to_string());
    add(&json!([font_assets, font_clips]).to_string());
    for (name, hash) in &sources {
        add(name);
        add(hash);
    }
    // New voices and sounds come all the time, and only a scene that reads sound can show them.
    let with_audio = code.to_lowercase().contains("audio");
    for (root, with_audio) in [
        (dir.join("media"), with_audio),
        (library.to_path_buf(), true),
    ] {
        add("files");
        for f in listing(&root, with_audio) {
            add(&f);
        }
    }
    let key = hex(&h.finalize())[..24].to_string();

    let request = json!({
        "key": key,
        "clip": { "id": clip_id, "file": file, "exportName": export, "props": props },
        "clipFrom": clip.get("from").cloned().unwrap_or(json!(0)),
        "composition": drawn_on,
        "total": total,
        "entry": own.then(|| format!("scenes/{module}.tsx")),
        "sources": sources,
        "fontAssets": font_assets,
        "fontClips": font_clips,
    });
    Ok(Scene {
        key,
        total,
        heavy,
        unsupported,
        request,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Temp(PathBuf);

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn project() -> Temp {
        let dir = std::env::temp_dir().join(super::super::media::new_id("nyxs-scene"));
        for (file, text) in [
            (
                "scenes/Short.tsx",
                "import { Part } from \"./part\";\nimport words from './words.json';\nexport const Short = () => <Part words={words} />;",
            ),
            (
                "scenes/part.tsx",
                "import { World } from \"@nyxs/3d\";\nexport const Part = () => <World camera={[]} />;",
            ),
            ("scenes/words.json", "[1]"),
            ("scenes/Other.tsx", "export const Other = () => null;"),
            ("media/photo.png", "png"),
        ] {
            let path = dir.join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
        Temp(dir)
    }

    fn timeline() -> Value {
        json!({
            "assets": [],
            "compositions": [{
                "id": "Main", "width": 1080, "height": 1920, "fps": 30, "background": "#000000", "durationInFrames": 200,
                "tracks": [
                    { "id": "t1", "clips": [
                        { "id": "a", "type": "scene", "file": "Short", "exportName": "Short", "from": 0, "durationInFrames": 90 },
                        { "id": "b", "type": "scene", "file": "Other.tsx", "exportName": "Other", "from": 90, "durationInFrames": 60,
                          "transitionIn": { "kind": "fade", "durationInFrames": 12 } },
                    ] },
                    { "id": "t2", "clips": [{ "id": "c", "type": "text", "from": 0, "durationInFrames": 10, "style": { "fontFamily": "Anton", "fontWeight": 400 } }] },
                ],
            }],
        })
    }

    fn scene(dir: &Path, timeline: &Value, clip: &str) -> Scene {
        read(
            dir,
            timeline,
            Path::new("/rt/abc"),
            &dir.join("no-library"),
            "Main",
            clip,
        )
        .unwrap()
    }

    #[test]
    fn reads_the_scene_its_imports_and_the_tail_of_a_transition() {
        let p = project();
        let s = scene(&p.0, &timeline(), "a");
        assert!(s.heavy && s.unsupported.is_none());
        assert_eq!(s.total, 102);
        let names: Vec<&str> = s.request["sources"]
            .as_array()
            .unwrap()
            .iter()
            .map(|x| x[0].as_str().unwrap())
            .collect();
        assert_eq!(
            names,
            ["scenes/Short.tsx", "scenes/part.tsx", "scenes/words.json"]
        );
        let light = scene(&p.0, &timeline(), "b");
        assert!(!light.heavy);
        assert_eq!(light.total, 60);
        assert!(read(&p.0, &timeline(), Path::new("/rt/abc"), &p.0, "Main", "c").is_err());
    }

    #[test]
    fn the_key_changes_only_with_what_the_scene_draws() {
        let p = project();
        let before = scene(&p.0, &timeline(), "a").key;
        // Moved, renamed, restyled, another track changed, a file it doesn't import, a new voice.
        let mut t = timeline();
        let clip = &mut t["compositions"][0]["tracks"][0]["clips"][0];
        clip["name"] = json!("Opening");
        clip["opacity"] = json!(0.5);
        clip["transform"] = json!({ "x": 3 });
        t["compositions"][0]["tracks"][1]["clips"][0]["style"]["fontWeight"] = json!(900);
        for c in 0..2 {
            let from = &mut t["compositions"][0]["tracks"][0]["clips"][c]["from"];
            *from = json!(from.as_u64().unwrap() + 30);
        }
        fs::write(p.0.join("scenes/Other.tsx"), "export const Other = 1;").unwrap();
        fs::write(p.0.join("media/voice.mp3"), "voice").unwrap();
        assert_eq!(scene(&p.0, &t, "a").key, before);

        let differs = |t: &Value| assert_ne!(scene(&p.0, t, "a").key, before);
        let mut t = timeline();
        t["compositions"][0]["tracks"][0]["clips"][0]["props"] = json!({ "big": true });
        differs(&t);
        let mut t = timeline();
        t["compositions"][0]["tracks"][0]["clips"][0]["durationInFrames"] = json!(80);
        differs(&t);
        let mut t = timeline();
        t["compositions"][0]["fps"] = json!(60);
        differs(&t);
        fs::write(p.0.join("scenes/words.json"), "[2]").unwrap();
        differs(&timeline());
        fs::write(p.0.join("scenes/words.json"), "[1]").unwrap();
        assert_eq!(scene(&p.0, &timeline(), "a").key, before);
        fs::write(p.0.join("media/photo.png"), "another").unwrap();
        differs(&timeline());
    }

    #[test]
    fn an_import_it_cannot_follow_brings_all_the_code() {
        let p = project();
        fs::write(
            p.0.join("scenes/part.tsx"),
            "const load = (n: string) => import(`./${n}`);",
        )
        .unwrap();
        let s = scene(&p.0, &timeline(), "a");
        let sources = s.request["sources"].to_string();
        assert!(sources.contains("Other.tsx"));
        assert!(!sources.contains("photo.png"));
    }

    #[test]
    fn a_scene_with_its_own_sound_stays_live() {
        assert!(has_sound(r#"<Audio src={x} />"#));
        assert!(has_sound(r#"<OffthreadVideo src={x} />"#));
        assert!(!has_sound(r#"<OffthreadVideo src={x} muted />"#));
        assert!(!has_sound(r#"<VideoWall /> <AudioBook />"#));
        assert!(!has_sound(&without_comments(
            "  // no <Audio> here\n/* nor <Audio>\n there */ const a = 1;"
        )));
    }

    #[test]
    fn fonts_count_only_when_the_scene_names_them() {
        let t = timeline();
        let comp = &t["compositions"][0];
        assert!(fonts(&t, comp, "fillText()").1.is_empty());
        let (_, styles) = fonts(&t, comp, "g.font = '40px Anton'");
        assert_eq!(styles[0]["fontFamily"], "Anton");
    }
}
