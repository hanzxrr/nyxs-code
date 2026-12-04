//! `voice`: a narration said line by line by the local voice (`voice_engine`) or a service
//! (`voice_services`), and joined by the runtime's `nyxs/voice.mjs` into one leveled WAV in `media/`
//! with the time of every word.
//!
//! A narration can have a cast: a line, or a part of one, is said by a character with a voice of its
//! own. Whatever no character says is the narrator's.
//!
//! Each line is kept in the project's cache under what made it, so redoing one line, changing the
//! pauses or running it again after a failure never makes (or pays for) the others twice. The
//! narration's lines and times are kept too, for captions and for redoing a line later.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

use super::voice_plan::{self as plan, Bill, Item};
use super::voice_services::{self as services, Access, Service, ServiceVoice, Speech, Tone};
use super::{
    project, runtime, tools, voice_choices as choices, voice_engine as engine, voice_keys as keys,
};

const SCRIPT: &str = "voice.mjs";
const SPEAK_TIMEOUT: Duration = Duration::from_secs(30 * 60);
const ASSEMBLE_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const MAX_CHARS: usize = 20_000;
const MAX_LINES: usize = 400;
/// Words per second the local voices say at speed 1, for a first guess at a pace.
const LOCAL_PACE: f64 = 2.95;
const PACE_TRIES: usize = 5;
const LIBRARY_RESULTS: usize = 5;
/// How fast a local character goes beside a narrator of a service, whose pace isn't known.
const BESIDE_SERVICE_SPEED: f64 = 1.2;
/// Semitones a voice can go up or down before it sounds like a toy.
const MAX_PITCH: f64 = 4.0;
/// Who says what no character does, in `cast` and in what the caller reads.
pub const NARRATOR: &str = "narrator";

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct LineRequest {
    pub text: String,
    pub speed: Option<f64>,
    pub pause_ms: Option<f64>,
    pub pronunciations: BTreeMap<String, String>,
    /// Asking for another take of the same words.
    pub take: u32,
    /// Who says the line; the narrator when it's missing.
    pub speaker: Option<String>,
    /// The line in stretches, when several speakers share it. Together they are `text`.
    pub parts: Vec<PartRequest>,
    /// Who says what the line has between quotes, as it was asked: `parts` comes from it, and it's
    /// kept so that a redone line can be split again.
    pub quote: Value,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PartRequest {
    pub text: String,
    pub speaker: Option<String>,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct CastMember {
    /// Whose voice it is; the narration's engine when it's missing.
    pub engine: Option<String>,
    pub model: Option<String>,
    pub voice: Option<String>,
    pub speed: Option<f64>,
    /// Semitones up or down.
    pub pitch: Option<f64>,
    /// Its own settings; the narration's when it has the narration's engine.
    pub tone: Tone,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct VoiceRequest {
    pub lines: Vec<LineRequest>,
    pub engine: String,
    pub model: Option<String>,
    pub voice: Option<String>,
    pub speed: Option<f64>,
    pub pace: Option<f64>,
    pub language: Option<String>,
    pub emotion: Option<String>,
    /// ElevenLabs' settings for every voice of the narration's engine.
    pub tone: Tone,
    pub pronunciations: BTreeMap<String, String>,
    pub gap_ms: Option<f64>,
    /// The least silence when another speaker starts.
    pub turn_ms: Option<f64>,
    pub max_pause_ms: Option<f64>,
    pub loudness: Option<f64>,
    pub cast: BTreeMap<String, CastMember>,
    /// "speakers": one file per speaker instead of one for all.
    pub tracks: Option<String>,
    pub name: Option<String>,
    pub preview: bool,
    /// The most credits the user agreed to spend on this. Without it nothing is paid for: the answer
    /// is what it would cost.
    pub max_credits: Option<u64>,
    /// The result isn't for something that earns money.
    pub non_commercial: bool,
}

fn jobs() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    static J: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
    J.get_or_init(Default::default)
}

/// Stops a narration being made; the script it may be running is `tools::cancel`'s.
pub fn cancel(job: &str) {
    if let Some(flag) = jobs().lock().unwrap_or_else(|e| e.into_inner()).get(job) {
        flag.store(true, Ordering::SeqCst);
    }
}

pub fn shutdown_all() {
    for flag in jobs().lock().unwrap_or_else(|e| e.into_inner()).values() {
        flag.store(true, Ordering::SeqCst);
    }
}

/// The words of a line, an audio tag (`[laughs]`) apart from the words around it.
fn words_of(text: &str) -> Vec<String> {
    text.replace('[', " [")
        .replace(']', "] ")
        .split_whitespace()
        .map(str::to_string)
        .collect()
}

/// The words without the audio tags: what the captions show, and what a voice that would read
/// the tags aloud is asked.
fn untagged(words: &[String]) -> Vec<String> {
    let mut tag = false;
    words
        .iter()
        .filter(|w| {
            tag |= w.starts_with('[');
            let keep = !tag;
            if w.ends_with(']') {
                tag = false;
            }
            keep
        })
        .cloned()
        .collect()
}

/// A written word without the marks around it, as pronunciations name it.
fn core_of(word: &str) -> (&str, &str, &str) {
    let mark = |c: char| !c.is_alphanumeric() && !matches!(c, '$' | '£' | '€' | '%' | '&' | '+');
    let start = word.find(|c| !mark(c)).unwrap_or(word.len());
    let end = word
        .rfind(|c| !mark(c))
        .map(|i| i + word[i..].chars().next().map_or(0, char::len_utf8))
        .unwrap_or(start);
    (&word[..start], &word[start..end], &word[end..])
}

/// What a service is asked to say for each written word. Phonemes between slashes are the local
/// voice's, so there the word stays as written.
fn spoken_words(words: &[String], say: &BTreeMap<String, String>) -> Vec<String> {
    words
        .iter()
        .map(|w| {
            let (open, core, close) = core_of(w);
            match say.get(&core.to_lowercase()) {
                Some(s) if !s.starts_with('/') => format!("{open}{s}{close}"),
                _ => w.clone(),
            }
        })
        .collect()
}

fn say_of(req: &VoiceRequest, line: &LineRequest) -> BTreeMap<String, String> {
    req.pronunciations
        .iter()
        .chain(&line.pronunciations)
        .map(|(k, v)| (core_of(k.trim()).1.to_lowercase(), v.trim().to_string()))
        .filter(|(k, v)| !k.is_empty() && !v.is_empty())
        .collect()
}

fn check(req: &VoiceRequest) -> Result<(), String> {
    let empty = |t: &str| untagged(&words_of(t)).is_empty();
    if req.lines.is_empty()
        || req
            .lines
            .iter()
            .any(|l| empty(&l.text) || l.parts.iter().any(|p| empty(&p.text)))
    {
        return Err("Every line needs something to say.".into());
    }
    for who in req.lines.iter().flat_map(|l| {
        l.parts
            .iter()
            .filter_map(|p| p.speaker.as_deref())
            .chain(l.speaker.as_deref())
    }) {
        if who != NARRATOR && !req.cast.contains_key(who) {
            return Err(format!(
                "{who:?} speaks but isn't in cast. Cast: {}.",
                req.cast.keys().cloned().collect::<Vec<_>>().join(", ")
            ));
        }
    }
    for (who, c) in &req.cast {
        if who != NARRATOR && c.voice.as_deref().is_none_or(empty) {
            return Err(format!("cast.{who} needs a voice."));
        }
        c.tone.check(&format!("cast.{who}."))?;
        if c.pitch.unwrap_or(0.0).abs() > MAX_PITCH {
            return Err(format!(
                "cast.{who}.pitch is in semitones, from -{MAX_PITCH} to {MAX_PITCH}."
            ));
        }
    }
    req.tone.check("")?;
    if req.lines.len() > MAX_LINES {
        return Err(format!("A narration has at most {MAX_LINES} lines."));
    }
    let chars: usize = req.lines.iter().map(|l| l.text.chars().count()).sum();
    if chars > MAX_CHARS {
        return Err(format!(
            "The text has {chars} characters: a narration takes at most {MAX_CHARS}."
        ));
    }
    Ok(())
}

/// A voice as it'll be used.
#[derive(Clone, Debug)]
struct Speaker {
    name: String,
    engine: String,
    /// None for the local voice.
    service: Option<Service>,
    model: String,
    range: (f64, f64),
    voice: String,
    /// Its own speed, or the narration's.
    speed: Option<f64>,
    pitch: f64,
    /// What to multiply a speed by for this voice to go at the pace of the others.
    tempo: f64,
    tone: Tone,
}

/// A stretch ready to be said by one voice, and where its result is kept.
struct Line {
    /// Which of the request's lines it belongs to.
    group: usize,
    /// As written.
    words: Vec<String>,
    /// As asked of the voice: a stretch another voice goes on with doesn't end like a sentence.
    asked: Vec<String>,
    speaker: String,
    service: Option<Service>,
    model: String,
    voice: String,
    pitch: f64,
    tone: Tone,
    say: BTreeMap<String, String>,
    speed: f64,
    /// Its speed is its own, so a target pace doesn't change it.
    fixed: bool,
    pause: Option<f64>,
    pcm: PathBuf,
    meta: PathBuf,
}

impl Line {
    fn done(&self) -> bool {
        self.meta.is_file() && self.pcm.is_file()
    }

    /// From what makes the line, so asking for the same one again sounds the same.
    fn seed(&self) -> u32 {
        let name = self.pcm.file_stem().unwrap_or_default().to_string_lossy();
        u32::from_str_radix(&name[..name.len().min(8)], 16).unwrap_or(1)
    }
}

fn key(parts: &Value) -> String {
    Sha256::digest(parts.to_string().as_bytes())
        .iter()
        .take(16)
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// The stretches of a line: who says each, and its words.
fn stretches(l: &LineRequest) -> Vec<(String, Vec<String>)> {
    let who = |s: &Option<String>| s.clone().unwrap_or_else(|| NARRATOR.to_string());
    if l.parts.is_empty() {
        return vec![(who(&l.speaker), words_of(&l.text))];
    }
    let mut out: Vec<(String, Vec<String>)> = Vec::new();
    for p in &l.parts {
        let (name, words) = (
            who(&p.speaker.clone().or_else(|| l.speaker.clone())),
            words_of(&p.text),
        );
        match out.last_mut() {
            Some((last, all)) if *last == name => all.extend(words),
            _ => out.push((name, words)),
        }
    }
    out
}

/// The stretches of a request at a speed, each with its place in the cache.
fn lines_at(dir: &Path, req: &VoiceRequest, speakers: &[Speaker], speed: f64) -> Vec<Line> {
    let mut out = Vec::new();
    for (group, l) in req.lines.iter().enumerate() {
        let say = say_of(req, l);
        let all = stretches(l);
        let count = all.len();
        for (i, (name, words)) in all.into_iter().enumerate() {
            let Some(s) = speakers.iter().find(|s| s.name == name) else {
                continue;
            };
            let last = i + 1 == count;
            let tags = s.service == Some(Service::ElevenLabs) && services::takes_tags(&s.model);
            let mut asked = if tags {
                words.clone()
            } else {
                untagged(&words)
            };
            let words = untagged(&words);
            if let (false, Some(w)) = (last, asked.last_mut()) {
                if w.ends_with(|c: char| c.is_alphanumeric()) {
                    w.push(',');
                }
            }
            let own = l.speed.or(s.speed);
            // Said slower by as much as the pitch will speed it up, so that it lasts the same.
            let up = 2f64.powf(s.pitch / 12.0);
            let at = own.unwrap_or(speed) * s.tempo / up;
            let at = (at.clamp(s.range.0, s.range.1) * 100.0).round() / 100.0;
            let mut what = json!({
                "engine": s.engine, "model": s.model, "voice": s.voice, "speed": at,
                "language": req.language, "emotion": req.emotion,
                "words": asked, "say": say, "take": l.take,
            });
            // Only when set, so the lines made before there were settings keep their place.
            if s.service == Some(Service::ElevenLabs) && !s.tone.is_default() {
                what["tone"] = json!(s.tone);
            }
            let id = key(&what);
            out.push(Line {
                group,
                words,
                asked,
                speaker: name,
                service: s.service,
                model: s.model.clone(),
                voice: s.voice.clone(),
                pitch: s.pitch,
                tone: s.tone.clone(),
                say: say.clone(),
                speed: at,
                fixed: own.is_some(),
                pause: if last { l.pause_ms } else { None },
                pcm: dir.join(format!("{id}.pcm")),
                meta: dir.join(format!("{id}.json")),
            });
        }
    }
    out
}

pub(super) struct Ctx<'a> {
    pub runtime: &'a Path,
    pub workspace: &'a str,
    pub slug: &'a str,
    pub job: &'a str,
    pub report: tools::Report<'a>,
    /// The key and address of each service that has a key.
    pub access: Vec<Access<'a>>,
    /// Now, as a unix time.
    pub now: i64,
    pub cancelled: &'a AtomicBool,
}

impl Ctx<'_> {
    fn progress(&self, stage: &str, progress: f64) {
        (self.report)(tools::ToolProgress {
            job_id: self.job.to_string(),
            stage: stage.to_string(),
            progress: Some(progress.clamp(0.0, 1.0)),
            ..Default::default()
        });
    }

    fn access_to(&self, service: Service) -> Result<&Access<'_>, String> {
        self.access.iter().find(|a| a.service == service).ok_or_else(|| {
            format!("There is no {} API key saved in Nyxs, so its voices can't be used. The user can add it in Settings > Voice. A free local voice is another voice: use it instead only if the user says so.", service.name())
        })
    }

    fn script(&self, project: &Path, request: Value, timeout: Duration) -> Result<Value, String> {
        if self.cancelled.load(Ordering::SeqCst) {
            return Err("Cancelled.".into());
        }
        tools::run_task(
            tools::Task {
                runtime: self.runtime,
                script: SCRIPT,
                project,
                workspace: self.workspace,
                slug: self.slug,
                job: self.job,
                request,
                timeout,
            },
            self.report,
        )
    }
}

