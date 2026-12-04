//! Sound effects recorded by ElevenLabs with the user's own key, made once and kept in
//! `~/.nyxs/sound-library` so every project reuses them: a kind is paid for only the first time.
//! They stay in the user's data, never in Nyxs itself: ElevenLabs lets the user put them in their
//! videos but not hand them out as a collection. Without a key, or for a kind with no take yet and
//! no key, `sfx.mjs` synthesizes the sound as before.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::AppHandle;

use super::voice_keys as keys;
use super::voice_services::{self as services, Access, Service};

/// v2 goes away on 2027-03-01.
const MODEL: &str = "eleven_text_to_sound_v3";
/// How literally ElevenLabs follows the words (0 to 1): a kind's sound has to be that sound.
const INFLUENCE: f64 = 0.5;
const MAX_DESCRIBE: usize = 200;

/// What ElevenLabs is asked for each kind: the words, the length in seconds, and whether it must
/// loop without a seam (backgrounds, and sounds that go on, like an engine or a clock).
pub const PROMPTS: &[(&str, &str, f64, bool)] = &[
    (
        "hit",
        "Cinematic deep impact hit, one heavy boom with a short low tail, trailer style",
        2.0,
        false,
    ),
    (
        "thud",
        "A heavy sack falling onto a wooden floor, one dull thud, close",
        1.0,
        false,
    ),
    (
        "punch",
        "One punch to the face, a fleshy smack, film fight foley, close",
        0.8,
        false,
    ),
    (
        "boom",
        "A big explosion with a deep rumble and debris falling, outdoors",
        4.0,
        false,
    ),
    (
        "cannon",
        "One old ship cannon firing, a deep boom echoing over the sea",
        3.0,
        false,
    ),
    (
        "crash",
        "A wooden structure collapsing, beams cracking and debris crashing to the ground",
        3.0,
        false,
    ),
    (
        "glass",
        "A window pane shattering, glass breaking and shards falling on a hard floor",
        2.0,
        false,
    ),
    (
        "crack",
        "A thick wooden branch snapping in half, one sharp crack",
        1.0,
        false,
    ),
    (
        "creak",
        "An old wooden ship creaking under strain, a slow long wood creak",
        4.0,
        false,
    ),
    (
        "hammer",
        "One hammer blow driving a nail into wood, with a short metallic ring",
        1.0,
        false,
    ),
    (
        "chain",
        "Heavy iron chains rattling and dragging, close",
        3.0,
        false,
    ),
    (
        "whoosh",
        "A fast clean whoosh of something rushing past the camera, cinematic transition",
        1.2,
        false,
    ),
    (
        "whip",
        "A very short fast swish of air, a quick whip pan swoosh",
        0.6,
        false,
    ),
    (
        "riser",
        "A cinematic tension riser building up in pitch and noise, ending abruptly",
        4.0,
        false,
    ),
    ("pop", "A single cork pop, short and bright", 0.5, false),
    (
        "boing",
        "A cartoon spring boing, a comical bouncy twang",
        1.2,
        false,
    ),
    (
        "slide_up",
        "A cartoon slide whistle going up quickly",
        1.2,
        false,
    ),
    (
        "slide_down",
        "A cartoon slide whistle going down, a comic fall",
        1.5,
        false,
    ),
    (
        "splash",
        "A heavy object falling into water, a big splash with droplets",
        2.5,
        false,
    ),
    (
        "plop",
        "A single small water drop plopping into a glass of water",
        0.6,
        false,
    ),
    (
        "bubbles",
        "Underwater bubbles rising as something sinks, muffled",
        3.0,
        false,
    ),
    (
        "water",
        "A gentle river stream flowing over stones, calm ambience, no birds",
        12.0,
        true,
    ),
    (
        "rain",
        "Steady rain falling on leaves and the ground, calm ambience, no thunder",
        12.0,
        true,
    ),
    (
        "wind",
        "Strong wind blowing and howling outdoors, ambience",
        12.0,
        true,
    ),
    (
        "fire",
        "A campfire crackling and burning, close ambience",
        12.0,
        true,
    ),
    (
        "thunder",
        "A loud thunder crack followed by a long deep rumble rolling away",
        6.0,
        false,
    ),
    (
        "footsteps",
        "Footsteps of one person in shoes walking on a concrete floor at a normal pace",
        4.0,
        false,
    ),
    (
        "running",
        "Several people running fast on a wooden deck",
        3.0,
        false,
    ),
    (
        "march",
        "A group of soldiers marching in step with boots on a dirt road",
        5.0,
        false,
    ),
    (
        "gallop",
        "A horse galloping on a dirt road, hooves, close",
        4.0,
        false,
    ),
    (
        "bell",
        "One strike of a large church bell with a long ringing decay",
        5.0,
        false,
    ),
    (
        "ding",
        "A small bright bell ding, a right answer",
        1.2,
        false,
    ),
    (
        "chime",
        "A quick magical chime glissando with sparkles",
        2.0,
        false,
    ),
    (
        "coin",
        "A few gold coins dropping and clinking on a wooden table",
        1.2,
        false,
    ),
    (
        "tick",
        "A mechanical clock ticking steadily, two ticks a second, close",
        10.0,
        true,
    ),
    (
        "spark",
        "A single electric spark, one short zap",
        0.8,
        false,
    ),
    (
        "electric",
        "Electricity buzzing with crackling arcs, high voltage",
        3.0,
        false,
    ),
    (
        "drum_roll",
        "A snare drum roll growing louder, ending with one cymbal crash",
        3.0,
        false,
    ),
    (
        "fail",
        "Sad trombone, wah wah wah wah, comedic failure",
        2.5,
        false,
    ),
    (
        "laugh",
        "A small audience laughing out loud together",
        3.0,
        false,
    ),
    (
        "gasp",
        "A crowd of people gasping in surprise at once",
        1.5,
        false,
    ),
    (
        "cheer",
        "A crowd cheering and clapping excitedly",
        4.0,
        false,
    ),
    ("boo", "A crowd booing in disapproval", 3.0, false),
    (
        "applause",
        "An audience applauding warmly in a theater",
        5.0,
        false,
    ),
    (
        "crowd",
        "People murmuring in a busy market, crowd walla ambience, no clear words",
        12.0,
        true,
    ),
    (
        "steps_grass",
        "Footsteps of one person walking on grass, close",
        4.0,
        false,
    ),
    (
        "steps_gravel",
        "Footsteps of one person walking on gravel, close",
        4.0,
        false,
    ),
    (
        "steps_wood",
        "Footsteps of one person walking on an old wooden floor with light creaks",
        4.0,
        false,
    ),
    (
        "steps_snow",
        "Footsteps of one person walking on fresh crunchy snow",
        4.0,
        false,
    ),
    (
        "steps_water",
        "Footsteps of one person walking through shallow puddles, splashing",
        4.0,
        false,
    ),
    (
        "door_open",
        "An old wooden door unlatching and slowly creaking open",
        2.5,
        false,
    ),
    (
        "door_close",
        "A wooden door shutting firmly with a latch click",
        1.2,
        false,
    ),
    (
        "knock",
        "Three knocks with knuckles on a wooden door",
        1.5,
        false,
    ),
    (
        "paper",
        "One page of a book being turned, paper rustle, close",
        1.0,
        false,
    ),
    (
        "typewriter",
        "An old mechanical typewriter typing, then its bell and carriage return",
        4.0,
        false,
    ),
    (
        "camera",
        "An old film camera shutter click and film advance",
        1.0,
        false,
    ),
    ("car", "An old car engine idling and rumbling", 8.0, true),
    ("horn", "An old vintage car horn honking twice", 1.5, false),
    (
        "train",
        "A steam train chugging past with its whistle blowing",
        8.0,
        false,
    ),
    (
        "cloth",
        "Clothes rustling as a person moves, fabric foley, close",
        1.2,
        false,
    ),
    (
        "breath",
        "One person taking a deep breath in and sighing out, relieved",
        2.5,
        false,
    ),
    (
        "surprise",
        "A sudden dramatic orchestra hit stab for a shocking reveal",
        2.0,
        false,
    ),
    (
        "suspense",
        "A low dark uneasy drone slowly swelling, suspense ambience, no melody",
        12.0,
        true,
    ),
    (
        "birds",
        "Many birds singing in a garden in the morning, nature ambience",
        12.0,
        true,
    ),
    (
        "crickets",
        "Crickets chirping on a quiet summer night, ambience",
        12.0,
        true,
    ),
    (
        "sea",
        "Waves breaking gently on a sandy beach, ocean ambience, no seagulls",
        12.0,
        true,
    ),
    (
        "leaves",
        "Wind rustling through the leaves of trees, ambience",
        12.0,
        true,
    ),
    (
        "bark",
        "A medium-sized dog barking twice, outdoors, close",
        1.5,
        false,
    ),
    ("meow", "A cat meowing once, close and clear", 1.2, false),
    ("purr", "A cat purring contentedly, very close", 6.0, true),
    ("quack", "A duck quacking a few times, close", 1.5, false),
    (
        "cluck",
        "A hen clucking calmly on a farm, close",
        2.5,
        false,
    ),
    (
        "crow",
        "A rooster crowing loudly at dawn, cock-a-doodle-doo",
        3.0,
        false,
    ),
    ("peep", "Little chicks peeping, close", 2.0, false),
    ("honk", "A goose honking a few times, close", 1.5, false),
    (
        "hoot",
        "An owl hooting softly at night, two hoots",
        2.5,
        false,
    ),
    ("squawk", "A parrot squawking loudly once", 1.0, false),
    (
        "tweet",
        "One small songbird singing a short melody nearby",
        2.5,
        false,
    ),
];

