//! What a video must pass before it can go to YouTube as a Short: its texts, its answers and date,
//! and its MP4 (shape, length, sound, and that it's whole).

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{Map, Value};

use super::publish::{now_ms, Package, Visibility};
use super::{env, media};

/// What YouTube accepts (https://developers.google.com/youtube/v3/docs/videos).
const TITLE_MAX: usize = 100;
const DESCRIPTION_MAX_BYTES: usize = 5000;
/// The longest a Short can be, and the length over which an active copyright claim blocks it
/// (https://support.google.com/youtube/answer/15424877).
const SHORT_MAX_SECS: f64 = 180.0;
const CLAIM_BLOCK_SECS: f64 = 60.0;
/// YouTube plays back at about -14 LUFS: it turns loud videos down and leaves quiet ones quiet.
const QUIET_LUFS: f64 = -20.0;
const LOUD_LUFS: f64 = -9.0;
const SILENT_LUFS: f64 = -60.0;
const PEAK_MAX_DB: f64 = -0.5;
/// How much shorter than its header says a file may really be.
const CUT_TOLERANCE_SECS: f64 = 0.5;
/// A date this close could pass while the file uploads, and YouTube publishes a past date at once.
const MIN_LEAD_SECS: i64 = 15 * 60;
const FFMPEG_TIMEOUT: Duration = Duration::from_secs(5 * 60);

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    /// It can't be uploaded like this.
    Error,
    Warning,
}

/// Something to fix: the UI shows `code` in the user's language, the agent reads `message`.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Issue {
    pub code: &'static str,
    pub level: Level,
    pub message: String,
    #[serde(skip_serializing_if = "Map::is_empty")]
    pub params: Map<String, Value>,
}

impl Issue {
    fn new(level: Level, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            level,
            message: message.into(),
            params: Map::new(),
        }
    }

    fn error(code: &'static str, message: impl Into<String>) -> Self {
        Self::new(Level::Error, code, message)
    }

    fn warning(code: &'static str, message: impl Into<String>) -> Self {
        Self::new(Level::Warning, code, message)
    }

    fn with(mut self, key: &str, value: impl Into<Value>) -> Self {
        self.params.insert(key.to_string(), value.into());
        self
    }
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileFacts {
    pub size: u64,
    /// Size and time of change: what the file was when it was checked.
    pub stamp: String,
    pub duration_secs: f64,
    /// How long the header says its pictures last; the sound may go on longer.
    pub picture_secs: f64,
    /// How far its pictures really reach; a cut-off file has less.
    pub read_secs: f64,
    /// As it is shown, turned if the file says so.
    pub width: u64,
    pub height: u64,
    pub has_audio: bool,
    pub loudness_lufs: Option<f64>,
    pub peak_db: Option<f64>,
    /// What ffmpeg complained about while reading it whole.
    pub read_errors: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub facts: Option<FileFacts>,
    /// Errors first.
    pub issues: Vec<Issue>,
    /// The description as it would go out, sources included.
    pub description: String,
}

/// One library asset a video shows, as the render noted it (`nyxs/lib/assetLibrary.mjs`).
#[derive(serde::Deserialize, Default)]
#[serde(default)]
pub struct UsedAsset {
    pub id: String,
    pub name: String,
    pub license: String,
    pub credit: String,
    /// Gone from the library when the video was rendered: its credit is unknown.
    pub missing: bool,
}

/// The library assets a video shows, from the `<video>.assets.json` its render wrote beside it (none
/// for a video rendered without one).
pub fn used_assets(video_path: &str) -> Vec<UsedAsset> {
    #[derive(serde::Deserialize)]
    struct File {
        assets: Vec<UsedAsset>,
    }
    if video_path.trim().is_empty() {
        return Vec::new();
    }
    fs::read(format!("{}.assets.json", video_path.trim()))
        .ok()
        .and_then(|b| serde_json::from_slice::<File>(&b).ok())
        .map(|f| f.assets)
        .unwrap_or_default()
}

/// The credit lines a video owes: one per CC BY asset it shows (CC0 owes none).
pub fn credits(video_path: &str) -> Vec<String> {
    let mut out: Vec<String> = used_assets(video_path)
        .into_iter()
        .filter(|a| a.license != "CC0-1.0" && !a.credit.trim().is_empty())
        .map(|a| a.credit.trim().to_string())
        .collect();
    out.dedup();
    out
}