fn speak_local(ctx: &Ctx, project: &Path, lines: &[Line]) -> Result<usize, String> {
    let todo: Vec<&Line> = lines
        .iter()
        .filter(|l| l.service.is_none() && !l.done())
        .collect();
    if todo.is_empty() {
        return Ok(0);
    }
    let mut dir = PathBuf::new();
    let mut ready: Vec<&str> = Vec::new();
    for l in &todo {
        if ready.contains(&l.voice.as_str()) {
            continue;
        }
        dir = engine::ensure(engine::find_voice(&l.voice)?, ctx.cancelled, &|stage, p| {
            ctx.progress(stage, p)
        })?;
        ready.push(&l.voice);
    }
    let request = json!({
        "task": "speak",
        "engineDir": dir.to_string_lossy(),
        "lines": todo.iter().map(|l| json!({
            "words": l.asked, "voice": l.voice, "say": l.say, "speed": l.speed,
            "pcm": l.pcm.to_string_lossy(), "meta": l.meta.to_string_lossy(),
        })).collect::<Vec<_>>(),
    });
    ctx.script(project, request, SPEAK_TIMEOUT)?;
    Ok(todo.len())
}

fn speak_service(ctx: &Ctx, req: &VoiceRequest, lines: &[Line]) -> Result<(usize, usize), String> {
    let language = req.language.as_deref().unwrap_or("en");
    let texts: Vec<String> = lines
        .iter()
        .map(|l| spoken_words(&l.asked, &l.say).join(" "))
        .collect();
    let (mut made, mut chars) = (0, 0);
    // What's around a line helps its tone, when the same voice says it.
    let near = |i: Option<usize>, voice: &str| {
        let i = i.filter(|i| lines.get(*i).is_some_and(|l| l.voice == voice))?;
        Some(texts[i].as_str())
    };
    for (i, line) in lines.iter().enumerate() {
        let Some(service) = line.service.filter(|_| !line.done()) else {
            continue;
        };
        ctx.progress("Recording the voice", i as f64 / lines.len() as f64);
        let said = services::speak(
            ctx.access_to(service)?,
            &Speech {
                text: &texts[i],
                voice: &line.voice,
                model: &line.model,
                seed: line.seed(),
                speed: line.speed,
                language,
                emotion: req.emotion.as_deref(),
                tone: &line.tone,
                before: near(i.checked_sub(1), &line.voice),
                after: near(Some(i + 1), &line.voice),
            },
        )
        .map_err(|e| {
            let kept = lines
                .iter()
                .filter(|l| l.service.is_some() && l.done())
                .count();
            let total = lines.iter().filter(|l| l.service.is_some()).count();
            stopped_at(&e, kept, total, chars)
        })?;
        let duration = said.pcm.len() as f64 / 2.0 / said.rate as f64;
        let spoken = spoken_words(&line.words, &line.say);
        let (times, exact) = services::align(&spoken, &said.timed, duration);
        let words: Vec<Value> = line
            .words
            .iter()
            .zip(times)
            .map(|(t, (a, b))| json!({ "text": t, "start": a, "end": b }))
            .collect();
        fs::write(&line.pcm, &said.pcm)
            .map_err(|e| format!("Couldn't write {}: {e}", line.pcm.display()))?;
        project::write_json(
            &line.meta,
            &json!({ "rate": said.rate, "words": words, "guessed": [], "estimated": !exact }),
        )?;
        made += 1;
        chars += texts[i].chars().count();
    }
    Ok((made, chars))
}