/// One recording in the library.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Take {
    pub id: String,
    pub kind: String,
    /// What the agent described instead of the kind's own words, when it did.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub describe: Option<String>,
    pub prompt: String,
    /// The file, from the library's folder.
    pub file: String,
    pub secs: f64,
    pub made: i64,
}

#[derive(Serialize, Deserialize, Default)]
struct Index {
    takes: Vec<Take>,
}

/// One writer at a time: two `sfx` calls at once would each save the index without the other's take.
static LOCK: Mutex<()> = Mutex::new(());

/// The sounds being recorded right now. A second call for one of them waits for it instead of paying
/// for another take: after a page reload, Nyxs ran the same `make` twice at once and recorded 43 kinds
/// twice (2026-12-04).
static MAKING: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// The right to record a sound, given back when dropped.
struct Making(String);

impl Making {
    fn claim(key: &str) -> Option<Making> {
        let mut all = MAKING.lock().unwrap_or_else(|e| e.into_inner());
        if all.iter().any(|k| k == key) {
            return None;
        }
        all.push(key.to_string());
        Some(Making(key.to_string()))
    }

    /// Claims it, waiting while another call records it.
    fn wait(key: &str) -> Making {
        loop {
            if let Some(m) = Making::claim(key) {
                return m;
            }
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
    }
}

impl Drop for Making {
    fn drop(&mut self) {
        MAKING
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .retain(|k| *k != self.0);
    }
}

fn making_key(kind: &str, describe: Option<&str>) -> String {
    format!("{kind}|{}", describe.unwrap_or(""))
}

/// The library's folder (`NYXS_SOUND_LIBRARY` in tests).
pub fn library_dir() -> Result<PathBuf, String> {
    if let Some(dir) = std::env::var_os("NYXS_SOUND_LIBRARY") {
        return Ok(PathBuf::from(dir));
    }
    Ok(crate::project_paths::home_dir()
        .ok_or("No home folder.")?
        .join(".nyxs")
        .join("sound-library"))
}

fn index_file(dir: &Path) -> PathBuf {
    dir.join("library.json")
}

fn load(dir: &Path) -> Index {
    fs::read(index_file(dir))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save(dir: &Path, index: &Index) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("Couldn't make {}: {e}", dir.display()))?;
    let file = index_file(dir);
    let tmp = file.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(index).map_err(|e| e.to_string())?;
    fs::write(&tmp, text).map_err(|e| format!("Couldn't write {}: {e}", tmp.display()))?;
    fs::rename(&tmp, &file).map_err(|e| format!("Couldn't write {}: {e}", file.display()))
}