/// The description with its sources at the end, and after them the credits of the library's CC BY
/// models the video shows, always from the file as it is now. Links in a Short's description
/// can't be clicked, but they can be read and copied.
pub fn full_description(p: &Package) -> String {
    let text = description_with_sources(p);
    let owed = credits(&p.video_path);
    if owed.is_empty() {
        return text;
    }
    let label = match p.credits_label.trim() {
        "" => "Credits:",
        l => l,
    };
    let block = format!(
        "{label}
{}",
        owed.join(
            "
"
        )
    );
    if text.is_empty() {
        block
    } else {
        format!(
            "{text}

{block}"
        )
    }
}

fn description_with_sources(p: &Package) -> String {
    let lines: Vec<String> = p
        .sources
        .iter()
        .filter_map(|s| match (s.title.trim(), s.url.trim()) {
            ("", "") => None,
            ("", u) => Some(u.to_string()),
            (t, "") => Some(t.to_string()),
            (t, u) => Some(format!("{t}: {u}")),
        })
        .collect();
    let body = p.description.trim();
    if lines.is_empty() {
        return body.to_string();
    }
    let label = match p.sources_label.trim() {
        "" => "Sources:",
        l => l,
    };
    let sources = format!("{label}\n{}", lines.join("\n"));
    if body.is_empty() {
        sources
    } else {
        format!("{body}\n\n{sources}")
    }
}

/// `publish_at_utc` is the package's date in UTC, worked out where the time zones are known (the
/// frontend).
pub fn text_issues(p: &Package, publish_at_utc: Option<&str>, now_secs: i64) -> Vec<Issue> {
    let mut out = Vec::new();
    let title = p.title.trim();
    let title_len = title.encode_utf16().count();
    if title.is_empty() {
        out.push(Issue::error("titleMissing", "It has no title."));
    } else if title_len > TITLE_MAX {
        let msg = format!("The title has {title_len} characters; YouTube takes {TITLE_MAX}.");
        out.push(
            Issue::error("titleTooLong", msg)
                .with("length", title_len)
                .with("max", TITLE_MAX),
        );
    }
    let description = full_description(p);
    let bytes = description.len();
    if bytes > DESCRIPTION_MAX_BYTES {
        let msg = format!(
            "The description with its sources takes {bytes} bytes; YouTube takes {DESCRIPTION_MAX_BYTES}."
        );
        out.push(
            Issue::error("descriptionTooLong", msg)
                .with("length", bytes)
                .with("max", DESCRIPTION_MAX_BYTES),
        );
    }
    if title.contains(['<', '>']) || description.contains(['<', '>']) {
        out.push(Issue::error(
            "angleBrackets",
            "YouTube doesn't take < or > in the title or the description.",
        ));
    }
    for a in used_assets(&p.video_path)
        .iter()
        .filter(|a| a.missing || (a.license != "CC0-1.0" && a.credit.trim().is_empty()))
    {
        let name = if a.name.is_empty() { &a.id } else { &a.name };
        out.push(
            Issue::error(
                "creditUnknown",
                format!("The video shows {name}, whose credit isn't known: it left the asset library before the render."),
            )
            .with("name", name.as_str()),
        );
    }
    if !p.sources.iter().any(|s| !s.url.trim().is_empty()) {
        out.push(Issue::warning(
            "noSources",
            "The description has no sources.",
        ));
    }
    if p.language.trim().is_empty() {
        out.push(Issue::error("languageMissing", "Its language isn't set."));
    }
    if p.realistic_ai.is_none() {
        out.push(Issue::error(
            "aiUnanswered",
            "It doesn't say whether it has realistic AI content (YouTube asks to declare it).",
        ));
    }
    if p.made_for_kids.is_none() {
        out.push(Issue::error(
            "kidsUnanswered",
            "It doesn't say whether it's made for kids (YouTube requires it).",
        ));
    }
    if p.visibility == Visibility::Scheduled {
        match publish_at_utc.map(parse_utc) {
            None => out.push(Issue::error(
                "dateMissing",
                "It's scheduled but has no date and time.",
            )),
            Some(None) => out.push(Issue::error("dateInvalid", "Its date isn't valid.")),
            Some(Some(at)) if at < now_secs + MIN_LEAD_SECS => out.push(Issue::error(
                "datePast",
                "Its date has passed or is less than 15 minutes away: YouTube would publish it at once.",
            )),
            _ => {}
        }
    }
    out
}

