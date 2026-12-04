//! The voice services reached with the user's own key: Cartesia and ElevenLabs. Both give the time
//! of what they say, so nothing has to be transcribed.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::Duration;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const CARTESIA_VERSION: &str = "2026-08-14";
const CARTESIA_MODEL: &str = "sonic-3.6";
const CARTESIA_RATE: u32 = 44_100;
const ELEVEN_MODEL: &str = "eleven_multilingual_v2";
/// The best raw rate that every ElevenLabs plan may ask for.
const ELEVEN_RATE: u32 = 24_000;
const TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Service {
    Cartesia,
    ElevenLabs,
}

impl Service {
    pub const ALL: [Service; 2] = [Service::Cartesia, Service::ElevenLabs];

    pub fn from_id(id: &str) -> Option<Service> {
        Service::ALL.into_iter().find(|s| s.id() == id)
    }

    pub fn id(self) -> &'static str {
        match self {
            Service::Cartesia => "cartesia",
            Service::ElevenLabs => "elevenlabs",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Service::Cartesia => "Cartesia",
            Service::ElevenLabs => "ElevenLabs",
        }
    }

    pub fn default_base(self) -> &'static str {
        match self {
            Service::Cartesia => "https://api.cartesia.ai",
            Service::ElevenLabs => "https://api.elevenlabs.io",
        }
    }

    pub fn default_model(self) -> &'static str {
        match self {
            Service::Cartesia => CARTESIA_MODEL,
            Service::ElevenLabs => ELEVEN_MODEL,
        }
    }

    /// The speeds it takes with a model.
    pub fn speeds(self, model: &str) -> (f64, f64) {
        match self {
            // The dialogue endpoint has no speed.
            Service::ElevenLabs if is_dialogue(model) => (1.0, 1.0),
            Service::Cartesia => (0.6, 1.5),
            Service::ElevenLabs => (0.7, 1.2),
        }
    }
}

/// How to reach a service: the key never leaves this struct but in the request's header.
pub struct Access<'a> {
    pub service: Service,
    pub key: String,
    pub base: String,
    pub cancelled: &'a AtomicBool,
}

/// How an ElevenLabs voice says things besides its speed, as its settings in ElevenLabs' own page.
/// Each is the voice's own when missing. Cartesia and the local voice ignore them.
#[derive(Deserialize, Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Tone {
    /// 0 to 1: low is more expressive, high more even.
    pub stability: Option<f64>,
    /// 0 to 1: how close to the original voice.
    pub similarity: Option<f64>,
    /// 0 to 1: how much of the voice's own style it exaggerates. Not on v4.
    pub style: Option<f64>,
    /// Closer to the original speaker, a little slower to make. Not on v4.
    pub speaker_boost: Option<bool>,
    /// 0 to 1, v4 only, for a professional clone trained on it.
    pub clone_strength: Option<f64>,
    /// One of ElevenLabs' audio effect presets: "phone", "old_radio"…
    pub filter: Option<String>,
    /// 0 to 1: how far from the microphone.
    pub distance: Option<f64>,
}

impl Tone {
    /// Each setting from `self`, else from `under`.
    pub fn over(&self, under: &Tone) -> Tone {
        Tone {
            stability: self.stability.or(under.stability),
            similarity: self.similarity.or(under.similarity),
            style: self.style.or(under.style),
            speaker_boost: self.speaker_boost.or(under.speaker_boost),
            clone_strength: self.clone_strength.or(under.clone_strength),
            filter: self.filter.clone().or_else(|| under.filter.clone()),
            distance: self.distance.or(under.distance),
        }
    }

    pub fn is_default(&self) -> bool {
        *self == Tone::default()
    }

    /// The fields out of range, named as the tool names them.
    pub fn check(&self, at: &str) -> Result<(), String> {
        let unit = [
            ("stability", self.stability),
            ("similarity", self.similarity),
            ("style", self.style),
            ("clone_strength", self.clone_strength),
            ("distance", self.distance),
        ];
        for (name, v) in unit {
            if v.is_some_and(|v| !(0.0..=1.0).contains(&v)) {
                return Err(format!("{at}{name} goes from 0 to 1."));
            }
        }
        if self.filter.as_deref().is_some_and(|f| {
            f.is_empty()
                || f.len() > 40
                || !f.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        }) {
            return Err(format!(
                "{at}filter is a preset's id, like \"phone\" or \"old_radio\"."
            ));
        }
        Ok(())
    }

    /// ElevenLabs' `audio_effects`, when there are any.
    fn effects(&self) -> Option<Value> {
        let mut out = json!({});
        if let Some(f) = &self.filter {
            out["filter_preset_id"] = json!(f);
        }
        if let Some(d) = self.distance {
            out["distance"] = json!(d);
        }
        (out != json!({})).then_some(out)
    }
}

/// Whether a model says audio tags like `[laughs]` instead of reading them.
pub fn takes_tags(model: &str) -> bool {
    model.starts_with("eleven_v3") || model.starts_with("eleven_v4")
}

pub struct Speech<'a> {
    pub text: &'a str,
    pub voice: &'a str,
    pub model: &'a str,
    pub speed: f64,
    pub language: &'a str,
    pub emotion: Option<&'a str>,
    pub before: Option<&'a str>,
    pub after: Option<&'a str>,
    /// The same for the same line, so that its tone doesn't change from one time to the next.
    pub seed: u32,
    pub tone: &'a Tone,
}

/// Eleven v4 is only reached through Text to Dialogue, which also gives the times.
fn is_dialogue(model: &str) -> bool {
    model.starts_with("eleven_v4")
}

/// A voice's id in what the user pasted: the id itself or a link to it. Share links also say whose
/// it is, which is needed to add it: `…/voice-lab/share/<owner>/<voice>`.
pub fn pasted_voice(text: &str) -> Option<(Option<String>, String)> {
    let id = |s: &str| s.len() >= 18 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    let text = text.trim();
    if id(text) {
        return Some((None, text.to_string()));
    }
    let (_, rest) = text.split_once("://")?;
    if let Some((_, q)) = rest.split_once("voiceId=").or(rest.split_once("voice_id=")) {
        let v = q.split(['&', '#']).next().unwrap_or("");
        return id(v).then(|| (None, v.to_string()));
    }
    let path: Vec<&str> = rest
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .split('/')
        .filter(|p| !p.is_empty())
        .collect();
    if let Some(at) = path.iter().position(|p| *p == "share") {
        let (owner, voice) = (path.get(at + 1)?, path.get(at + 2)?);
        return id(voice).then(|| (Some((*owner).to_string()), (*voice).to_string()));
    }
    let last = path.last()?;
    id(last).then(|| (None, (*last).to_string()))
}