fn prompt_of(kind: &str) -> Option<(&'static str, f64, bool)> {
    PROMPTS
        .iter()
        .find(|(k, ..)| *k == kind)
        .map(|(_, p, s, l)| (*p, *s, *l))
}

/// The agent's own words for a sound, tidied: None when it gave none.
fn describe_of(sound: &Value) -> Option<String> {
    let d = sound
        .get("describe")?
        .as_str()?
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    (!d.is_empty()).then(|| d.chars().take(MAX_DESCRIBE).collect())
}

/// The takes that can play a sound: the kind's own, or those made for the same description.
fn takes_for<'a>(
    index: &'a Index,
    dir: &Path,
    kind: &str,
    describe: Option<&str>,
) -> Vec<&'a Take> {
    index
        .takes
        .iter()
        .filter(|t| {
            t.kind == kind && t.describe.as_deref() == describe && dir.join(&t.file).is_file()
        })
        .collect()
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
}

/// Asks ElevenLabs for one more take of a kind (or of a description) and keeps it.
fn make(access: &Access, dir: &Path, kind: &str, describe: Option<&str>) -> Result<Take, String> {
    let (own, secs, looped) =
        prompt_of(kind).ok_or_else(|| format!("Unknown sound \"{kind}\"."))?;
    let prompt = describe.unwrap_or(own).to_string();
    let audio = services::post_bytes(
        access,
        "/v1/sound-generation?output_format=mp3_44100_128",
        json!({
            "text": prompt,
            "model_id": MODEL,
            "duration_seconds": secs,
            "prompt_influence": INFLUENCE,
            "loop": looped,
        }),
    )?;
    // An error page in a 200 would otherwise be kept as a sound and played as noise.
    if audio.len() < 512 || audio.starts_with(b"{") || audio.starts_with(b"<") {
        return Err("ElevenLabs answered without a sound. Try again.".into());
    }
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut index = load(dir);
    let stem = match describe {
        Some(d) => format!("{kind}-{}", &hex(d.as_bytes())[..10]),
        None => kind.to_string(),
    };
    let n = (1..)
        .find(|n| !index.takes.iter().any(|t| t.id == format!("{stem}-{n}")))
        .unwrap_or(1);
    let id = format!("{stem}-{n}");
    let file = format!("{kind}/{id}.mp3");
    let path = dir.join(&file);
    fs::create_dir_all(path.parent().unwrap_or(dir)).map_err(|e| e.to_string())?;
    fs::write(&path, &audio).map_err(|e| format!("Couldn't write {}: {e}", path.display()))?;
    let take = Take {
        id,
        kind: kind.into(),
        describe: describe.map(str::to_string),
        prompt,
        file,
        secs,
        made: now(),
    };
    index.takes.push(take.clone());
    save(dir, &index)?;
    Ok(take)
}