fn assemble(
    ctx: &Ctx,
    project: &Path,
    req: &VoiceRequest,
    lines: &[Line],
    output: &Path,
    stems: &[(String, PathBuf)],
) -> Result<Value, String> {
    let request = json!({
        "task": "assemble",
        "lines": lines.iter().map(|l| json!({
            "pcm": l.pcm.to_string_lossy(), "meta": l.meta.to_string_lossy(),
            "words": l.words, "speaker": l.speaker, "pitch": l.pitch, "group": l.group,
            "pauseSecs": l.pause.map(|p| p.clamp(0.0, 10_000.0) / 1000.0),
        })).collect::<Vec<_>>(),
        "stems": stems.iter().map(|(who, file)| json!({
            "speaker": who, "output": file.to_string_lossy(),
        })).collect::<Vec<_>>(),
        "turnSecs": req.turn_ms.unwrap_or(160.0).clamp(0.0, 5_000.0) / 1000.0,
        "gapSecs": req.gap_ms.unwrap_or(90.0).clamp(0.0, 5_000.0) / 1000.0,
        "maxPauseSecs": req.max_pause_ms.unwrap_or(200.0).clamp(40.0, 5_000.0) / 1000.0,
        "loudness": req.loudness.unwrap_or(-16.0).clamp(-30.0, -9.0),
        "output": output.to_string_lossy(),
    });
    ctx.script(project, request, ASSEMBLE_TIMEOUT)
}

/// A voice's id: as given when it already is one, else by name in the account's list.
fn service_voice(access: &Access, wanted: Option<&str>) -> Result<String, String> {
    let name = access.service.name();
    let wanted = wanted.map(str::trim).filter(|w| !w.is_empty());
    let Some(wanted) = wanted else {
        return Err(format!(
            "Say which {name} voice to use: the voices tool lists them."
        ));
    };
    if let Some((_, id)) = services::pasted_voice(wanted) {
        return Ok(id);
    }
    let list = services::voices(access, wanted, "", "", None)?;
    let w = wanted.to_lowercase();
    list.iter()
        .find(|v| v.name.to_lowercase() == w)
        .or_else(|| list.iter().find(|v| v.name.to_lowercase().starts_with(&w)))
        .map(|v| v.id.clone())
        .ok_or_else(|| format!("{name} has no voice called {wanted:?} in this account: the voices tool lists them, and with library: true, the ones that can be added."))
}

/// A voice's id and its tempo, from its service and what the caller wrote.
type Resolve<'a> = &'a dyn Fn(Option<Service>, Option<&str>) -> Result<(String, f64), String>;

/// The engine of a cast member: its own, the local one when it names a local voice, or the
/// narration's.
fn engine_of(req: &VoiceRequest, c: &CastMember) -> String {
    let local = c.voice.as_deref().is_some_and(|v| {
        let v = v.trim();
        engine::VOICES.iter().any(|l| l.id == v)
    });
    match &c.engine {
        Some(e) => e.clone(),
        None if local => "local".into(),
        None => req.engine.clone(),
    }
}