/// Mono 16-bit samples, and the time in seconds of each thing said.
pub struct Said {
    pub pcm: Vec<u8>,
    pub rate: u32,
    /// Words or single characters, as the service times them.
    pub timed: Vec<(String, f64, f64)>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ServiceVoice {
    pub id: String,
    pub name: String,
    pub engine: &'static str,
    pub gender: String,
    pub language: String,
    pub about: String,
    /// What the user decided about it (`voice_choices`).
    pub status: super::voice_choices::Status,
    pub note: String,
    /// Whose it is, for a library voice that isn't in the account yet.
    pub owner: String,
    /// Whether the account's plan can use it; None when that isn't known.
    pub usable: Option<bool>,
    /// Why it can't.
    pub why_not: String,
}

/// Runs a blocking call where Stop is noticed at once, even while it waits for the service.
fn with_cancel<T: Send + 'static>(
    cancelled: &AtomicBool,
    call: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(call());
    });
    loop {
        if cancelled.load(Ordering::SeqCst) {
            return Err("Cancelled.".into());
        }
        match rx.recv_timeout(Duration::from_millis(80)) {
            Ok(v) => return Ok(v),
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(_) => return Err("The voice request stopped.".into()),
        }
    }
}

struct Reply {
    status: u16,
    body: Vec<u8>,
}

impl Reply {
    fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }
}

fn request(access: &Access, path: &str, body: Option<Value>) -> Result<Reply, String> {
    let url = format!("{}{path}", access.base);
    let (service, key) = (access.service, access.key.clone());
    let sent = with_cancel(access.cancelled, move || -> Result<Reply, String> {
        let client = reqwest::blocking::Client::builder()
            .connect_timeout(Duration::from_secs(20))
            .timeout(TIMEOUT)
            .build()
            .map_err(|e| e.to_string())?;
        let mut req = match &body {
            Some(b) => client
                .post(&url)
                .header("Content-Type", "application/json")
                .body(b.to_string()),
            None => client.get(&url),
        };
        req = match service {
            Service::Cartesia => req
                .header("Authorization", format!("Bearer {key}"))
                .header("Cartesia-Version", CARTESIA_VERSION),
            Service::ElevenLabs => req.header("xi-api-key", key),
        };
        let res = req.send().map_err(|e| reason(&e))?;
        let status = res.status().as_u16();
        let body = res.bytes().map_err(|e| reason(&e))?.to_vec();
        Ok(Reply { status, body })
    })?;
    sent.map_err(|e| {
        format!(
            "Couldn't reach {}: {e}. Check the internet connection and try again.",
            service.name()
        )
    })
}

fn reason(e: &reqwest::Error) -> String {
    if e.is_timeout() {
        "it took too long to answer".into()
    } else if e.is_connect() {
        "no connection".into()
    } else {
        "the connection was cut".into()
    }
}

/// The request, asked again a moment later when the service is only busy.
fn ask(access: &Access, path: &str, body: Option<Value>) -> Result<String, String> {
    ask_bytes(access, path, body).map(|b| String::from_utf8_lossy(&b).into_owned())
}

/// What a POST gives back as it came: audio, for the sound effects (`sfx_library`).
pub fn post_bytes(access: &Access, path: &str, body: Value) -> Result<Vec<u8>, String> {
    ask_bytes(access, path, Some(body))
}

fn ask_bytes(access: &Access, path: &str, body: Option<Value>) -> Result<Vec<u8>, String> {
    let mut wait = Duration::from_millis(if cfg!(test) { 10 } else { 1500 });
    for attempt in 0..3 {
        let reply = request(access, path, body.clone())?;
        if (200..300).contains(&reply.status) {
            return Ok(reply.body);
        }
        if reply.status == 429 && attempt < 2 {
            with_cancel(access.cancelled, move || std::thread::sleep(wait))?;
            wait *= 2;
            continue;
        }
        return Err(hide_key(
            access,
            service_error(access.service, reply.status, &reply.text()),
        ));
    }
    unreachable!("the last attempt returns")
}

/// A service may quote what it was sent.
fn hide_key(access: &Access, text: String) -> String {
    text.replace(&access.key, "…")
}

pub fn get_json(access: &Access, path: &str) -> Result<Value, String> {
    let body = ask(access, path, None)?;
    serde_json::from_str(&body).map_err(|_| cut(access.service))
}

fn cut(service: Service) -> String {
    format!("{}'s answer came cut or unreadable. Finished lines are kept; this one may have been charged. Try again.", service.name())
}

pub enum KeyCheck {
    Good,
    Rejected,
    CantReadVoices,
    Unreachable,
    Failed(String),
}

/// Whether the service takes the key: it lists one voice, which costs nothing.
pub fn check_key(access: &Access) -> KeyCheck {
    let path = match access.service {
        Service::Cartesia => "/voices?limit=1",
        Service::ElevenLabs => "/v2/voices?page_size=1&include_total_count=false",
    };
    let Ok(reply) = request(access, path, None) else {
        return KeyCheck::Unreachable;
    };
    match reply.status {
        200..=299 => KeyCheck::Good,
        401 | 403 if reply.text().contains("_permissions") => KeyCheck::CantReadVoices,
        401 => KeyCheck::Rejected,
        403 => KeyCheck::CantReadVoices,
        status => KeyCheck::Failed(hide_key(
            access,
            service_error(access.service, status, &reply.text()),
        )),
    }
}