fn hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// A recording for a sound of `sfx.mjs`: its file, and how many times its takes have come round
/// before it (so a repeat can be told apart by a slight change of pitch).
#[derive(Serialize, Debug, PartialEq)]
pub struct Recording {
    pub file: String,
    pub round: u32,
    /// Made to loop: it goes on as long as asked.
    pub looped: bool,
}

/// The recordings for the sounds of a request, in their order (None: synthesize it). A kind with
/// no take yet gets one made when there is an ElevenLabs key; a failure to make one is reported in
/// `warnings` and that sound is synthesized.
pub fn recordings_for(
    dir: &Path,
    access: Option<&Access>,
    sounds: &[Value],
    warnings: &mut Vec<String>,
) -> Vec<Option<Recording>> {
    let mut out = Vec::with_capacity(sounds.len());
    for sound in sounds {
        let kind = sound.get("kind").and_then(Value::as_str).unwrap_or("");
        let describe = describe_of(sound);
        let seed = sound
            .get("seed")
            .and_then(Value::as_u64)
            .unwrap_or(1)
            .max(1) as usize;
        let _making = Making::wait(&making_key(kind, describe.as_deref()));
        let mut takes: Vec<Take> = {
            let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
            takes_for(&load(dir), dir, kind, describe.as_deref())
                .into_iter()
                .cloned()
                .collect()
        };
        if takes.is_empty() && prompt_of(kind).is_some() {
            if let Some(access) = access {
                match make(access, dir, kind, describe.as_deref()) {
                    Ok(t) => takes.push(t),
                    Err(e) => warnings.push(format!("{kind}: {e}")),
                }
            }
        }
        let looped = prompt_of(kind).is_some_and(|(.., l)| l);
        out.push((!takes.is_empty()).then(|| {
            let i = seed - 1;
            Recording {
                file: dir
                    .join(&takes[i % takes.len()].file)
                    .to_string_lossy()
                    .into_owned(),
                round: (i / takes.len()) as u32,
                looped,
            }
        }));
    }
    out
}