/// Seconds since the epoch of a UTC date like `2026-12-05T09:00:00Z` (fractions allowed).
pub fn parse_utc(text: &str) -> Option<i64> {
    let (date, time) = text.strip_suffix('Z')?.split_once('T')?;
    let nums =
        |s: &str, sep: char| -> Option<Vec<i64>> { s.split(sep).map(|n| n.parse().ok()).collect() };
    let d = nums(date, '-')?;
    let t = nums(time.split('.').next()?, ':')?;
    let (&[y, m, day], &[h, min, s]) = (d.as_slice(), t.as_slice()) else {
        return None;
    };
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let month_days = match m {
        2 => 28 + i64::from(leap),
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => return None,
    };
    let valid = (1..=month_days).contains(&day)
        && (0..24).contains(&h)
        && (0..60).contains(&min)
        && (0..60).contains(&s);
    if !valid {
        return None;
    }
    // Days since 1970 of a civil date (Howard Hinnant's algorithm).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(days * 86_400 + h * 3600 + min * 60 + s)
}

fn one_decimal(n: f64) -> f64 {
    (n * 10.0).round() / 10.0
}

pub fn file_issues(path: &str, facts: &FileFacts) -> Vec<Issue> {
    if let Some(detail) = &facts.read_errors {
        let msg = format!("The file is damaged or incomplete: {detail}");
        return vec![Issue::error("damaged", msg).with("detail", detail.as_str())];
    }
    let mut out = Vec::new();
    if !path.to_lowercase().ends_with(".mp4") {
        out.push(Issue::error("notMp4", "The file isn't an MP4."));
    }
    let (w, h) = (facts.width, facts.height);
    if w == 0 || h == 0 {
        out.push(Issue::error("noVideo", "The file has no picture."));
        return out;
    }
    if (w as f64 / h as f64 - 9.0 / 16.0).abs() > 0.006 {
        let msg = format!("It's {w}×{h}, not vertical 9:16 (1080×1920).");
        out.push(
            Issue::error("notVertical", msg)
                .with("width", w)
                .with("height", h),
        );
    } else if w < 1080 {
        let msg = format!("It's {w}×{h}; 1080×1920 looks sharper.");
        out.push(
            Issue::warning("lowResolution", msg)
                .with("width", w)
                .with("height", h),
        );
    }
    let secs = facts.duration_secs;
    let shown = one_decimal(secs);
    if secs > SHORT_MAX_SECS {
        let msg = format!("It lasts {shown} s; a Short lasts 3 minutes at most.");
        out.push(Issue::error("tooLong", msg).with("seconds", shown));
    } else if secs > CLAIM_BLOCK_SECS {
        let msg = format!(
            "It lasts {shown} s: over a minute, YouTube blocks a Short with any copyright claim."
        );
        out.push(Issue::warning("overAMinute", msg).with("seconds", shown));
    }
    if secs <= 0.0 || facts.picture_secs - facts.read_secs > CUT_TOLERANCE_SECS {
        let detail = format!(
            "it says {} s and has {} s of picture",
            one_decimal(facts.picture_secs),
            one_decimal(facts.read_secs)
        );
        let msg = format!("The file is cut off: {detail}.");
        out.push(Issue::error("damaged", msg).with("detail", detail));
    }
    out.extend(sound_issues(facts));
    out
}

fn sound_issues(facts: &FileFacts) -> Vec<Issue> {
    if !facts.has_audio {
        return vec![Issue::warning("noAudio", "It has no sound.")];
    }
    let mut out = Vec::new();
    if let Some(lufs) = facts.loudness_lufs {
        let shown = one_decimal(lufs);
        if lufs < SILENT_LUFS {
            return vec![Issue::warning("noAudio", "Its sound is silent.")];
        } else if lufs < QUIET_LUFS {
            let msg = format!("It sounds quiet ({shown} LUFS; aim for -14).");
            out.push(Issue::warning("quiet", msg).with("lufs", shown));
        } else if lufs > LOUD_LUFS {
            let msg =
                format!("It sounds very loud ({shown} LUFS; aim for -14): YouTube turns it down.");
            out.push(Issue::warning("loud", msg).with("lufs", shown));
        }
    }
    if let Some(peak) = facts.peak_db.filter(|p| *p > PEAK_MAX_DB) {
        let shown = one_decimal(peak);
        let msg =
            format!("Its sound peaks at {shown} dB and may crackle (keep it under {PEAK_MAX_DB}).");
        out.push(Issue::warning("clipping", msg).with("peak", shown));
    }
    out
}