/// What went wrong and what to do about it, from a service's answer.
pub fn service_error(service: Service, status: u16, body: &str) -> String {
    let json: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let detail = json.get("detail").unwrap_or(&json);
    let text = |keys: &[&str]| {
        keys.iter()
            .find_map(|k| detail.get(*k).and_then(Value::as_str))
            .unwrap_or_default()
            .to_string()
    };
    let code = [text(&["code"]), text(&["error_code"]), text(&["status"])]
        .into_iter()
        .find(|c| !c.is_empty())
        .unwrap_or_default();
    let said = match detail.as_str() {
        Some(s) => s.to_string(),
        None => text(&["message", "title", "error"]),
    };
    let name = service.name();
    let is = |options: &[&str]| options.contains(&code.as_str());
    let free_only = said.to_lowercase().contains("free user");
    let what = if free_only || is(&["paid_plan_required"]) {
        format!("{name} says this voice isn't available on the account's plan: it needs a paid plan, or another voice.")
    } else if is(&["quota_exceeded", "insufficient_credits"]) || status == 402 {
        format!("{name} says there is no credit left for this, in the account or in the limit the user set on the key. Ask the user: top it up, raise the limit, wait for it to renew, or use a free local voice (which changes the voice).")
    } else if is(&[
        "plan_upgrade_required",
        "subscription_required",
        "feature_not_available",
        "model_access_denied",
        "paid_plan_required",
    ]) {
        format!("{name} says the account's plan doesn't include this: pick another voice or model, or use a higher plan.")
    } else if is(&[
        "voice_not_found",
        "voice_access_denied",
        "voice_model_mismatch",
    ]) || (status == 404 && code.is_empty())
    {
        format!("{name} has no such voice for this account (or this model can't use it): pick one from the voices tool.")
    } else if is(&["model_not_found"]) {
        format!("{name} has no such model.")
    } else if is(&["language_not_supported"]) {
        format!("{name} can't speak that language with this model or voice.")
    } else if status == 401 || is(&["invalid_api_key", "missing_api_key"]) {
        format!(
            "{name} didn't accept the API key saved in Nyxs: the user can check it in Settings."
        )
    } else if status == 403 || is(&["insufficient_permissions", "missing_permissions"]) {
        format!("{name} didn't allow it: the API key lacks a permission (text_to_speech to speak, voices_read to list voices, add_voice_from_voice_library to add one).")
    } else if status == 429 {
        format!("{name} is getting too many requests: wait a minute and try again. Finished lines are kept.")
    } else if status >= 500 {
        format!("{name} is failing on its side (HTTP {status}): try again in a while. Finished lines are kept.")
    } else {
        format!("{name} refused it (HTTP {status}).")
    };
    if said.is_empty() {
        what
    } else {
        let short: String = said.chars().take(300).collect();
        format!("{what} It said: {short}")
    }
}

/// Says one line.
pub fn speak(access: &Access, s: &Speech) -> Result<Said, String> {
    match access.service {
        Service::Cartesia => cartesia(access, s),
        Service::ElevenLabs if is_dialogue(s.model) => dialogue(access, s),
        Service::ElevenLabs => eleven(access, s),
    }
}

/// The last `max` characters, or the first, from a word's edge.
fn near(text: &str, max: usize, last: bool) -> String {
    let words: Vec<&str> = text.split_whitespace().collect();
    let mut out: Vec<&str> = Vec::new();
    let mut size = 0;
    let order: Box<dyn Iterator<Item = &&str>> = if last {
        Box::new(words.iter().rev())
    } else {
        Box::new(words.iter())
    };
    for w in order {
        size += w.chars().count() + 1;
        if size > max {
            break;
        }
        out.push(w);
    }
    if last {
        out.reverse();
    }
    out.join(" ")
}

fn dialogue(access: &Access, s: &Speech) -> Result<Said, String> {
    let mut body = json!({
        "inputs": [{ "text": s.text, "voice_id": s.voice }],
        "model_id": s.model,
        "language_code": s.language.split(['-', '_']).next().unwrap_or("en"),
        "seed": s.seed,
    });
    let mut settings = json!({});
    for (key, v) in [
        ("stability", s.tone.stability),
        ("similarity", s.tone.similarity),
        ("clone_strength", s.tone.clone_strength),
    ] {
        if let Some(v) = v {
            settings[key] = json!(v);
        }
    }
    if settings != json!({}) {
        body["settings"] = settings;
    }
    if let Some(e) = s.tone.effects() {
        body["audio_effects"] = e;
    }
    if let Some(t) = s.before {
        body["previous_text"] = json!(near(t, 100, true));
    }
    if let Some(t) = s.after {
        body["future_text"] = json!(near(t, 100, false));
    }
    let path = format!("/v1/text-to-dialogue/with-timestamps?output_format=pcm_{ELEVEN_RATE}");
    parse_eleven(&ask(access, &path, Some(body))?)
}

fn cartesia(access: &Access, s: &Speech) -> Result<Said, String> {
    let mut generation = json!({ "speed": s.speed });
    if let Some(e) = s.emotion {
        generation["emotion"] = json!(e);
    }
    let body = json!({
        "model_id": s.model,
        "transcript": s.text,
        "voice": { "id": s.voice },
        "language": s.language,
        "output_format": { "container": "raw", "encoding": "pcm_s16le", "sample_rate": CARTESIA_RATE },
        "add_timestamps": true,
        "generation_config": generation,
    });
    let text = ask(access, "/tts/sse", Some(body))?;
    parse_cartesia(&text)
}

pub fn parse_cartesia(text: &str) -> Result<Said, String> {
    let mut pcm = Vec::new();
    let mut timed = Vec::new();
    let mut whole = false;
    for line in text.lines() {
        let Some(data) = line.strip_prefix("data:") else {
            continue;
        };
        let Ok(event) = serde_json::from_str::<Value>(data.trim()) else {
            continue;
        };
        match event.get("type").and_then(Value::as_str) {
            Some("chunk") => {
                let b64 = event.get("data").and_then(Value::as_str).unwrap_or("");
                pcm.extend(decode(b64, Service::Cartesia)?);
            }
            Some("timestamps") => {
                let w = &event["word_timestamps"];
                let words = w["words"].as_array().cloned().unwrap_or_default();
                for (i, word) in words.iter().enumerate() {
                    if let (Some(t), Some(a), Some(b)) =
                        (word.as_str(), w["start"][i].as_f64(), w["end"][i].as_f64())
                    {
                        timed.push((t.to_string(), a, b));
                    }
                }
            }
            Some("done") => whole = true,
            Some("error") => {
                let status = event["status_code"].as_u64().unwrap_or(500) as u16;
                return Err(service_error(Service::Cartesia, status, data.trim()));
            }
            _ => {}
        }
    }
    if !whole && !pcm.is_empty() {
        return Err(cut(Service::Cartesia));
    }
    said(pcm, CARTESIA_RATE, timed, Service::Cartesia)
}