/// The user's ElevenLabs access, when they connected a key in Settings.
pub fn access<'a>(
    app: &AppHandle,
    user: Option<&str>,
    cancelled: &'a AtomicBool,
) -> Result<Option<Access<'a>>, String> {
    Ok(
        keys::get(app, user, Service::ElevenLabs)?.map(|key| Access {
            service: Service::ElevenLabs,
            key,
            base: Service::ElevenLabs.default_base().into(),
            cancelled,
        }),
    )
}

/// What the library has, kind by kind.
fn list(dir: &Path) -> Value {
    let index = load(dir);
    let takes: Vec<&Take> = index
        .takes
        .iter()
        .filter(|t| dir.join(&t.file).is_file())
        .collect();
    let missing: Vec<&str> = PROMPTS
        .iter()
        .map(|(k, ..)| *k)
        .filter(|k| !takes.iter().any(|t| t.kind == *k && t.describe.is_none()))
        .collect();
    json!({ "dir": dir.to_string_lossy(), "takes": takes, "missing": missing })
}

/// Takes out the takes the user didn't like, files and all.
fn remove(dir: &Path, ids: &[String]) -> Result<Vec<String>, String> {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut index = load(dir);
    let (gone, kept): (Vec<Take>, Vec<Take>) =
        index.takes.drain(..).partition(|t| ids.contains(&t.id));
    index.takes = kept;
    for t in &gone {
        let _ = fs::remove_file(dir.join(&t.file));
    }
    save(dir, &index)?;
    Ok(gone.into_iter().map(|t| t.id).collect())
}