/// Every voice the request uses, the narrator first.
fn speakers_of(req: &VoiceRequest, resolve: Resolve) -> Result<Vec<Speaker>, String> {
    let narrator = req.cast.get(NARRATOR).cloned().unwrap_or_default();
    let paid_narrator = Service::from_id(&engine_of(req, &narrator)).is_some();
    let make = |name: &str, c: &CastMember, voice: Option<&str>| -> Result<Speaker, String> {
        let engine = engine_of(req, c);
        let service = Service::from_id(&engine);
        if service.is_none() && engine != "local" {
            return Err(format!(
                "There is no voice engine {engine:?}: use local, cartesia or elevenlabs."
            ));
        }
        let (voice, tempo) = resolve(service, voice)?;
        let model = match service {
            None => engine::VERSION.to_string(),
            Some(s) => c
                .model
                .clone()
                .or_else(|| req.model.clone().filter(|_| engine == req.engine))
                .unwrap_or_else(|| s.default_model().to_string()),
        };
        let (range, who) = match service {
            None => ((0.5, 2.0), "The local voice"),
            Some(s) => (s.speeds(&model), s.name()),
        };
        // A service's speed never follows a pace: every try would be paid again.
        let speed = match service {
            Some(_) => Some(
                c.speed
                    .or(req.speed.filter(|_| engine == req.engine))
                    .unwrap_or(1.0),
            ),
            None if name != NARRATOR && paid_narrator => {
                Some(c.speed.unwrap_or(BESIDE_SERVICE_SPEED))
            }
            None => c.speed,
        };
        if let Some(s) = speed {
            speed_in(range, s, who)?;
        }
        let tone = if engine == req.engine {
            c.tone.over(&req.tone)
        } else {
            c.tone.clone()
        };
        Ok(Speaker {
            name: name.to_string(),
            engine,
            service,
            model,
            range,
            voice,
            speed,
            pitch: c.pitch.unwrap_or(0.0),
            tempo,
            tone,
        })
    };
    let mut out = vec![make(
        NARRATOR,
        &narrator,
        narrator.voice.as_deref().or(req.voice.as_deref()),
    )?];
    for (name, c) in req.cast.iter().filter(|(n, _)| n.as_str() != NARRATOR) {
        out.push(make(name, c, c.voice.as_deref())?);
    }
    Ok(out)
}

fn speed_in(range: (f64, f64), speed: f64, who: &str) -> Result<f64, String> {
    if speed < range.0 || speed > range.1 {
        return Err(format!(
            "{who} takes a speed from {} to {}, not {speed}.",
            range.0, range.1
        ));
    }
    Ok(speed)
}

/// The speed to try next for a pace, or none when it's there or can't get nearer. The local model
/// rounds every sound to whole frames, so its pace jumps: two speeds around the target are halved
/// instead of trusting the proportion.
fn next_speed(tried: &[(f64, f64)], target: f64) -> Option<f64> {
    let &(speed, pace) = tried.last()?;
    if pace <= 0.0 || (pace / target - 1.0).abs() < 0.02 {
        return None;
    }
    let under = tried.iter().filter(|t| t.1 < target).map(|t| t.0);
    let over = tried.iter().filter(|t| t.1 >= target).map(|t| t.0);
    let next = match (under.reduce(f64::max), over.reduce(f64::min)) {
        (Some(lo), Some(hi)) => (lo + hi) / 2.0,
        _ => (speed * target / pace).clamp(0.6, 1.9),
    };
    let next = (next * 100.0).round() / 100.0;
    (!tried.iter().any(|t| t.0 == next)).then_some(next)
}

fn nearest(tried: &[(f64, f64)], target: f64) -> f64 {
    tried
        .iter()
        .min_by(|a, b| (a.1 - target).abs().total_cmp(&(b.1 - target).abs()))
        .map_or(1.0, |t| t.0)
}

/// What the lines that aren't in the cache would cost, or none when there's nothing to pay.
fn bill_of(ctx: &Ctx, req: &VoiceRequest, lines: &[Line]) -> Result<Option<Bill>, String> {
    let mut items: Vec<Item> = Vec::new();
    for l in lines.iter().filter(|l| !l.done()) {
        let Some(service) = l.service else { continue };
        let characters = spoken_words(&l.asked, &l.say).join(" ").chars().count();
        match items
            .iter_mut()
            .find(|i| i.service == service && i.voice == l.voice && i.model == l.model)
        {
            Some(i) => i.characters += characters,
            None => items.push(Item {
                service,
                voice: l.voice.clone(),
                model: l.model.clone(),
                characters,
            }),
        }
    }
    if items.is_empty() {
        return Ok(None);
    }
    plan::bill(&ctx.access, &items, !req.non_commercial, ctx.now).map(Some)
}

/// A narration cut halfway: what's already paid and kept, so that nobody thinks it's lost.
fn stopped_at(error: &str, kept: usize, total: usize, characters: usize) -> String {
    if kept == 0 {
        return format!("{error} Nothing was made.");
    }
    format!("{error} {kept} of {total} paid pieces are made and kept (this time, {characters} characters were paid). Asking again costs only the other {}: call voice without max_credits to see how much.", total - kept)
}

/// Whether the user agreed to this cost; false when they haven't been told it yet.
fn may_spend(bill: &Bill, max: Option<u64>) -> Result<bool, String> {
    let Some(max) = max else {
        return Ok(false);
    };
    if !bill.blocked.is_empty() {
        return Err(bill.blocked.join(" "));
    }
    if bill.credits > max {
        return Err(format!("This takes about {} credits and the user agreed to {max}. Nothing was made or spent: tell them the new figure and ask again.", bill.credits));
    }
    Ok(true)
}