fn eleven(access: &Access, s: &Speech) -> Result<Said, String> {
    let mut body = json!({
        "text": s.text,
        "model_id": s.model,
        "voice_settings": { "speed": s.speed },
        "seed": s.seed,
    });
    let t = s.tone;
    for (key, v) in [
        ("stability", t.stability.map(|v| json!(v))),
        ("similarity_boost", t.similarity.map(|v| json!(v))),
        ("style", t.style.map(|v| json!(v))),
        ("use_speaker_boost", t.speaker_boost.map(|v| json!(v))),
    ] {
        if let Some(v) = v {
            body["voice_settings"][key] = v;
        }
    }
    if let Some(e) = t.effects() {
        body["audio_effects"] = e;
    }
    // That model takes its language from the text and refuses the field.
    if s.model != ELEVEN_MODEL {
        body["language_code"] = json!(s.language.split(['-', '_']).next().unwrap_or("en"));
    }
    // The v3 models refuse the lines around.
    if !s.model.starts_with("eleven_v3") {
        if let Some(t) = s.before {
            body["previous_text"] = json!(t);
        }
        if let Some(t) = s.after {
            body["next_text"] = json!(t);
        }
    }
    let path = format!(
        "/v1/text-to-speech/{}/with-timestamps?output_format=pcm_{ELEVEN_RATE}",
        s.voice
    );
    let text = ask(access, &path, Some(body))?;
    parse_eleven(&text)
}

pub fn parse_eleven(text: &str) -> Result<Said, String> {
    let v: Value = serde_json::from_str(text).map_err(|_| cut(Service::ElevenLabs))?;
    let pcm = decode(
        v["audio_base64"].as_str().unwrap_or(""),
        Service::ElevenLabs,
    )?;
    let a = &v["alignment"];
    let chars = a["characters"].as_array().cloned().unwrap_or_default();
    let timed: Vec<(String, f64, f64)> = chars
        .iter()
        .enumerate()
        .filter_map(|(i, c)| {
            Some((
                c.as_str()?.to_string(),
                a["character_start_times_seconds"][i].as_f64()?,
                a["character_end_times_seconds"][i].as_f64()?,
            ))
        })
        .collect();
    let secs = pcm.len() as f64 / 2.0 / ELEVEN_RATE as f64;
    if !pcm.is_empty() && timed.last().is_some_and(|t| t.1 > secs + 1.0) {
        return Err(cut(Service::ElevenLabs));
    }
    said(pcm, ELEVEN_RATE, timed, Service::ElevenLabs)
}

fn decode(b64: &str, service: Service) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|_| format!("{} sent audio Nyxs couldn't read.", service.name()))
}

fn said(
    pcm: Vec<u8>,
    rate: u32,
    timed: Vec<(String, f64, f64)>,
    service: Service,
) -> Result<Said, String> {
    if pcm.len() < 2 {
        return Err(format!(
            "{} sent no audio. Finished lines are kept: try again.",
            service.name()
        ));
    }
    Ok(Said { pcm, rate, timed })
}