fn stamp_of(file: &Path) -> Result<(u64, String), String> {
    let meta = fs::metadata(file)
        .map_err(|e| format!("Couldn't read the video {}: {e}", file.display()))?;
    if !meta.is_file() {
        return Err(format!("{} isn't a file.", file.display()));
    }
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    Ok((meta.len(), format!("{}-{modified}", meta.len())))
}

fn stream<'a>(json: &'a Value, kind: &str) -> Option<&'a Value> {
    let is_kind = |s: &&Value| s.get("codec_type").and_then(Value::as_str) == Some(kind);
    json.get("streams")?.as_array()?.iter().find(is_kind)
}

/// The picture's size as shown: a phone's file may be stored on its side, with a turn written in.
pub fn shown_size(json: &Value) -> Option<(u64, u64)> {
    let v = stream(json, "video")?;
    let (w, h) = (v.get("width")?.as_u64()?, v.get("height")?.as_u64()?);
    let turn = v
        .get("side_data_list")
        .and_then(Value::as_array)
        .and_then(|l| l.iter().find_map(|d| d.get("rotation")?.as_f64()))
        .unwrap_or(0.0);
    let on_its_side = (turn.abs() as i64) % 180 == 90;
    Some(if on_its_side { (h, w) } else { (w, h) })
}

/// The integrated loudness and true peak `loudnorm=print_format=json` prints. Silence is `-inf`.
pub fn parse_loudness(stderr: &str) -> Option<(f64, f64)> {
    let open = stderr.rfind('{')?;
    let close = open + stderr[open..].find('}')?;
    let v: Value = serde_json::from_str(&stderr[open..=close]).ok()?;
    let num = |k: &str| -> Option<f64> {
        match v.get(k)?.as_str()? {
            "-inf" => Some(-99.0),
            s => s.parse().ok(),
        }
    };
    Some((num("input_i")?, num("input_tp")?))
}

/// The last `out_time_us=` of ffmpeg's `-progress`, in seconds.
pub fn parse_out_time(stdout: &str) -> Option<f64> {
    stdout
        .lines()
        .filter_map(|l| l.strip_prefix("out_time_us=")?.trim().parse::<f64>().ok())
        .next_back()
        .map(|us| us / 1_000_000.0)
}

/// Reads the file whole: what it is, how long its picture really lasts and how loud it sounds.
/// `tools` is the folder whose Remotion brings ffmpeg and ffprobe.
pub fn facts(tools: &Path, file: &Path) -> Result<FileFacts, String> {
    let (size, stamp) = stamp_of(file)?;
    let path = file.to_string_lossy().into_owned();
    let run = |program: &str, before: &str, after: &str| -> Result<env::Captured, String> {
        let mut args = vec![program.to_string()];
        args.extend(before.split_whitespace().map(str::to_string));
        args.push(path.clone());
        args.extend(after.split_whitespace().map(str::to_string));
        env::run_capture(env::toolchain().remotion(tools, &args)?, FFMPEG_TIMEOUT)
    };
    let probe = run(
        "ffprobe",
        "-v error -print_format json -show_format -show_streams",
        "",
    )?;
    if !probe.ok() {
        return Ok(FileFacts {
            size,
            stamp,
            read_errors: Some(env::tail_lines(&probe.stderr, 2)),
            ..Default::default()
        });
    }
    let json: Value = serde_json::from_slice(&probe.stdout)
        .map_err(|e| format!("ffprobe gave no JSON for {path}: {e}"))?;
    let (width, height) = shown_size(&json).unwrap_or((0, 0));
    let duration_secs = media::parse_probe(&json).duration_secs.unwrap_or(0.0);
    let picture_secs = stream(&json, "video")
        .and_then(|v| v.get("duration")?.as_str()?.parse().ok())
        .unwrap_or(duration_secs);
    let mut out = FileFacts {
        size,
        stamp,
        duration_secs,
        picture_secs,
        width,
        height,
        has_audio: stream(&json, "audio").is_some(),
        ..Default::default()
    };
    if width > 0 {
        // Copied, not decoded: it reads every byte in well under a second.
        let read = run(
            "ffmpeg",
            "-hide_banner -nostats -v error -progress pipe:1 -i",
            "-map 0:v:0 -c copy -f null -",
        )?;
        out.read_secs = parse_out_time(&String::from_utf8_lossy(&read.stdout)).unwrap_or(0.0);
        let complaints = env::tail_lines(&read.stderr, 2);
        if !complaints.is_empty() {
            out.read_errors = Some(complaints);
        } else if !read.ok() {
            out.read_errors = Some("ffmpeg couldn't read it to the end".into());
        }
    }
    if out.has_audio && out.read_errors.is_none() {
        let sound = run(
            "ffmpeg",
            "-hide_banner -nostats -i",
            "-vn -af loudnorm=print_format=json -f null -",
        )?;
        if let Some((lufs, peak)) = parse_loudness(&sound.stderr) {
            out.loudness_lufs = Some(lufs);
            out.peak_db = Some(peak);
        }
    }
    if stamp_of(file)?.1 != out.stamp {
        out.read_errors =
            Some("it changed while it was being checked: it may still be rendering".into());
    }
    Ok(out)
}