/// The library as a tool: `list` what is in it, `make` the takes it lacks (or one more take of
/// each kind in `kinds` with `more`), `remove` takes by id.
pub fn run(app: &AppHandle, user: Option<&str>, request: Value) -> Result<Value, String> {
    let dir = library_dir()?;
    let action = request
        .get("action")
        .and_then(Value::as_str)
        .unwrap_or("list");
    let strings = |key: &str| -> Vec<String> {
        request
            .get(key)
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default()
    };
    match action {
        "list" => Ok(list(&dir)),
        "remove" => Ok(json!({ "removed": remove(&dir, &strings("ids"))? })),
        "make" => {
            let cancelled = AtomicBool::new(false);
            let access = access(app, user, &cancelled)?.ok_or(
                "There is no ElevenLabs key in Settings > Voices: the user has to connect one first.",
            )?;
            let more = request
                .get("more")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let asked = strings("kinds");
            let mut made = Vec::new();
            let mut failed = Vec::new();
            for (kind, ..) in PROMPTS {
                if !asked.is_empty() && !asked.iter().any(|k| k == kind) {
                    continue;
                }
                // Another call is recording it: that one is enough.
                let Some(_making) = Making::claim(&making_key(kind, None)) else {
                    continue;
                };
                let has = {
                    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
                    !takes_for(&load(&dir), &dir, kind, None).is_empty()
                };
                if has && !more {
                    continue;
                }
                match make(&access, &dir, kind, None) {
                    Ok(t) => made.push(t.id),
                    Err(e) => {
                        let stop = e.contains("credit") || e.contains("key") || e.contains("plan");
                        failed.push(format!("{kind}: {e}"));
                        // Every next one would fail the same way, and might be charged for nothing.
                        if stop {
                            break;
                        }
                    }
                }
            }
            for k in &asked {
                if prompt_of(k).is_none() {
                    failed.push(format!("{k}: no such sound"));
                }
            }
            Ok(json!({ "made": made, "failed": failed, "dir": dir.to_string_lossy() }))
        }
        other => Err(format!(
            "Unknown action \"{other}\": use list, make or remove."
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::super::voice_services::tests::serve;
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("nyxs-sound-library-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    fn access_to(base: String, cancelled: &AtomicBool) -> Access<'_> {
        Access {
            service: Service::ElevenLabs,
            key: "k".into(),
            base,
            cancelled,
        }
    }

    #[test]
    fn makes_a_kind_once_and_reuses_it() {
        let dir = temp("once");
        let mp3 = "ID3".to_string() + &"x".repeat(2000);
        let (base, seen) = serve(vec![(200, mp3.clone())]);
        let cancelled = AtomicBool::new(false);
        let access = access_to(base, &cancelled);
        let mut warnings = Vec::new();
        let sounds = [
            json!({"kind": "bark", "seed": 1}),
            json!({"kind": "bark", "seed": 2}),
        ];
        let got = recordings_for(&dir, Some(&access), &sounds, &mut warnings);
        assert!(warnings.is_empty(), "{warnings:?}");
        let first = got[0].as_ref().unwrap();
        assert!(first.file.ends_with("bark-1.mp3"));
        assert_eq!(fs::read_to_string(&first.file).unwrap(), mp3);
        // One take: the second seed plays it again, one round later.
        assert_eq!(
            got[1].as_ref().unwrap(),
            &Recording {
                file: first.file.clone(),
                round: 1,
                looped: false
            }
        );
        let asked = seen.lock().unwrap().join("\n");
        assert_eq!(asked.matches("POST /v1/sound-generation").count(), 1);
        assert!(asked.contains("xi-api-key: k") && asked.contains("dog barking"));
        // A new call, with no service at all, still finds it.
        let again = recordings_for(&dir, None, &sounds[..1], &mut warnings);
        assert_eq!(again[0].as_ref().unwrap().file, first.file);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_sound_is_recorded_by_one_call_at_a_time() {
        let first = Making::claim("race-a|").unwrap();
        assert!(Making::claim("race-a|").is_none());
        assert!(Making::claim("race-b|").is_some());
        let waiting = std::thread::spawn(|| Making::wait("race-a|").0.clone());
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(!waiting.is_finished());
        drop(first);
        assert_eq!(waiting.join().unwrap(), "race-a|");
        assert!(Making::claim("race-a|").is_some());
    }

    #[test]
    fn without_a_take_or_a_key_it_is_synthesized() {
        let dir = temp("none");
        let mut warnings = Vec::new();
        let got = recordings_for(&dir, None, &[json!({"kind": "meow"})], &mut warnings);
        assert_eq!(got, vec![None]);
        assert!(warnings.is_empty());
    }

    #[test]
    fn a_failure_is_a_warning_and_nothing_is_kept() {
        let dir = temp("fail");
        let (base, _) = serve(vec![(
            402,
            r#"{"detail":{"status":"quota_exceeded","message":"no"}}"#.into(),
        )]);
        let cancelled = AtomicBool::new(false);
        let access = access_to(base, &cancelled);
        let mut warnings = Vec::new();
        let got = recordings_for(
            &dir,
            Some(&access),
            &[json!({"kind": "meow"})],
            &mut warnings,
        );
        assert_eq!(got, vec![None]);
        assert!(
            warnings[0].starts_with("meow:") && warnings[0].contains("credit"),
            "{warnings:?}"
        );
        assert!(load(&dir).takes.is_empty());
    }

    #[test]
    fn a_description_is_its_own_sound_and_removing_takes_it_out() {
        let dir = temp("describe");
        let (base, seen) = serve(vec![(200, "ID3".to_string() + &"y".repeat(900))]);
        let cancelled = AtomicBool::new(false);
        let access = access_to(base, &cancelled);
        let mut warnings = Vec::new();
        let sound = json!({"kind": "crack", "describe": "  a ship's  mast snapping in a storm "});
        let got = recordings_for(&dir, Some(&access), &[sound], &mut warnings);
        let file = got[0].as_ref().unwrap().file.clone();
        assert!(seen.lock().unwrap()[0].contains("a ship's mast snapping in a storm"));
        let listed = list(&dir);
        assert!(listed["missing"]
            .as_array()
            .unwrap()
            .iter()
            .any(|k| k == "crack"));
        let id = listed["takes"][0]["id"].as_str().unwrap().to_string();
        assert_eq!(remove(&dir, std::slice::from_ref(&id)).unwrap(), vec![id]);
        assert!(!Path::new(&file).exists() && load(&dir).takes.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn every_kind_has_words_and_a_length_elevenlabs_takes() {
        for (kind, prompt, secs, _) in PROMPTS {
            assert!(prompt.len() > 12 && prompt.len() < 450, "{kind}");
            assert!((0.5..=30.0).contains(secs), "{kind}");
        }
        let mut kinds: Vec<_> = PROMPTS.iter().map(|(k, ..)| *k).collect();
        kinds.sort();
        kinds.dedup();
        assert_eq!(kinds.len(), PROMPTS.len());
    }
}