fn letters(s: &str) -> Vec<char> {
    s.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// The time of each spoken word from what the service timed (words or characters, with its own
/// idea of spaces and marks), and whether they matched letter by letter.
pub fn align(
    spoken: &[String],
    timed: &[(String, f64, f64)],
    duration: f64,
) -> (Vec<(f64, f64)>, bool) {
    let mut marks: Vec<(char, f64, f64)> = Vec::new();
    // An audio tag (`[laughs]`) may be timed too, but it isn't a word of the line.
    let mut tag = false;
    for (text, a, b) in timed {
        let kept: String = text
            .chars()
            .filter(|c| {
                let keep = !tag && *c != '[';
                tag = (tag || *c == '[') && *c != ']';
                keep
            })
            .collect();
        let cs = letters(&kept);
        let n = cs.len().max(1) as f64;
        for (i, c) in cs.into_iter().enumerate() {
            let at = |k: f64| a + (b - a) * k / n;
            marks.push((c, at(i as f64), at(i as f64 + 1.0)));
        }
    }
    let words: Vec<Vec<char>> = spoken.iter().map(|w| letters(w)).collect();
    let total: usize = words.iter().map(Vec::len).sum();
    let exact = total == marks.len()
        && words
            .iter()
            .flatten()
            .zip(&marks)
            .all(|(c, (m, _, _))| c == m);
    // Nothing timed: spread over the whole line.
    if marks.is_empty() {
        marks.push((' ', 0.0, duration));
    }
    let scale = marks.len() as f64 / total.max(1) as f64;
    let time_at = |pos: f64| -> f64 {
        let p = (pos * scale).clamp(0.0, marks.len() as f64);
        let i = (p.floor() as usize).min(marks.len() - 1);
        let (_, a, b) = marks[i];
        a + (b - a) * (p - i as f64)
    };
    let mut at = 0usize;
    let mut out = Vec::new();
    for w in &words {
        let (from, to) = (at, at + w.len());
        at = to;
        if w.is_empty() {
            let t = time_at(from as f64);
            out.push((t, t));
        } else if exact {
            out.push((marks[from].1, marks[to - 1].2));
        } else {
            out.push((time_at(from as f64), time_at(to as f64)));
        }
    }
    (out, exact)
}

/// The account's voices, filtered as the service can and then by `query`.
/// With the account's plan, each says whether it can be used.
pub fn voices(
    access: &Access,
    query: &str,
    gender: &str,
    language: &str,
    tier: Option<&str>,
) -> Result<Vec<ServiceVoice>, String> {
    let q = query.trim().to_lowercase();
    let text = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    match access.service {
        Service::Cartesia => {
            let mut path = "/voices?limit=100".to_string();
            if !q.is_empty() {
                path += &format!("&q={}", encode(&q));
            }
            match gender {
                "male" => path += "&gender=masculine",
                "female" => path += "&gender=feminine",
                _ => {}
            }
            if !language.is_empty() {
                path += &format!("&language={}", encode(language));
            }
            let body = ask(access, &path, None)?;
            let v: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
            let list = v["data"].as_array().or(v.as_array()).cloned();
            Ok(list
                .unwrap_or_default()
                .iter()
                .map(|x| ServiceVoice {
                    id: text(x, "id"),
                    name: text(x, "name"),
                    engine: Service::Cartesia.id(),
                    gender: match text(x, "gender").as_str() {
                        "masculine" => "male".into(),
                        "feminine" => "female".into(),
                        other => other.into(),
                    },
                    language: x["accents"][0]["locale"]
                        .as_str()
                        .or(x["language"].as_str())
                        .unwrap_or("")
                        .into(),
                    about: text(x, "description"),
                    ..Default::default()
                })
                .collect())
        }
        Service::ElevenLabs => {
            let mut path = "/v2/voices?page_size=100&include_total_count=false".to_string();
            if !q.is_empty() {
                path += &format!("&search={}", encode(&q));
            }
            if matches!(gender, "male" | "female") {
                path += &format!("&gender={gender}");
            }
            let body = ask(access, &path, None)?;
            let v: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
            Ok(v["voices"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .iter()
                .map(|x| ServiceVoice {
                    usable: tier.map(|t| super::voice_plan::plan_problem(x, t).is_none()),
                    why_not: tier
                        .and_then(|t| super::voice_plan::plan_problem(x, t))
                        .unwrap_or_default(),
                    id: text(x, "voice_id"),
                    name: text(x, "name"),
                    engine: Service::ElevenLabs.id(),
                    gender: text(&x["labels"], "gender"),
                    language: text(&x["labels"], "accent"),
                    about: [
                        text(&x["labels"], "descriptive"),
                        text(&x["labels"], "use_case"),
                        text(x, "description"),
                    ]
                    .into_iter()
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(", "),
                    ..Default::default()
                })
                .collect())
        }
    }
}

/// The ElevenLabs library, by what voices are called or how they're described. Reading it is free.
pub fn library(
    access: &Access,
    query: &str,
    gender: &str,
    language: &str,
    page: u32,
) -> Result<Vec<ServiceVoice>, String> {
    if access.service != Service::ElevenLabs {
        return Err("Only ElevenLabs has a library to add voices from; Cartesia's voices are all in the voices tool.".into());
    }
    let mut path = format!("/v1/shared-voices?page_size=30&page={page}");
    for (key, value) in [
        ("search", query),
        ("gender", gender),
        ("language", language),
    ] {
        if !value.trim().is_empty() {
            path += &format!("&{key}={}", encode(value.trim()));
        }
    }
    let v = get_json(access, &path)?;
    let text = |x: &Value, k: &str| x.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    Ok(v["voices"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|x| {
            let mut about = vec![text(x, "descriptive"), text(x, "use_case")];
            if let Some(days) = x["notice_period"].as_i64().filter(|d| *d > 0) {
                about.push(format!("{days} days' notice before it goes"));
            }
            if let Some(rate) = x["rate"].as_f64().filter(|r| *r > 1.0) {
                about.push(format!("{rate} times the credits"));
            }
            if let Some(used) = x["usage_character_count_1y"].as_i64() {
                about.push(format!("{used} characters used in a year"));
            }
            if x["free_users_allowed"].as_bool() == Some(false) {
                about.push("paid plans only".into());
            }
            if x["is_added_by_user"].as_bool() == Some(true) {
                about.push("already in the account".into());
            }
            about.push(text(x, "description"));
            ServiceVoice {
                id: text(x, "voice_id"),
                name: text(x, "name"),
                engine: Service::ElevenLabs.id(),
                gender: text(x, "gender"),
                language: [text(x, "language"), text(x, "accent")]
                    .into_iter()
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(" "),
                about: about
                    .into_iter()
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(", "),
                owner: text(x, "public_owner_id"),
                ..Default::default()
            }
        })
        .collect())
}

/// The few that answer a search: the ones called exactly that first, then the ones in the language
/// wanted, as the library gave them. The same voice is listed once, in that language if it's there.
pub fn best_of(
    found: Vec<ServiceVoice>,
    query: &str,
    language: &str,
    max: usize,
) -> Vec<ServiceVoice> {
    let wanted = query.trim().to_lowercase();
    let language = language
        .split(['-', '_'])
        .next()
        .unwrap_or("")
        .to_lowercase();
    let language = if language.is_empty() {
        "en".to_string()
    } else {
        language
    };
    let speaks = |v: &ServiceVoice| v.language.split(' ').next() == Some(language.as_str());
    let name_rank = |v: &ServiceVoice| {
        let name = v.name.to_lowercase();
        match () {
            _ if name == wanted => 0,
            _ if !wanted.is_empty() && name.starts_with(&wanted) => 1,
            _ if wanted.split_whitespace().all(|w| name.contains(w)) => 2,
            _ => 3,
        }
    };
    let mut all = found;
    all.sort_by_key(|v| (name_rank(v), !speaks(v)));
    let mut out: Vec<ServiceVoice> = Vec::new();
    for v in all {
        if out.len() == max {
            break;
        }
        if !out.iter().any(|o| o.id == v.id) {
            out.push(v);
        }
    }
    out
}

/// Adds a library voice to the account's own ("My Voices") and gives the id it has there.
pub fn add_voice(access: &Access, owner: &str, voice: &str, name: &str) -> Result<String, String> {
    let body = json!({ "new_name": name });
    let path = format!("/v1/voices/add/{}/{}", encode(owner), encode(voice));
    let v: Value =
        serde_json::from_str(&ask(access, &path, Some(body))?).map_err(|_| cut(access.service))?;
    v["voice_id"]
        .as_str()
        .filter(|id| !id.is_empty())
        .map(str::to_string)
        .ok_or_else(|| cut(access.service))
}

fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use std::time::Instant;

    /// A service that answers with the given replies in order, and keeps what it was asked.
    pub fn serve(replies: Vec<(u16, String)>) -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        std::thread::spawn(move || {
            for (status, body) in replies {
                let Ok((mut s, _)) = listener.accept() else {
                    return;
                };
                let mut got = Vec::new();
                let mut buf = [0u8; 4096];
                loop {
                    let n = s.read(&mut buf).unwrap_or(0);
                    got.extend_from_slice(&buf[..n]);
                    let text = String::from_utf8_lossy(&got).into_owned();
                    let Some(head) = text.find("\r\n\r\n") else {
                        if n == 0 {
                            break;
                        }
                        continue;
                    };
                    let len = text
                        .lines()
                        .find_map(|l| {
                            l.to_ascii_lowercase()
                                .strip_prefix("content-length:")
                                .and_then(|v| v.trim().parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    if got.len() >= head + 4 + len || n == 0 {
                        break;
                    }
                }
                log.lock()
                    .unwrap()
                    .push(String::from_utf8_lossy(&got).into_owned());
                let _ = write!(
                    s,
                    "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (base, seen)
    }

    /// A service that answers each path with its own reply, as many times as it's asked.
    pub fn serve_paths(
        routes: Vec<(&'static str, u16, Value)>,
    ) -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        std::thread::spawn(move || {
            while let Ok((mut s, _)) = listener.accept() {
                let mut got = Vec::new();
                let mut buf = [0u8; 4096];
                while !String::from_utf8_lossy(&got).contains("\r\n\r\n") {
                    match s.read(&mut buf) {
                        Ok(n) if n > 0 => got.extend_from_slice(&buf[..n]),
                        _ => break,
                    }
                }
                let text = String::from_utf8_lossy(&got).into_owned();
                let path = text.split_whitespace().nth(1).unwrap_or("").to_string();
                log.lock().unwrap().push(text);
                let (status, body) = routes
                    .iter()
                    .find(|(p, _, _)| path.split('?').next() == Some(*p))
                    .map_or((404, "{}".to_string()), |(_, st, b)| (*st, b.to_string()));
                let _ = write!(
                    s,
                    "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (base, seen)
    }

    fn access(service: Service, base: String, cancelled: &AtomicBool) -> Access<'_> {
        Access {
            service,
            key: "sk_secret".into(),
            base,
            cancelled,
        }
    }

    static PLAIN: Tone = Tone {
        stability: None,
        similarity: None,
        style: None,
        speaker_boost: None,
        clone_strength: None,
        filter: None,
        distance: None,
    };

    fn speech(text: &str) -> Speech<'_> {
        Speech {
            text,
            voice: "v1",
            model: CARTESIA_MODEL,
            speed: 1.1,
            language: "en",
            emotion: Some("excited"),
            before: None,
            after: None,
            seed: 7,
            tone: &PLAIN,
        }
    }

    const CARTESIA_OK: &str = "event: chunk\ndata: {\"type\":\"chunk\",\"done\":false,\"data\":\"AAABAA==\"}\n\ndata: {\"type\":\"timestamps\",\"word_timestamps\":{\"words\":[\"Hello\",\"world!\"],\"start\":[0,0.5],\"end\":[0.4,0.9]}}\n\ndata: {\"type\":\"done\",\"done\":true}\n\n";

    #[test]
    fn cartesia_says_a_line_with_its_times() {
        let off = AtomicBool::new(false);
        let (base, seen) = serve(vec![(200, CARTESIA_OK.into())]);
        let out = speak(
            &access(Service::Cartesia, base, &off),
            &speech("Hello world!"),
        )
        .unwrap();
        assert_eq!((out.pcm.len(), out.rate), (4, 44_100));
        assert_eq!(out.timed[1], ("world!".to_string(), 0.5, 0.9));
        let asked = seen.lock().unwrap()[0].clone();
        assert!(asked.starts_with("POST /tts/sse"));
        assert!(asked.contains("Bearer sk_secret") && asked.contains("\"add_timestamps\":true"));
        assert!(asked.contains("\"emotion\":\"excited\"") && asked.contains("\"speed\":1.1"));
    }

    #[test]
    fn elevenlabs_says_a_line_with_its_times() {
        let off = AtomicBool::new(false);
        let body = r#"{"audio_base64":"AAABAA==","alignment":{"characters":["H","i"],"character_start_times_seconds":[0.0,0.1],"character_end_times_seconds":[0.1,0.3]}}"#;
        let (base, seen) = serve(vec![(200, body.into())]);
        let mut s = speech("Hi");
        s.model = ELEVEN_MODEL;
        s.before = Some("Before.");
        let out = speak(&access(Service::ElevenLabs, base, &off), &s).unwrap();
        assert_eq!(out.rate, 24_000);
        assert_eq!(out.timed.len(), 2);
        let asked = seen.lock().unwrap()[0].clone();
        assert!(asked.contains("/v1/text-to-speech/v1/with-timestamps?output_format=pcm_24000"));
        assert!(asked.contains("xi-api-key: sk_secret"));
        assert!(asked.contains("previous_text") && !asked.contains("language_code"));
        assert!(asked.contains("\"seed\":7"));
    }

    #[test]
    fn elevenlabs_gets_the_settings_asked() {
        let off = AtomicBool::new(false);
        let body = r#"{"audio_base64":"AAABAA==","voice_segments":[],"alignment":{"characters":["H","i"],"character_start_times_seconds":[0.0,0.1],"character_end_times_seconds":[0.1,0.3]}}"#;
        let (base, seen) = serve(vec![(200, body.into()), (200, body.into())]);
        let tone = Tone {
            stability: Some(0.3),
            similarity: Some(0.8),
            style: Some(0.2),
            speaker_boost: Some(false),
            clone_strength: Some(0.5),
            filter: Some("old_radio".into()),
            distance: Some(0.4),
        };
        let mut s = speech("Hi");
        s.model = ELEVEN_MODEL;
        s.tone = &tone;
        let access = access(Service::ElevenLabs, base, &off);
        speak(&access, &s).unwrap();
        s.model = "eleven_v4";
        speak(&access, &s).unwrap();
        let seen = seen.lock().unwrap();
        let body = |i: usize| -> Value {
            serde_json::from_str(seen[i].split("\r\n\r\n").nth(1).unwrap()).unwrap()
        };
        let (tts, dialogue) = (body(0), body(1));
        assert_eq!(
            tts["voice_settings"],
            json!({"speed": 1.1, "stability": 0.3, "similarity_boost": 0.8, "style": 0.2, "use_speaker_boost": false})
        );
        assert_eq!(
            tts["audio_effects"],
            json!({"filter_preset_id": "old_radio", "distance": 0.4})
        );
        assert_eq!(
            dialogue["settings"],
            json!({"stability": 0.3, "similarity": 0.8, "clone_strength": 0.5})
        );
        assert_eq!(dialogue["audio_effects"]["filter_preset_id"], "old_radio");
        // Without settings nothing is sent but the speed.
        assert!(PLAIN.effects().is_none());
        assert!(tone.check("").is_ok());
        let wrong = Tone {
            stability: Some(2.0),
            ..Tone::default()
        };
        assert_eq!(
            wrong.check("cast.bob.").unwrap_err(),
            "cast.bob.stability goes from 0 to 1."
        );
        let odd = Tone {
            filter: Some("a b".into()),
            ..Tone::default()
        };
        assert!(odd.check("").is_err());
    }

    #[test]
    fn audio_tags_are_timed_but_not_words() {
        let timed: Vec<(String, f64, f64)> = "[laughs] Hi you"
            .chars()
            .enumerate()
            .map(|(i, c)| (c.to_string(), i as f64 * 0.1, i as f64 * 0.1 + 0.1))
            .collect();
        let (times, exact) = align(&["Hi".into(), "you".into()], &timed, 2.0);
        assert!(exact);
        assert!((times[0].0 - 0.9).abs() < 1e-9 && (times[1].1 - 1.5).abs() < 1e-9);
        assert!(
            takes_tags("eleven_v4")
                && takes_tags("eleven_v3")
                && !takes_tags("eleven_multilingual_v2")
        );
    }

    #[test]
    fn v4_goes_through_dialogue() {
        let off = AtomicBool::new(false);
        let body = r#"{"audio_base64":"AAABAA==","voice_segments":[],"alignment":{"characters":["H","i"],"character_start_times_seconds":[0.0,0.1],"character_end_times_seconds":[0.1,0.3]}}"#;
        let (base, seen) = serve(vec![(200, body.into())]);
        let mut s = speech("Hi");
        s.model = "eleven_v4";
        let long = "word ".repeat(60);
        s.before = Some(&long);
        let out = speak(&access(Service::ElevenLabs, base, &off), &s).unwrap();
        assert_eq!(out.timed.len(), 2);
        let asked = seen.lock().unwrap()[0].clone();
        assert!(asked.contains("/v1/text-to-dialogue/with-timestamps?output_format=pcm_24000"));
        assert!(asked.contains("\"inputs\":[{"));
        let json: Value = serde_json::from_str(asked.split("\r\n\r\n").nth(1).unwrap()).unwrap();
        assert!(json["previous_text"].as_str().unwrap().len() <= 100);
        assert_eq!(Service::ElevenLabs.speeds("eleven_v4"), (1.0, 1.0));
        assert_eq!(near("one two three", 9, true), "three");
        assert_eq!(near("one two three", 8, false), "one two");
    }

    #[test]
    fn a_cut_answer_is_noticed() {
        let done = CARTESIA_OK.find("data: {\"type\":\"done\"").unwrap();
        let e = parse_cartesia(&CARTESIA_OK[..done]).err().unwrap();
        assert!(
            e.contains("cut") && e.contains("may have been charged"),
            "{e}"
        );
        assert!(parse_eleven("{\"audio_base64\":\"AAA")
            .err()
            .unwrap()
            .contains("cut"));
        // Times far past the end of the sound.
        let short = r#"{"audio_base64":"AAABAA==","alignment":{"characters":["a"],"character_start_times_seconds":[9.0],"character_end_times_seconds":[9.2]}}"#;
        assert!(parse_eleven(short).err().unwrap().contains("cut"));
        // A connection that closes before the whole answer.
        let off = AtomicBool::new(false);
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut buf = [0u8; 8192];
            let _ = s.read(&mut buf);
            let _ = s.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 5000\r\n\r\n{\"audio");
        });
        let e = speak(&access(Service::ElevenLabs, base, &off), &speech("Hi"))
            .err()
            .unwrap();
        assert!(e.contains("Couldn't reach"), "{e}");
    }

    #[test]
    fn reads_pasted_links() {
        let id = "TESTvoiceId000000001";
        let just = Some((None, id.to_string()));
        assert_eq!(pasted_voice(id), just);
        assert_eq!(
            pasted_voice(&format!(
                "https://elevenlabs.io/app/voice-library?voiceId={id}&x=1"
            )),
            just
        );
        assert_eq!(
            pasted_voice(&format!(" https://elevenlabs.io/voices/{id} ")),
            just
        );
        assert_eq!(
            pasted_voice(&format!(
                "https://elevenlabs.io/app/voice-lab/share/owner123/{id}?from=x"
            )),
            Some((Some("owner123".into()), id.to_string()))
        );
        assert_eq!(pasted_voice("Mark - Natural Conversations"), None);
        assert_eq!(pasted_voice("https://elevenlabs.io/pricing"), None);
    }

    #[test]
    fn searches_the_library_and_adds_a_voice() {
        let off = AtomicBool::new(false);
        let (base, seen) = serve_paths(vec![
            (
                "/v1/shared-voices",
                200,
                json!({"voices": [{"public_owner_id": "o1", "voice_id": "v1", "name": "Mark", "gender": "male", "language": "en", "accent": "american", "notice_period": 730, "rate": 1.0, "free_users_allowed": false}]}),
            ),
            ("/v1/voices/add/o1/v1", 200, json!({"voice_id": "mine"})),
        ]);
        let a = access(Service::ElevenLabs, base, &off);
        let found = library(&a, "Mark Natural", "male", "en", 0).unwrap();
        assert_eq!(
            (found[0].owner.as_str(), found[0].language.as_str()),
            ("o1", "en american")
        );
        assert!(found[0].about.contains("730 days") && found[0].about.contains("paid plans only"));
        assert_eq!(add_voice(&a, "o1", "v1", "Mark").unwrap(), "mine");
        let seen = seen.lock().unwrap();
        assert!(seen[0].contains("search=Mark%20Natural&gender=male&language=en"));
        assert!(seen[1].starts_with("POST "));
    }

    #[test]
    fn a_library_search_answers_with_few_and_the_right_one_first() {
        let v = |id: &str, name: &str, language: &str| ServiceVoice {
            id: id.into(),
            name: name.into(),
            language: language.into(),
            ..Default::default()
        };
        let mut found: Vec<ServiceVoice> = (0..20)
            .map(|i| v(&format!("x{i}"), "Marcus", "es latin"))
            .collect();
        found.push(v("long", "Mark - Natural Conversations II", "en american"));
        found.push(v("mark", "Mark - Natural Conversations", "fr standard"));
        found.push(v("mark", "Mark - Natural Conversations", "en american"));
        found.push(v("other", "Conversations with Mark, natural", "en british"));
        let best = best_of(found.clone(), " mark - natural conversations", "", 5);
        assert_eq!(best.len(), 5);
        assert_eq!(
            (best[0].id.as_str(), best[0].language.as_str()),
            ("mark", "en american")
        );
        assert_eq!(best[1].id, "long");
        assert_eq!(best.iter().filter(|b| b.id == "mark").count(), 1);
        assert_eq!(
            best_of(found, "mark", "fr-FR", 5)[0].language,
            "fr standard"
        );
    }

    #[test]
    fn says_which_voices_the_plan_can_use() {
        let off = AtomicBool::new(false);
        let (base, _) = serve_paths(vec![(
            "/v2/voices",
            200,
            json!({"voices": [
                {"voice_id": "a", "name": "Luca", "category": "premade"},
                {"voice_id": "b", "name": "Mark", "category": "professional", "sharing": {"rate": 1.0}},
            ]}),
        )]);
        let a = access(Service::ElevenLabs, base, &off);
        let free = voices(&a, "", "", "", Some("free")).unwrap();
        assert_eq!((free[0].usable, free[1].usable), (Some(true), Some(false)));
        assert!(free[1].why_not.contains("Starter"));
        let unknown = voices(&a, "", "", "", None).unwrap();
        assert_eq!(unknown[1].usable, None);
    }

    #[test]
    fn a_service_that_quotes_the_key_doesnt_leak_it() {
        let off = AtomicBool::new(false);
        let (base, _) = serve(vec![(
            400,
            r#"{"message":"bad key sk_secret here"}"#.into(),
        )]);
        let e = speak(&access(Service::Cartesia, base, &off), &speech("Hi"))
            .err()
            .unwrap();
        assert!(!e.contains("sk_secret") && e.contains("bad key"), "{e}");
    }

    #[test]
    fn a_busy_service_is_asked_again() {
        let off = AtomicBool::new(false);
        let (base, seen) = serve(vec![(429, "{}".into()), (200, CARTESIA_OK.into())]);
        assert!(speak(
            &access(Service::Cartesia, base, &off),
            &speech("Hello world!")
        )
        .is_ok());
        assert_eq!(seen.lock().unwrap().len(), 2);
    }

    #[test]
    fn errors_say_what_to_do() {
        let off = AtomicBool::new(false);
        let cases = [
            (Service::Cartesia, 401, r#"{"message":"bad"}"#, "API key"),
            (
                Service::Cartesia,
                402,
                r#"{"error_code":"quota_exceeded","message":"none left"}"#,
                "no credit left",
            ),
            (
                Service::Cartesia,
                404,
                r#"{"error_code":"voice_not_found"}"#,
                "voices tool",
            ),
            (
                Service::ElevenLabs,
                401,
                r#"{"detail":{"status":"quota_exceeded","message":"0 left"}}"#,
                "no credit left",
            ),
            (
                Service::ElevenLabs,
                402,
                r#"{"detail":{"code":"insufficient_credits"}}"#,
                "no credit left",
            ),
            (
                Service::ElevenLabs,
                403,
                r#"{"detail":{"code":"subscription_required"}}"#,
                "plan",
            ),
            (
                Service::ElevenLabs,
                401,
                r#"{"detail":{"code":"invalid_api_key"}}"#,
                "API key",
            ),
            (Service::ElevenLabs, 500, "oops", "on its side"),
            (
                Service::ElevenLabs,
                429,
                r#"{"detail":{"type":"rate_limit_error","code":"concurrent_limit_exceeded"}}"#,
                "too many requests",
            ),
            (
                Service::ElevenLabs,
                403,
                r#"{"detail":{"type":"authorization_error","code":"insufficient_permissions"}}"#,
                "text_to_speech",
            ),
            (
                Service::ElevenLabs,
                402,
                r#"{"detail":{"message":"This voice is not available for free users."}}"#,
                "paid plan",
            ),
            (
                Service::ElevenLabs,
                404,
                r#"{"detail":{"type":"not_found","code":"voice_not_found"}}"#,
                "no such voice",
            ),
        ];
        for (service, status, body, expected) in cases {
            let (base, _) = serve(vec![(status, body.into()); 3]);
            let e = speak(&access(service, base, &off), &speech("Hi"))
                .err()
                .unwrap();
            assert!(e.contains(expected), "{status} {body}: {e}");
            assert!(!e.contains("sk_secret"));
        }
        let e = parse_cartesia("data: {\"type\":\"error\",\"status_code\":402,\"error_code\":\"quota_exceeded\",\"message\":\"x\"}").err().unwrap();
        assert!(e.contains("no credit left"));
        assert!(parse_cartesia("").err().unwrap().contains("no audio"));
    }

    #[test]
    fn no_internet_says_so() {
        let off = AtomicBool::new(false);
        // A port nobody listens on.
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let e = speak(
            &access(Service::Cartesia, format!("http://127.0.0.1:{port}"), &off),
            &speech("Hi"),
        )
        .err()
        .unwrap();
        assert!(e.contains("internet connection"), "{e}");
    }

    #[test]
    fn stopping_doesnt_wait_for_the_service() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let cancelled = AtomicBool::new(false);
        let start = Instant::now();
        std::thread::scope(|s| {
            s.spawn(|| {
                std::thread::sleep(Duration::from_millis(150));
                cancelled.store(true, Ordering::SeqCst);
            });
            let e = speak(&access(Service::Cartesia, base, &cancelled), &speech("Hi"))
                .err()
                .unwrap();
            assert_eq!(e, "Cancelled.");
        });
        assert!(start.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn times_follow_the_written_words() {
        let spoken: Vec<String> = ["It", "was", "—", "$1,000!"].map(String::from).to_vec();
        let timed = [("It", 0.0, 0.2), ("was", 0.2, 0.5), ("$1,000!", 0.6, 1.4)]
            .map(|(t, a, b)| (t.to_string(), a, b));
        let (out, exact) = align(&spoken, &timed, 1.5);
        assert!(exact);
        assert_eq!(out[0], (0.0, 0.2));
        assert_eq!(out[3], (0.6, 1.4));
        assert!(out[2].0 == out[2].1);
        // The service said the number in words: the times are spread, in order, and marked so.
        let words = [
            ("It", 0.0, 0.2),
            ("was", 0.2, 0.5),
            ("onethousanddollars", 0.6, 1.4),
        ]
        .map(|(t, a, b)| (t.to_string(), a, b));
        let (out, exact) = align(&spoken, &words, 1.5);
        assert!(!exact);
        assert!(out.windows(2).all(|w| w[0].1 <= w[1].0 + 1e-9));
        let (out, _) = align(&spoken, &[], 2.0);
        assert!((out[3].1 - 2.0).abs() < 1e-9);
    }

    #[test]
    fn lists_voices() {
        let off = AtomicBool::new(false);
        let (base, seen) = serve(vec![(
            200,
            r#"{"data":[{"id":"a","name":"Daniel","gender":"masculine","accents":[{"locale":"en-US"}],"description":"d"}],"has_more":false}"#.into(),
        )]);
        let v = voices(
            &access(Service::Cartesia, base, &off),
            "Fast talker",
            "male",
            "en",
            None,
        )
        .unwrap();
        assert_eq!(
            (
                v[0].name.as_str(),
                v[0].gender.as_str(),
                v[0].language.as_str()
            ),
            ("Daniel", "male", "en-US")
        );
        assert!(seen.lock().unwrap()[0].contains("q=fast%20talker&gender=masculine&language=en"));
    }
}