/// Makes the narration, or says what it would cost when that isn't agreed yet. The result holds the asset (unless it's a preview), every line's and word's
/// time, and what it cost.
pub(super) fn narrate(ctx: &Ctx, mut req: VoiceRequest) -> Result<Value, String> {
    check(&req)?;
    let project_dir = project::project_dir(ctx.workspace, ctx.slug)?;
    let root = project::cache_dir(ctx.workspace, ctx.slug)?.join("voice");
    let store = root.join("lines");
    fs::create_dir_all(&store).map_err(|e| format!("Couldn't create {}: {e}", store.display()))?;
    if req.engine.is_empty() {
        req.engine = "local".into();
    }
    let vetoed = choices::load()?;
    let speakers = speakers_of(&req, &|service, wanted| {
        let (id, tempo) = match service {
            Some(service) => (service_voice(ctx.access_to(service)?, wanted)?, 1.0),
            None => {
                let v = engine::find_voice(wanted.unwrap_or(engine::DEFAULT_VOICE))?;
                (v.id.to_string(), v.tempo)
            }
        };
        let engine = service.map_or("local", Service::id);
        choices::refuse_vetoed(&vetoed, engine, &id)?;
        Ok((id, tempo))
    })?;
    let language = req.language.as_deref().unwrap_or("en").to_lowercase();
    if speakers.iter().any(|s| s.service.is_none())
        && !matches!(
            language.as_str(),
            "en" | "en-us" | "en_us" | "en-gb" | "en_gb" | "multi"
        )
    {
        return Err(format!("The local voices only speak English, not {language:?}. Cartesia and ElevenLabs speak it, with the user's API key."));
    }
    if let (Some(s), true) = (speakers[0].service, req.pace.is_some()) {
        return Err(format!("pace would pay {} twice to measure itself: pass speed instead (the result says the real pace and the speed for another).", s.name()));
    }
    for (l, who) in req
        .lines
        .iter()
        .flat_map(|l| stretches(l).into_iter().map(move |(who, _)| (l, who)))
    {
        if let (Some(v), Some(s)) = (l.speed, speakers.iter().find(|s| s.name == who)) {
            speed_in(s.range, v, &s.engine)?;
        }
    }
    let pace = req.pace.take();
    let mut speed = match (req.speed, pace) {
        (Some(s), _) => speed_in(speakers[0].range, s, &speakers[0].engine)?,
        (None, Some(p)) if (1.0..=6.0).contains(&p) => (p / LOCAL_PACE).clamp(0.7, 1.8),
        (None, Some(p)) => {
            return Err(format!(
                "pace is in words per second, from 1 to 6, not {p}."
            ))
        }
        (None, None) => 1.0,
    };
    // Rounded so the same request always finds its lines in the cache.
    speed = (speed * 100.0).round() / 100.0;
    let staged_dir = root.join("work");
    fs::create_dir_all(&staged_dir)
        .map_err(|e| format!("Couldn't create {}: {e}", staged_dir.display()))?;
    let staged = staged_dir.join(format!("{}.wav", ctx.job));
    // What has to be paid doesn't change with the pace, so it's known before anything is made.
    let due = bill_of(ctx, &req, &lines_at(&store, &req, &speakers, speed))?;
    if let Some(bill) = &due {
        if !may_spend(bill, req.max_credits)? {
            return Ok(json!({ "plan": bill }));
        }
    }
    let (mut made, mut chars) = (0, 0);
    let mut attempt = |speed: f64, stems: &[(String, PathBuf)]| -> Result<_, String> {
        let lines = lines_at(&store, &req, &speakers, speed);
        // The free ones first: if they can't be made, nothing has been paid.
        made += speak_local(ctx, &project_dir, &lines)?;
        let (m, c) = speak_service(ctx, &req, &lines)?;
        made += m;
        chars += c;
        let result = assemble(ctx, &project_dir, &req, &lines, &staged, stems)?;
        Ok((lines, result))
    };
    let (mut lines, mut result) = attempt(speed, &[])?;
    let mut tried: Vec<(f64, f64)> = Vec::new();
    while let Some(target) = pace.filter(|_| lines.iter().any(|l| !l.fixed)) {
        tried.push((speed, result["pace"].as_f64().unwrap_or(0.0)));
        match next_speed(&tried, target) {
            Some(s) if tried.len() < PACE_TRIES => speed = s,
            _ => {
                // The nearest one, made again from the cache when it wasn't the last.
                let best = nearest(&tried, target);
                if best != speed {
                    speed = best;
                    (lines, result) = attempt(speed, &[])?;
                }
                break;
            }
        }
        (lines, result) = attempt(speed, &[])?;
    }
    let mut stems: Vec<(String, PathBuf)> = Vec::new();
    if req.tracks.as_deref() == Some("speakers") && !req.preview {
        for l in &lines {
            if !stems.iter().any(|(w, _)| *w == l.speaker) {
                let file = staged_dir.join(format!("{}-{}.wav", ctx.job, stems.len()));
                stems.push((l.speaker.clone(), file));
            }
        }
        if !stems.iter().any(|(w, _)| w == NARRATOR) {
            return Err(
                "The narrator says nothing, so there is no main track: use one track for everyone."
                    .into(),
            );
        }
        (lines, result) = attempt(speed, &stems)?;
    }
    let mut guessed: Vec<String> = Vec::new();
    let mut estimated = false;
    for l in &lines {
        let meta: Value = fs::read(&l.meta)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or(Value::Null);
        estimated |= meta["estimated"].as_bool().unwrap_or(false);
        for g in meta["guessed"].as_array().into_iter().flatten() {
            let g = g.as_str().unwrap_or_default().to_string();
            if !g.is_empty() && !guessed.contains(&g) {
                guessed.push(g);
            }
        }
    }
    if let Some(map) = result.as_object_mut() {
        map.remove("type");
        map.remove("output");
    }
    result["guessed"] = json!(guessed);
    result["estimated"] = json!(estimated);
    // A pace is reached in several tries over the same lines.
    result["made"] = json!(made.min(lines.len()));
    result["characters"] = json!(chars);
    result["warnings"] = json!(due.as_ref().map(|b| b.warnings.clone()).unwrap_or_default());
    result["credits"] = json!(due.as_ref().map_or(0, |b| b.credits));
    result["speed"] = json!(speed);
    result["voice"] = json!(speakers[0].voice);
    result["cast"] = json!(speakers
        .iter()
        .filter(|s| lines.iter().any(|l| l.speaker == s.name))
        .map(
            |s| json!({ "speaker": s.name, "engine": s.engine, "voice": s.voice, "pitch": s.pitch })
        )
        .collect::<Vec<_>>());
    result["engine"] = json!(speakers[0].engine);
    let path = if req.preview {
        let target = tools::review_file(
            ctx.workspace,
            ctx.slug,
            &format!("{}-voice", ctx.job),
            "wav",
        )?;
        tools::move_file(&staged, &target)?;
        target
    } else {
        let display = req.name.clone().unwrap_or_else(|| "Voice".into());
        let keep = |file: &Path, name: Option<&str>, shown: &str| -> Result<_, String> {
            let target = tools::media_target(&project_dir, name, "voice", "wav")?;
            tools::move_file(file, &target)?;
            let asset = tools::asset_for(ctx.runtime, &target, "audio", shown);
            Ok((target, asset))
        };
        let main = stems
            .iter()
            .find(|(w, _)| w == NARRATOR)
            .map_or(staged.as_path(), |(_, f)| f.as_path());
        let (target, asset) = keep(main, req.name.as_deref(), &display)?;
        result["asset"] = asset;
        let mut others = Vec::new();
        for (who, file) in stems.iter().filter(|(w, _)| w != NARRATOR) {
            let shown = format!("{display} {who}");
            let (_, asset) = keep(file, Some(&shown), &shown)?;
            others.push(json!({ "speaker": who, "asset": asset }));
        }
        if !stems.is_empty() {
            let _ = fs::remove_file(&staged);
        }
        result["stems"] = json!(others);
        req.speed = Some(speed);
        req.voice = Some(speakers[0].voice.clone());
        // Agreed for this time only.
        req.max_credits = None;
        let src = result["asset"]["src"]
            .as_str()
            .unwrap_or_default()
            .to_string();
        let kept = root.join("narrations");
        fs::create_dir_all(&kept)
            .map_err(|e| format!("Couldn't create {}: {e}", kept.display()))?;
        project::write_json(
            &kept.join(format!("{}.json", key(&json!(src)))),
            &json!({ "src": src, "request": req, "lines": result["lines"], "parts": result["parts"], "stems": result["stems"] }),
        )?;
        target
    };
    result["path"] = json!(path.to_string_lossy());
    Ok(result)
}