/// How many pictures are kept; the oldest go.
const KEEP_FRAMES: usize = 60;

/// A picture from near the start (the first frame of a video is often a fade), made once per file.
pub fn frame(tools: &Path, dir: &Path, file: &Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let (_, stamp) = stamp_of(file)?;
    let key = Sha256::digest(format!("{}|{stamp}", file.display()));
    let name: String = key.iter().take(8).map(|b| format!("{b:02x}")).collect();
    let out = dir.join(format!("{name}.jpg"));
    let shown = out.to_string_lossy().into_owned();
    if out.is_file() {
        return Ok(shown);
    }
    fs::create_dir_all(dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    prune(dir);
    let args: Vec<String> = ["ffmpeg", "-v", "error", "-ss", "1", "-i"]
        .iter()
        .map(|s| s.to_string())
        .chain([file.to_string_lossy().into_owned()])
        .chain(
            "-frames:v 1 -vf scale=-2:598 -q:v 4 -y"
                .split(' ')
                .map(str::to_string),
        )
        .chain([shown.clone()])
        .collect();
    let res = env::run_capture(env::toolchain().remotion(tools, &args)?, FFMPEG_TIMEOUT)?;
    if !res.ok() || !out.is_file() {
        return Err(format!(
            "ffmpeg couldn't take a picture of {}: {}",
            file.display(),
            res.tail()
        ));
    }
    Ok(shown)
}

fn prune(dir: &Path) {
    let mut all: Vec<(std::time::SystemTime, PathBuf)> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .collect();
    all.sort();
    for (_, old) in all.iter().take(all.len().saturating_sub(KEEP_FRAMES)) {
        let _ = fs::remove_file(old);
    }
}

type FactsCache = Mutex<HashMap<PathBuf, FileFacts>>;

/// The facts of a file that hasn't changed since they were read.
fn cached_facts(tools: &Path, file: &Path) -> Result<FileFacts, String> {
    static C: OnceLock<FactsCache> = OnceLock::new();
    let cache = || {
        C.get_or_init(Default::default)
            .lock()
            .unwrap_or_else(|e| e.into_inner())
    };
    let stamp = stamp_of(file)?.1;
    let known = cache().get(file).filter(|f| f.stamp == stamp).cloned();
    if let Some(f) = known {
        return Ok(f);
    }
    let f = facts(tools, file)?;
    cache().insert(file.to_path_buf(), f.clone());
    Ok(f)
}

pub fn check(tools: &Path, p: &Package, publish_at_utc: Option<&str>) -> Check {
    let mut issues = text_issues(p, publish_at_utc, (now_ms() / 1000) as i64);
    let mut found = None;
    if p.video_path.trim().is_empty() {
        issues.push(Issue::error("fileMissing", "It has no video file.").with("path", ""));
    } else {
        match cached_facts(tools, Path::new(&p.video_path)) {
            Ok(f) => {
                issues.extend(file_issues(&p.video_path, &f));
                found = Some(f);
            }
            Err(e) => {
                issues.push(Issue::error("fileMissing", e).with("path", p.video_path.as_str()))
            }
        }
    }
    issues.sort_by_key(|i| i.level == Level::Warning);
    Check {
        facts: found,
        issues,
        description: full_description(p),
    }
}