/// What a narration in `media/` was made from, or null when this computer doesn't have it.
pub fn recall(workspace: &str, slug: &str, src: &str) -> Result<Value, String> {
    let file = project::cache_dir(workspace, slug)?
        .join("voice")
        .join("narrations")
        .join(format!("{}.json", key(&json!(src))));
    match fs::read(&file) {
        Ok(b) => {
            serde_json::from_slice(&b).map_err(|e| format!("Couldn't read {}: {e}", file.display()))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Value::Null),
        Err(e) => Err(format!("Couldn't read {}: {e}", file.display())),
    }
}

fn accesses<'a>(
    app: &AppHandle,
    user: Option<&str>,
    cancelled: &'a AtomicBool,
) -> Result<Vec<Access<'a>>, String> {
    let mut out = Vec::new();
    for service in Service::ALL {
        if let Some(key) = keys::get(app, user, service)? {
            out.push(Access {
                service,
                key,
                base: service.default_base().into(),
                cancelled,
            });
        }
    }
    Ok(out)
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
}

pub fn run(
    app: &AppHandle,
    workspace: &str,
    slug: &str,
    request: VoiceRequest,
    user: Option<&str>,
    job_id: Option<String>,
) -> Result<Value, String> {
    let runtime = runtime::ready_dir(app)?;
    let job = job_id.unwrap_or_else(tools::new_job_id);
    let cancelled = Arc::new(AtomicBool::new(false));
    jobs()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(job.clone(), cancelled.clone());
    let emitter = app.clone();
    let report = move |p: tools::ToolProgress| {
        let _ = emitter.emit("video-tool-progress", p);
    };
    // A free narration never needs the secrets to be readable.
    let paid = Service::from_id(&request.engine).is_some()
        || request
            .cast
            .values()
            .any(|c| Service::from_id(&engine_of(&request, c)).is_some());
    let access = if paid {
        accesses(app, user, &cancelled)
    } else {
        Ok(Vec::new())
    };
    let result = access.and_then(|access| {
        narrate(
            &Ctx {
                runtime: &runtime,
                workspace,
                slug,
                job: &job,
                report: &report,
                access,
                now: now(),
                cancelled: &cancelled,
            },
            request,
        )
    });
    jobs()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&job);
    result
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceList {
    /// Which services have a key saved.
    connected: Vec<&'static str>,
    voices: Vec<ServiceVoice>,
    /// Why a service's voices aren't here.
    notes: Vec<String>,
}

/// The ElevenLabs library's voices that match, whether or not they're in the account.
pub fn library(
    app: &AppHandle,
    query: &str,
    gender: &str,
    language: &str,
    user: Option<&str>,
) -> Result<Vec<ServiceVoice>, String> {
    let never = AtomicBool::new(false);
    let access = eleven_access(app, user, &never)?;
    let found = services::library(&access, query, gender, language, 0)?;
    let mut best = services::best_of(found, query, language, LIBRARY_RESULTS);
    if plan::eleven_tier(&access).as_deref() == Some("free") {
        for v in &mut best {
            v.usable = Some(false);
            v.why_not = "the Free plan can't use library voices from other apps: it needs Starter or a higher plan".into();
        }
    }
    Ok(best)
}

fn eleven_access<'a>(
    app: &AppHandle,
    user: Option<&str>,
    cancelled: &'a AtomicBool,
) -> Result<Access<'a>, String> {
    accesses(app, user, cancelled)?
        .into_iter()
        .find(|a| a.service == Service::ElevenLabs)
        .ok_or_else(|| {
            "There is no ElevenLabs API key saved in Nyxs. The user can add it in Settings > Voice."
                .into()
        })
}

/// Adds a library voice to the account, from its link or id; `query` finds whose it is when that
/// doesn't say it.
pub fn add(app: &AppHandle, voice: &str, query: &str, user: Option<&str>) -> Result<Value, String> {
    let never = AtomicBool::new(false);
    add_with(&eleven_access(app, user, &never)?, voice, query)
}

fn add_with(access: &Access, voice: &str, query: &str) -> Result<Value, String> {
    let (owner, id) = services::pasted_voice(voice)
        .ok_or("Pass the voice's id or a link to it: voices with library: true gives both.")?;
    let mut found: Option<ServiceVoice> = None;
    if !query.trim().is_empty() || owner.is_none() {
        for page in 0..3 {
            let some = services::library(access, query, "", "", page)?;
            found = some.iter().find(|v| v.id == id).cloned();
            if found.is_some() || some.is_empty() || query.trim().is_empty() {
                break;
            }
        }
    }
    let owner = owner
        .or_else(|| found.as_ref().map(|v| v.owner.clone()))
        .filter(|o| !o.is_empty())
        .ok_or("That link doesn't say whose voice it is. Pass also its name as query, or its share link.")?;
    let name = found.map_or_else(|| "Voice".to_string(), |v| v.name);
    let mine = services::add_voice(access, &owner, &id, &name)?;
    Ok(json!({ "voice": mine, "name": name }))
}

pub fn list(
    app: &AppHandle,
    engine_id: &str,
    query: &str,
    gender: &str,
    language: &str,
    user: Option<&str>,
) -> Result<VoiceList, String> {
    let mut out = VoiceList {
        connected: Vec::new(),
        voices: Vec::new(),
        notes: Vec::new(),
    };
    let marks = choices::load()?;
    let wants = |id: &str| engine_id.is_empty() || engine_id == id;
    if wants("local") {
        let q = query.trim().to_lowercase();
        out.voices.extend(
            engine::VOICES
                .iter()
                .filter(|v| gender.is_empty() || v.gender() == gender)
                .filter(|v| q.is_empty() || v.id.contains(&q))
                .map(|v| ServiceVoice {
                    id: v.id.into(),
                    name: v.id.split('_').nth(1).unwrap_or(v.id).into(),
                    engine: "local",
                    gender: v.gender().into(),
                    language: if v.british() { "en-GB" } else { "en-US" }.into(),
                    about: v.about(),
                    ..Default::default()
                }),
        );
    }
    for service in Service::ALL {
        let Some(key) = keys::get(app, user, service)? else {
            if engine_id == service.id() {
                out.notes.push(format!(
                    "There is no {} API key saved in Nyxs.",
                    service.name()
                ));
            }
            continue;
        };
        out.connected.push(service.id());
        if !wants(service.id()) {
            continue;
        }
        let never = AtomicBool::new(false);
        let access = Access {
            service,
            key,
            base: service.default_base().into(),
            cancelled: &never,
        };
        let tier = match service {
            Service::ElevenLabs => plan::eleven_tier(&access),
            Service::Cartesia => None,
        };
        match services::voices(&access, query, gender, language, tier.as_deref()) {
            Ok(v) => out.voices.extend(v),
            Err(e) => out.notes.push(e),
        }
    }
    for v in &mut out.voices {
        let mark = marks.get(&choices::id_of(v.engine, &v.id));
        v.status = mark.map_or(choices::Status::Unheard, |m| m.status);
        v.note = mark.map_or_else(String::new, |m| m.note.clone());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(lines: &[&str]) -> VoiceRequest {
        VoiceRequest {
            lines: lines
                .iter()
                .map(|t| LineRequest {
                    text: t.to_string(),
                    ..Default::default()
                })
                .collect(),
            engine: "local".into(),
            ..Default::default()
        }
    }

    fn speakers(req: &VoiceRequest) -> Vec<Speaker> {
        speakers_of(req, &|_, v| Ok((v.unwrap_or("am_puck").to_string(), 1.0))).unwrap()
    }

    fn lines_of(dir: &Path, req: &VoiceRequest, speed: f64) -> Vec<Line> {
        lines_at(dir, req, &speakers(req), speed)
    }

    #[test]
    fn only_a_changed_line_gets_a_new_place_in_the_cache() {
        let dir = Path::new("cache");
        let a = lines_of(dir, &request(&["One two.", "Three."]), 1.0);
        let b = lines_of(dir, &request(&["One two.", "Four."]), 1.0);
        assert_eq!(a[0].pcm, b[0].pcm);
        assert_ne!(a[1].pcm, b[1].pcm);
        let faster = lines_of(dir, &request(&["One two."]), 1.1);
        assert_ne!(a[0].pcm, faster[0].pcm);
        let mut again = request(&["One two."]);
        again.lines[0].take = 1;
        assert_ne!(a[0].pcm, lines_of(dir, &again, 1.0)[0].pcm);
        // Pauses are the mix's, not the line's.
        let mut paused = request(&["One two."]);
        paused.lines[0].pause_ms = Some(300.0);
        assert_eq!(a[0].pcm, lines_of(dir, &paused, 1.0)[0].pcm);
    }

    #[test]
    fn pronunciations_change_what_is_said_not_what_is_written() {
        let mut req = request(&["\"Kelce,\" said 3M."]);
        req.pronunciations.insert("Kelce".into(), "kelsee".into());
        req.lines[0]
            .pronunciations
            .insert("3M".into(), "three em".into());
        req.pronunciations.insert("said".into(), "/sˈɛd/".into());
        let line = &lines_of(Path::new("c"), &req, 1.0)[0];
        assert_eq!(line.words, ["\"Kelce,\"", "said", "3M."]);
        assert_eq!(
            spoken_words(&line.words, &line.say),
            ["\"kelsee,\"", "said", "three em."]
        );
        assert_eq!(core_of("—"), ("—", "", ""));
        assert_eq!(core_of("¿año?"), ("¿", "año", "?"));
    }

    fn part(text: &str, speaker: Option<&str>) -> PartRequest {
        PartRequest {
            text: text.into(),
            speaker: speaker.map(str::to_string),
        }
    }

    fn with_cast() -> VoiceRequest {
        let mut req = request(&[
            "One expert calls them \"entirely genuine.\"",
            "Then it ends.",
        ]);
        req.lines[0].parts = vec![
            part("One expert calls", None),
            part("them", None),
            part("\"entirely genuine.\"", Some("expert")),
        ];
        req.lines[0].pause_ms = Some(400.0);
        req.cast.insert(
            "expert".into(),
            CastMember {
                voice: Some("bm_george".into()),
                pitch: Some(-1.0),
                ..Default::default()
            },
        );
        req
    }

    #[test]
    fn a_line_is_shared_between_speakers() {
        let req = with_cast();
        assert!(check(&req).is_ok());
        let lines = lines_of(Path::new("c"), &req, 1.2);
        assert_eq!(lines.len(), 3);
        assert_eq!(
            (lines[0].speaker.as_str(), lines[1].speaker.as_str()),
            (NARRATOR, "expert")
        );
        assert_eq!((lines[0].group, lines[1].group, lines[2].group), (0, 0, 1));
        // Captions keep what's written; the voice is asked to go on instead of ending.
        assert_eq!(lines[0].words.last().unwrap(), "them");
        assert_eq!(lines[0].asked.last().unwrap(), "them,");
        assert_eq!(lines[1].asked, lines[1].words);
        // The pause is after the line, not where the voice changes.
        assert_eq!((lines[0].pause, lines[1].pause), (None, Some(400.0)));
        // A lower voice is said faster to last the same.
        assert_eq!((lines[0].speed, lines[1].speed), (1.2, 1.27));
    }

    #[test]
    fn audio_tags_reach_only_the_models_that_say_them() {
        let mut req = request(&["[laughs]Okay, so [laughing harder] you have to hear this."]);
        assert!(check(&req).is_ok());
        let local = lines_of(Path::new("c"), &req, 1.0);
        let words = ["Okay,", "so", "you", "have", "to", "hear", "this."];
        assert_eq!(local[0].words, words);
        assert_eq!(local[0].asked, words);
        req.engine = "elevenlabs".into();
        req.model = Some("eleven_v4".into());
        let v4 = lines_of(Path::new("c"), &req, 1.0);
        assert_eq!(v4[0].words, words);
        assert_eq!(v4[0].asked[..3], ["[laughs]", "Okay,", "so"]);
        assert!(check(&request(&["[sighs]"])).is_err());
    }

    #[test]
    fn settings_remake_only_when_they_are_set() {
        let mut req = request(&["Hello there."]);
        req.engine = "elevenlabs".into();
        let plain = lines_of(Path::new("c"), &req, 1.0);
        req.tone.stability = Some(0.3);
        let steady = lines_of(Path::new("c"), &req, 1.0);
        assert_ne!(plain[0].pcm, steady[0].pcm);
        assert_eq!(steady[0].tone.stability, Some(0.3));
        req.tone.similarity = Some(3.0);
        assert!(check(&req).is_err());
        // Another engine's voice doesn't take the narration's settings.
        req.tone = Tone::default();
        assert_eq!(plain[0].pcm, lines_of(Path::new("c"), &req, 1.0)[0].pcm);
    }

    #[test]
    fn changing_one_voice_remakes_only_its_lines() {
        let (a, mut req) = (lines_of(Path::new("c"), &with_cast(), 1.0), with_cast());
        req.cast.get_mut("expert").unwrap().voice = Some("bm_lewis".into());
        let b = lines_of(Path::new("c"), &req, 1.0);
        assert_eq!((&a[0].pcm, &a[2].pcm), (&b[0].pcm, &b[2].pcm));
        assert_ne!(a[1].pcm, b[1].pcm);
    }

    #[test]
    fn each_voice_goes_at_the_pace_of_the_others() {
        let req = with_cast();
        let mut all = speakers(&req);
        all[1].tempo = 1.3;
        all[1].pitch = 0.0;
        let lines = lines_at(Path::new("c"), &req, &all, 1.2);
        assert_eq!((lines[0].speed, lines[1].speed), (1.2, 1.56));
        // Never outside what the voice takes.
        let lines = lines_at(Path::new("c"), &req, &all, 1.9);
        assert_eq!(lines[1].speed, 2.0);
    }

    #[test]
    fn refuses_a_cast_that_doesnt_add_up() {
        let mut req = with_cast();
        req.lines[0].parts[2].speaker = Some("critic".into());
        assert!(check(&req).unwrap_err().contains("\"critic\""));
        let mut req = with_cast();
        req.cast.get_mut("expert").unwrap().pitch = Some(9.0);
        assert!(check(&req).unwrap_err().contains("semitones"));
        let mut req = with_cast();
        req.cast.get_mut("expert").unwrap().voice = None;
        assert!(check(&req).unwrap_err().contains("needs a voice"));
    }

    #[test]
    fn a_pace_is_found_between_jumps() {
        // Daniel's: from 1.3 to 1.4 it jumps over the target.
        let real = |s: f64| if s < 1.35 { 2.6 * s } else { 3.0 * s };
        let mut tried = vec![(1.6, real(1.6))];
        while let Some(s) = next_speed(&tried, 3.7) {
            tried.push((s, real(s)));
            assert!(tried.len() < 12, "{tried:?}");
        }
        let best = nearest(&tried, 3.7);
        assert!((real(best) - 3.7).abs() < 0.4, "{tried:?}");
        assert_eq!(next_speed(&[(1.0, 3.69)], 3.7), None);
        assert_eq!(next_speed(&[(1.0, 0.0)], 3.7), None);
    }

    #[test]
    fn refuses_what_it_cant_say() {
        assert!(check(&request(&[])).is_err());
        assert!(check(&request(&["  "])).is_err());
        assert!(check(&request(&[&"word ".repeat(5000)])).is_err());
        assert!(check(&request(&["Fine."])).is_ok());
        assert!(speed_in((0.7, 1.2), 1.5, "ElevenLabs").is_err());
    }

    #[test]
    fn a_cast_mixes_services_and_free_voices() {
        let mut req = with_cast();
        req.engine = "elevenlabs".into();
        req.voice = Some("TESTvoiceId000000001".into());
        req.speed = Some(1.1);
        let all = speakers(&req);
        assert_eq!(
            (all[0].engine.as_str(), all[0].speed),
            ("elevenlabs", Some(1.1))
        );
        assert_eq!(all[0].model, "eleven_multilingual_v2");
        // Named by its id, a local voice is local.
        assert_eq!((all[1].engine.as_str(), all[1].service), ("local", None));
        assert_eq!(all[1].speed, Some(BESIDE_SERVICE_SPEED));
        let lines = lines_at(Path::new("c"), &req, &all, 1.0);
        assert!(lines[0].service.is_some() && lines[1].service.is_none());
        assert_ne!(lines[0].seed(), lines[2].seed());
        assert_eq!(
            lines[0].seed(),
            lines_at(Path::new("c"), &req, &all, 1.0)[0].seed()
        );
        // And the other way round: a service's character never follows the narrator's pace.
        let mut req = with_cast();
        let expert = req.cast.get_mut("expert").unwrap();
        expert.engine = Some("cartesia".into());
        expert.voice = Some("x".repeat(30));
        let lines = lines_at(Path::new("c"), &req, &speakers(&req), 1.7);
        assert!(lines[1].fixed && !lines[0].fixed);
        expert_speed_is_checked();
    }

    fn expert_speed_is_checked() {
        let mut req = with_cast();
        let expert = req.cast.get_mut("expert").unwrap();
        expert.engine = Some("elevenlabs".into());
        expert.speed = Some(1.5);
        let e = speakers_of(&req, &|_, _| Ok(("v".into(), 1.0))).unwrap_err();
        assert!(e.contains("1.2"), "{e}");
        req.cast.get_mut("expert").unwrap().engine = Some("siri".into());
        assert!(speakers_of(&req, &|_, _| Ok(("v".into(), 1.0))).is_err());
    }

    #[test]
    fn nothing_is_paid_without_the_users_figure() {
        let bill = Bill {
            credits: 900,
            ..Default::default()
        };
        assert_eq!(may_spend(&bill, None), Ok(false));
        assert_eq!(may_spend(&bill, Some(900)), Ok(true));
        assert!(may_spend(&bill, Some(899))
            .unwrap_err()
            .contains("Nothing was made or spent"));
        let stopped = Bill {
            blocked: vec!["No credits.".into()],
            ..bill
        };
        // Seen in the plan, and never made.
        assert_eq!(may_spend(&stopped, None), Ok(false));
        assert_eq!(may_spend(&stopped, Some(9000)).unwrap_err(), "No credits.");
    }

    #[test]
    fn a_narration_cut_halfway_says_what_is_kept() {
        let e = services::service_error(
            Service::ElevenLabs,
            401,
            r#"{"detail":{"status":"quota_exceeded","message":"This request exceeds your API key quota of 5000. You have 12 credits remaining, while 80 credits are required for this request."}}"#,
        );
        assert!(
            e.contains("limit the user set on the key") && e.contains("12 credits remaining"),
            "{e}"
        );
        let half = stopped_at(&e, 10, 24, 480);
        assert!(
            half.contains("10 of 24")
                && half.contains("480 characters")
                && half.contains("other 14"),
            "{half}"
        );
        assert!(stopped_at(&e, 0, 24, 0).ends_with("Nothing was made."));
    }

    #[test]
    fn a_missing_key_never_turns_into_another_voice() {
        let off = AtomicBool::new(false);
        let ctx = Ctx {
            runtime: Path::new("r"),
            workspace: "w",
            slug: "s",
            job: "j",
            report: &|_| {},
            access: Vec::new(),
            now: 0,
            cancelled: &off,
        };
        let e = ctx.access_to(Service::Cartesia).err().unwrap();
        assert!(
            e.contains("no Cartesia API key") && e.contains("only if the user"),
            "{e}"
        );
    }

    #[test]
    fn a_library_voice_is_added_by_its_link() {
        use super::super::voice_services::tests::serve_paths;
        let id = "TESTvoiceId000000001";
        let (base, _) = serve_paths(vec![
            (
                "/v1/shared-voices",
                200,
                json!({"voices": [{"public_owner_id": "own", "voice_id": id, "name": "Mark"}]}),
            ),
            (
                "/v1/voices/add/own/TESTvoiceId000000001",
                200,
                json!({"voice_id": "mine123"}),
            ),
        ]);
        let off = AtomicBool::new(false);
        let access = Access {
            service: Service::ElevenLabs,
            key: "k_secret".into(),
            base,
            cancelled: &off,
        };
        let share = format!("https://elevenlabs.io/app/voice-lab/share/own/{id}");
        assert_eq!(add_with(&access, &share, "").unwrap()["voice"], "mine123");
        let by_name = add_with(&access, id, "Mark").unwrap();
        assert_eq!(
            (by_name["voice"].as_str(), by_name["name"].as_str()),
            (Some("mine123"), Some("Mark"))
        );
        assert!(add_with(&access, "Mark", "").unwrap_err().contains("link"));
        assert!(add_with(&access, "AAAAAAAAAAAAAAAAAAAA", "Mark")
            .unwrap_err()
            .contains("whose"));
    }
}
