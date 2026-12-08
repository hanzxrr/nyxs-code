//! The user's library of 3D models, photographed textures and HDR skies for the 3D kit:
//! `~/.nyxs/asset-library`, shared by every project, so a model is fetched once and every later
//! video reuses it. Never inside a project: scenes reach it through `public/library`, a link the
//! runtime makes (`nyxs/lib/assetLibrary.mjs`), and a render notes which assets it used for the
//! credits.
//!
//! Each asset is a folder `items/<id>/` with its files as they came, `asset.json` (what it is,
//! who made it, its licence, the credit line, what was checked) and `LICENSE.txt`. `catalog.json`
//! is only an index of those, written again after every change.
//!
//! Where they come from, in the order the agent looks: the library, then Poly Haven (CC0, fetched
//! here), then Sketchfab (CC BY 4.0 only, fetched with the user's own session in the built-in
//! browser: this module checks the model, hands the agent a script to run on sketchfab.com, and
//! downloads the signed link the script gets back, one model at a time).

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const USER_AGENT: &str = "Nyxs-asset-library/1.0";
/// The most a downloaded model may weigh.
const MAX_DOWNLOAD: u64 = 1 << 30;
/// Between one Sketchfab download and the next: in a row they answer HTTP 429.
const SKETCHFAB_GAP: Duration = Duration::from_secs(20);
/// A Sketchfab import whose script never came back stops blocking the next one after this.
const SKETCHFAB_STALE: Duration = Duration::from_secs(600);

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    #[default]
    Model,
    Texture,
    Hdri,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    /// Fetched, not yet looked at: its logos and origin are unchecked, so no render uses it.
    #[default]
    Pending,
    Ready,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Source {
    pub site: String,
    pub url: String,
    pub uid: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Author {
    pub name: String,
    pub url: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct License {
    /// SPDX: "CC0-1.0", "CC-BY-4.0".
    pub id: String,
    pub url: String,
}

impl License {
    /// Whether a video that shows it must credit its author.
    pub fn needs_credit(&self) -> bool {
        self.id != "CC0-1.0"
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Verdict {
    pub ok: bool,
    pub why: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Logos {
    /// Its textures were looked at for real makes and logos.
    pub seen: bool,
    /// Materials or meshes the kit hides whenever it loads the model: `*Carbadges*`.
    pub hide: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Checks {
    pub license: Verdict,
    pub game_rip: Verdict,
    pub logos: Logos,
}

/// One asset, as `asset.json` keeps it.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Asset {
    /// `<site>.<name>`: `polyhaven.clean_asphalt`, `sketchfab.urban-10`. Scenes and the kit use it.
    pub id: String,
    pub kind: Kind,
    /// In Spanish, as the user would say it.
    pub name: String,
    pub name_en: Option<String>,
    pub tags: Vec<String>,
    /// Its files by role, relative to its folder: `main` for a model, `diff`/`nor`/`rough` for a
    /// texture, `sky` for an HDRI.
    pub files: BTreeMap<String, String>,
    pub bytes: u64,
    pub faces: Option<u64>,
    /// Metres it measures (x, y, z) when known.
    pub size_m: Option<[f64; 3]>,
    pub thumbnail: Option<String>,
    pub source: Source,
    pub author: Author,
    pub license: License,
    /// What goes into a video's description when it shows this asset.
    pub credit: String,
    /// YYYY-MM-DD.
    pub added: String,
    pub checks: Checks,
    pub status: Status,
}

/// The library's folder (`NYXS_ASSET_LIBRARY` in tests and for another place).
pub fn library_dir() -> Result<PathBuf, String> {
    if let Some(dir) = std::env::var_os("NYXS_ASSET_LIBRARY") {
        return Ok(PathBuf::from(dir));
    }
    Ok(crate::project_paths::home_dir()
        .ok_or("No home folder.")?
        .join(".nyxs")
        .join("asset-library"))
}

/// Where the assets' folders are: what `public/library` points at.
pub fn items_dir(dir: &Path) -> PathBuf {
    dir.join("items")
}

fn lock() -> std::sync::MutexGuard<'static, ()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// `site.name`, lower case: letters, digits, `-`, `_` and dots between, never `..`.
pub fn valid_id(id: &str) -> bool {
    let Some((site, name)) = id.split_once('.') else {
        return false;
    };
    let ok = |s: &str| {
        !s.is_empty()
            && s.chars().all(|c| {
                c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '-' | '_' | '.')
            })
    };
    ok(site) && !site.contains('.') && ok(name) && !name.contains("..") && !name.starts_with('.')
}

/// A name as an id's second half: `Urban '10 - Low poly model` → `urban-10-low-poly-model`.
pub fn slug(name: &str) -> String {
    let mut out = String::new();
    for c in fold(name).chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    let out = out.trim_end_matches('-');
    out.chars()
        .take(60)
        .collect::<String>()
        .trim_end_matches('-')
        .to_string()
}

/// Lower case without accents, for matching Spanish words whatever way they were typed.
fn fold(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            'ç' => 'c',
            c => c,
        })
        .collect()
}

fn asset_file(dir: &Path, id: &str) -> PathBuf {
    items_dir(dir).join(id).join("asset.json")
}

/// One asset (None when there is no such folder). A file that doesn't parse is an error, never
/// read as missing: the next write would replace it.
pub fn read(dir: &Path, id: &str) -> Result<Option<Asset>, String> {
    if !valid_id(id) {
        return Err(format!("\"{id}\" is not an asset id (site.name)."));
    }
    let file = asset_file(dir, id);
    match fs::read(&file) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|e| format!("Couldn't read {}: {e}", file.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Couldn't read {}: {e}", file.display())),
    }
}

/// Every asset, sorted by id, and the folders that couldn't be read.
pub fn all(dir: &Path) -> (Vec<Asset>, Vec<String>) {
    let mut out = Vec::new();
    let mut problems = Vec::new();
    let Ok(entries) = fs::read_dir(items_dir(dir)) else {
        return (out, problems);
    };
    for entry in entries.flatten() {
        let id = entry.file_name().to_string_lossy().into_owned();
        if !valid_id(&id) {
            continue;
        }
        match read(dir, &id) {
            Ok(Some(a)) => out.push(a),
            Ok(None) => {}
            Err(e) => problems.push(e),
        }
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    (out, problems)
}

/// Writes an asset's `asset.json` and the catalog after it.
pub fn write(dir: &Path, asset: &Asset) -> Result<(), String> {
    if !valid_id(&asset.id) {
        return Err(format!("\"{}\" is not an asset id (site.name).", asset.id));
    }
    let file = asset_file(dir, &asset.id);
    fs::create_dir_all(file.parent().unwrap_or(dir)).map_err(|e| e.to_string())?;
    let text = serde_json::to_vec_pretty(asset).map_err(|e| e.to_string())?;
    crate::agent::text_io::write_atomic(&file, &text)
        .map_err(|e| format!("Couldn't write {}: {e}", file.display()))?;
    write_catalog(dir)
}

fn write_catalog(dir: &Path) -> Result<(), String> {
    let (assets, _) = all(dir);
    let file = dir.join("catalog.json");
    let text =
        serde_json::to_vec_pretty(&json!({ "assets": assets })).map_err(|e| e.to_string())?;
    crate::agent::text_io::write_atomic(&file, &text)
        .map_err(|e| format!("Couldn't write {}: {e}", file.display()))
}

/// Bytes of every file under a folder.
fn folder_bytes(dir: &Path) -> u64 {
    walkdir::WalkDir::new(dir)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| e.metadata().ok())
        .map(|m| m.len())
        .sum()
}

fn today() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64);
    let days = secs.div_euclid(86_400);
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

// ------------------------------------------------------------------------------------------ search

/// How well an asset answers the words: a whole tag counts most, then a word of its names, then a
/// piece of any. Every word has to match somewhere.
fn score(asset: &Asset, words: &[String]) -> u32 {
    let names = fold(&format!(
        "{} {} {}",
        asset.name,
        asset.name_en.as_deref().unwrap_or(""),
        asset.id
    ));
    let name_words: Vec<&str> = names.split(|c: char| !c.is_alphanumeric()).collect();
    let tags: Vec<String> = asset.tags.iter().map(|t| fold(t)).collect();
    let mut total = 0;
    for w in words {
        let s = if tags.iter().any(|t| t == w) {
            3
        } else if name_words.contains(&w.as_str()) {
            2
        } else if names.contains(w.as_str()) || tags.iter().any(|t| t.contains(w.as_str())) {
            1
        } else {
            return 0;
        };
        total += s;
    }
    total
}

fn words_of(query: &str) -> Vec<String> {
    fold(query)
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() > 1)
        .map(str::to_string)
        .collect()
}

/// The assets that answer a query (all without one), best first.
pub fn search(assets: &[Asset], query: &str, kind: Option<Kind>, limit: usize) -> Vec<Asset> {
    let words = words_of(query);
    let mut hits: Vec<(u32, &Asset)> = assets
        .iter()
        .filter(|a| kind.is_none_or(|k| a.kind == k))
        .map(|a| {
            (
                if words.is_empty() {
                    1
                } else {
                    score(a, &words)
                },
                a,
            )
        })
        .filter(|(s, _)| *s > 0)
        .collect();
    hits.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.id.cmp(&b.1.id)));
    hits.into_iter()
        .take(limit)
        .map(|(_, a)| a.clone())
        .collect()
}

/// How a scene uses it.
pub fn usage(asset: &Asset) -> String {
    let f = |role: &str| asset.files.get(role).cloned().unwrap_or_default();
    match asset.kind {
        Kind::Model => format!(
            "<Model src={{asset(\"{}\", \"{}\")}} />",
            asset.id,
            f("main")
        ),
        Kind::Texture => format!(
            "maps={{{{ color: asset(\"{id}\", \"{}\"), normal: asset(\"{id}\", \"{}\"), rough: asset(\"{id}\", \"{}\") }}}}",
            f("diff"),
            f("nor"),
            f("rough"),
            id = asset.id
        ),
        Kind::Hdri => format!(
            "<Environment src={{asset(\"{}\", \"{}\")}} background />",
            asset.id,
            f("sky")
        ),
    }
}

fn line(asset: &Asset) -> Value {
    json!({
        "id": asset.id,
        "kind": asset.kind,
        "name": asset.name,
        "tags": asset.tags,
        "status": asset.status,
        "license": asset.license.id,
        "credit": asset.license.needs_credit().then(|| asset.credit.clone()),
        "use": usage(asset),
        "thumbnail": asset.thumbnail,
    })
}

// ------------------------------------------------------------------------------------- the checks

/// Words that give away a model taken from a game, or made from one.
const GAME_WORDS: &[&str] = &[
    "rip",
    "ripped",
    "extracted",
    "game rip",
    "from the game",
    "xnalara",
    "xps",
    "mmd",
    "sfm",
    "source filmmaker",
    "gmod",
    "garry's mod",
    "gta",
    "grand theft auto",
    "call of duty",
    "fortnite",
    "minecraft",
    "roblox",
    "overwatch",
    "zelda",
    "pokemon",
    "halo",
    "resident evil",
    "red dead",
    "cyberpunk 2077",
    "need for speed",
    "forza",
    "gran turismo",
    "assetto",
    "wreckfest",
    "flatout",
    "beamng",
    "mario",
    "sonic",
    "genshin",
    "skyrim",
    "fallout",
    "the last of us",
    "half-life",
    "counter-strike",
    "valorant",
    "league of legends",
    "world of warcraft",
    "apex legends",
    "pubg",
    "battlefield",
    "far cry",
    "assassin's creed",
    "dark souls",
    "elden ring",
    "monster hunter",
    "final fantasy",
    "kingdom hearts",
    "tekken",
    "mortal kombat",
    "street fighter",
    "animal crossing",
    "the sims",
];

/// Real makes: a model named after one copies its shape, logo or not.
const BRAND_WORDS: &[&str] = &[
    "bmw",
    "mercedes",
    "audi",
    "porsche",
    "ferrari",
    "lamborghini",
    "maserati",
    "bugatti",
    "toyota",
    "lexus",
    "ford",
    "chevrolet",
    "chevy",
    "cadillac",
    "dodge",
    "jeep",
    "ram",
    "volkswagen",
    "vw",
    "nissan",
    "datsun",
    "honda",
    "tesla",
    "land rover",
    "range rover",
    "hyundai",
    "kia",
    "mazda",
    "subaru",
    "volvo",
    "fiat",
    "alfa romeo",
    "renault",
    "peugeot",
    "citroen",
    "seat",
    "skoda",
    "dacia",
    "suzuki",
    "mitsubishi",
    "jaguar",
    "aston martin",
    "rolls royce",
    "bentley",
    "mclaren",
    "mini cooper",
    "harley",
    "ducati",
    "yamaha",
    "kawasaki",
    "nike",
    "adidas",
    "coca-cola",
    "pepsi",
    "mcdonald",
    "apple iphone",
    "samsung",
    "lego",
    "disney",
    "marvel",
];

fn has_word(text: &str, word: &str) -> bool {
    let text = fold(text);
    let mut from = 0;
    while let Some(at) = text[from..].find(word) {
        let start = from + at;
        let end = start + word.len();
        let before = text[..start].chars().next_back();
        let after = text[end..].chars().next();
        let edge = |c: Option<char>| c.is_none_or(|c| !c.is_alphanumeric());
        if edge(before) && edge(after) {
            return true;
        }
        from = end;
    }
    false
}

/// What a model's page says about it: the game words found (a model to leave), the real makes
/// named (to leave too: the shape gives the make away), and a page with nothing but animations.
pub fn page_signals(
    name: &str,
    description: &str,
    tags: &[String],
    animations: u64,
) -> (Verdict, Vec<String>) {
    let text = format!("{name}\n{description}\n{}", tags.join(" "));
    let games: Vec<&str> = GAME_WORDS
        .iter()
        .copied()
        .filter(|w| has_word(&text, w))
        .collect();
    let brands: Vec<String> = BRAND_WORDS
        .iter()
        .copied()
        .filter(|w| has_word(&format!("{name} {}", tags.join(" ")), w))
        .map(str::to_string)
        .collect();
    let mut why = Vec::new();
    if !games.is_empty() {
        why.push(format!("game words: {}", games.join(", ")));
    }
    if description.trim().chars().count() < 20 && animations >= 10 {
        why.push(format!(
            "no description and {animations} animations, like a character taken from a game"
        ));
    }
    let ok = why.is_empty();
    (
        Verdict {
            ok,
            why: if ok {
                "no sign of a game".into()
            } else {
                why.join("; ")
            },
        },
        brands,
    )
}

// ---------------------------------------------------------------------------------------- the web

fn client(timeout: Duration) -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(timeout)
        .build()
        .map_err(|e| e.to_string())
}

fn get_json(url: &str) -> Result<Value, String> {
    let r = client(Duration::from_secs(30))?
        .get(url)
        .send()
        .map_err(|e| format!("{url}: {e}"))?;
    if !r.status().is_success() {
        return Err(format!("{url} answered {}", r.status()));
    }
    let bytes = r.bytes().map_err(|e| format!("{url}: {e}"))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("{url}: {e}"))
}

/// Saves a URL into a file, no bigger than `MAX_DOWNLOAD`.
fn download(url: &str, to: &Path) -> Result<u64, String> {
    let mut r = client(Duration::from_secs(900))?
        .get(url)
        .send()
        .map_err(|e| format!("Download failed: {e}"))?;
    if !r.status().is_success() {
        return Err(format!("The download answered {}", r.status()));
    }
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let mut file =
        fs::File::create(to).map_err(|e| format!("Couldn't write {}: {e}", to.display()))?;
    let mut limited = (&mut r).take(MAX_DOWNLOAD + 1);
    let n = std::io::copy(&mut limited, &mut file).map_err(|e| format!("Download failed: {e}"))?;
    if n > MAX_DOWNLOAD {
        drop(file);
        let _ = fs::remove_file(to);
        return Err("The model is bigger than 1 GB.".into());
    }
    Ok(n)
}

fn str_of<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or("")
}

/// Poly Haven's list of one type, kept for the session: it changes a few times a week.
fn polyhaven_list(kind: Option<Kind>) -> Result<Value, String> {
    static CACHE: OnceLock<Mutex<HashMap<String, Value>>> = OnceLock::new();
    let t = match kind {
        Some(Kind::Model) => "models",
        Some(Kind::Texture) => "textures",
        Some(Kind::Hdri) => "hdris",
        None => "all",
    };
    let cache = CACHE.get_or_init(Default::default);
    if let Some(v) = cache.lock().unwrap_or_else(|e| e.into_inner()).get(t) {
        return Ok(v.clone());
    }
    let v = get_json(&format!("https://api.polyhaven.com/assets?t={t}"))?;
    cache
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(t.into(), v.clone());
    Ok(v)
}

fn polyhaven_kind(v: &Value) -> Kind {
    match v.get("type").and_then(Value::as_u64) {
        Some(0) => Kind::Hdri,
        Some(1) => Kind::Texture,
        _ => Kind::Model,
    }
}

/// Poly Haven's assets that answer the words, as candidates (nothing is fetched).
pub fn polyhaven_search(
    query: &str,
    kind: Option<Kind>,
    have: &[Asset],
    limit: usize,
) -> Result<Vec<Value>, String> {
    let list = polyhaven_list(kind)?;
    let words = words_of(query);
    let mut hits: Vec<(u32, Value)> = list
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(key, v)| {
            let tags: Vec<String> = ["tags", "categories"]
                .iter()
                .flat_map(|k| v.get(*k).and_then(Value::as_array).cloned().unwrap_or_default())
                .filter_map(|t| t.as_str().map(str::to_string))
                .collect();
            let probe = Asset {
                id: format!("polyhaven.{key}"),
                name: str_of(v, "name").into(),
                tags: tags.clone(),
                ..Default::default()
            };
            let s = if words.is_empty() { 1 } else { score(&probe, &words) };
            (s > 0).then(|| {
                let id = format!("polyhaven.{key}");
                let authors: Vec<&String> = v
                    .get("authors")
                    .and_then(Value::as_object)
                    .map(|o| o.keys().collect())
                    .unwrap_or_default();
                (
                    s,
                    json!({
                        "site": "polyhaven",
                        "ref": key,
                        "id": id,
                        "kind": polyhaven_kind(v),
                        "name": str_of(v, "name"),
                        "authors": authors,
                        "tags": tags,
                        "license": "CC0-1.0",
                        "thumbnail": format!("https://cdn.polyhaven.com/asset_img/thumbs/{key}.png?width=256"),
                        "url": format!("https://polyhaven.com/a/{key}"),
                        "inLibrary": have.iter().any(|a| a.id == id),
                    }),
                )
            })
        })
        .collect();
    hits.sort_by_key(|h| std::cmp::Reverse(h.0));
    Ok(hits.into_iter().take(limit).map(|(_, v)| v).collect())
}

/// What the agent is told about a Sketchfab model: its licence, size and the page's signals.
fn sketchfab_candidate(m: &Value, have: &[Asset]) -> Value {
    let name = str_of(m, "name");
    let description = str_of(m, "description");
    let tags: Vec<String> = m
        .get("tags")
        .and_then(Value::as_array)
        .map(|a| a.iter().map(|t| str_of(t, "name").to_string()).collect())
        .unwrap_or_default();
    let animations = m.get("animationCount").and_then(Value::as_u64).unwrap_or(0);
    let (verdict, brands) = page_signals(name, description, &tags, animations);
    let uid = str_of(m, "uid");
    let thumb = m
        .pointer("/thumbnails/images")
        .and_then(Value::as_array)
        .and_then(|imgs| {
            imgs.iter()
                .filter(|i| i.get("width").and_then(Value::as_u64).unwrap_or(0) <= 640)
                .max_by_key(|i| i.get("width").and_then(Value::as_u64).unwrap_or(0))
        })
        .map(|i| str_of(i, "url").to_string());
    let id = format!("sketchfab.{}", slug(name));
    json!({
        "site": "sketchfab",
        "ref": uid,
        "id": id,
        "kind": "model",
        "name": name,
        "authors": [str_of(m.get("user").unwrap_or(&Value::Null), "displayName")],
        "author": str_of(m.get("user").unwrap_or(&Value::Null), "username"),
        "tags": tags,
        "license": str_of(m.get("license").unwrap_or(&Value::Null), "label"),
        "faces": m.get("faceCount"),
        "animations": animations,
        "thumbnail": thumb,
        "url": str_of(m, "viewerUrl"),
        "gameRip": verdict,
        "realBrands": brands,
        "inLibrary": have.iter().any(|a| a.source.uid.as_deref() == Some(uid)),
    })
}

/// Sketchfab's CC BY 4.0 licence: its page gives the slug, its search only the uid and label.
const SKETCHFAB_CC_BY: &str = "322a749bcfa841b29dff1e8a1bb74b0b";

fn is_cc_by(m: &Value) -> bool {
    let l = m.get("license").unwrap_or(&Value::Null);
    str_of(l, "slug") == "by"
        || str_of(l, "uid") == SKETCHFAB_CC_BY
        || str_of(l, "label") == "CC Attribution"
}

/// Sketchfab's downloadable CC BY models that answer the words (nothing is fetched). Their API
/// filters by licence; anything that isn't CC BY 4.0 is dropped again here.
pub fn sketchfab_search(query: &str, have: &[Asset], limit: usize) -> Result<Vec<Value>, String> {
    let url = reqwest::Url::parse_with_params(
        "https://api.sketchfab.com/v3/search",
        &[
            ("type", "models"),
            ("downloadable", "true"),
            ("license", "by"),
            ("count", "24"),
            ("q", query),
        ],
    )
    .map_err(|e| e.to_string())?;
    let v = get_json(url.as_str())?;
    Ok(v.get("results")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|m| is_cc_by(m))
        .map(|m| sketchfab_candidate(m, have))
        .take(limit)
        .collect())
}

// ---------------------------------------------------------------------------------------- imports

/// Fetches a Poly Haven asset whole (a model's glTF with its textures, a texture's three maps at
/// 2k, an HDRI at 2k) and keeps it. Models wait for a look at their textures; textures and skies
/// are ready.
pub fn polyhaven_import(dir: &Path, key: &str) -> Result<Asset, String> {
    let id = format!("polyhaven.{key}");
    if !valid_id(&id) {
        return Err(format!("\"{key}\" is not a Poly Haven asset."));
    }
    if let Some(a) = read(dir, &id)? {
        return Ok(a);
    }
    let info = get_json(&format!("https://api.polyhaven.com/info/{key}"))?;
    let files = get_json(&format!("https://api.polyhaven.com/files/{key}"))?;
    let kind = polyhaven_kind(&info);
    let folder = items_dir(dir).join(&id);
    let part = items_dir(dir).join(format!(".{id}.part"));
    let _ = fs::remove_dir_all(&part);
    let res = |set: &Value| -> Option<Value> {
        ["2k", "1k", "4k"].iter().find_map(|r| set.get(*r).cloned())
    };
    let mut roles = BTreeMap::new();
    let fetched = (|| -> Result<(), String> {
        match kind {
            Kind::Model => {
                let g = files
                    .get("gltf")
                    .and_then(res)
                    .and_then(|r| r.get("gltf").cloned())
                    .ok_or("Poly Haven has no glTF of it.")?;
                download(str_of(&g, "url"), &part.join(format!("{key}.gltf")))?;
                for (rel, inc) in g
                    .get("include")
                    .and_then(Value::as_object)
                    .into_iter()
                    .flatten()
                {
                    let rel_path = Path::new(rel);
                    if rel_path
                        .components()
                        .any(|c| !matches!(c, std::path::Component::Normal(_)))
                    {
                        return Err(format!("A file of it has a strange path: {rel}"));
                    }
                    download(str_of(inc, "url"), &part.join(rel_path))?;
                }
                roles.insert("main".into(), format!("{key}.gltf"));
            }
            Kind::Texture => {
                for (role, from) in [("diff", "Diffuse"), ("nor", "nor_gl"), ("rough", "Rough")] {
                    let Some(set) = files.get(from).and_then(res) else {
                        continue;
                    };
                    let url = set
                        .pointer("/jpg/url")
                        .and_then(Value::as_str)
                        .ok_or("No JPG of it.")?;
                    download(url, &part.join(format!("{role}.jpg")))?;
                    roles.insert(role.into(), format!("{role}.jpg"));
                }
                if !roles.contains_key("diff") {
                    return Err("Poly Haven has no colour map of it.".into());
                }
            }
            Kind::Hdri => {
                let url = files
                    .get("hdri")
                    .and_then(res)
                    .and_then(|r| {
                        r.pointer("/hdr/url")
                            .and_then(Value::as_str)
                            .map(str::to_string)
                    })
                    .ok_or("Poly Haven has no HDR of it.")?;
                download(&url, &part.join("sky.hdr"))?;
                roles.insert("sky".into(), "sky.hdr".into());
            }
        }
        Ok(())
    })();
    if let Err(e) = fetched {
        let _ = fs::remove_dir_all(&part);
        return Err(e);
    }
    let authors: Vec<String> = info
        .get("authors")
        .and_then(Value::as_object)
        .map(|o| o.keys().cloned().collect())
        .unwrap_or_default();
    let name = str_of(&info, "name").to_string();
    let tags: Vec<String> = ["tags", "categories"]
        .iter()
        .flat_map(|k| {
            info.get(*k)
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default()
        })
        .filter_map(|t| t.as_str().map(str::to_string))
        .collect();
    let license = License {
        id: "CC0-1.0".into(),
        url: "https://creativecommons.org/publicdomain/zero/1.0/".into(),
    };
    let credit = format!("{name}, de {} (Poly Haven), CC0", authors.join(", "));
    fs::write(
        part.join("LICENSE.txt"),
        format!("{name} | autores: {} | licencia: CC0 1.0 (Poly Haven, https://polyhaven.com/a/{key})\n", authors.join(", ")),
    )
    .map_err(|e| e.to_string())?;
    let _ = fs::remove_dir_all(&folder);
    fs::rename(&part, &folder)
        .map_err(|e| format!("Couldn't keep it in {}: {e}", folder.display()))?;
    let model = kind == Kind::Model;
    let asset = Asset {
        id,
        kind,
        name: name.clone(),
        name_en: Some(name),
        tags,
        files: roles,
        bytes: folder_bytes(&folder),
        thumbnail: Some(format!(
            "https://cdn.polyhaven.com/asset_img/thumbs/{key}.png?width=256"
        )),
        source: Source {
            site: "polyhaven".into(),
            url: format!("https://polyhaven.com/a/{key}"),
            uid: Some(key.into()),
        },
        author: Author {
            name: authors.join(", "),
            url: None,
        },
        license,
        credit,
        added: today(),
        checks: Checks {
            license: Verdict {
                ok: true,
                why: "CC0 (Poly Haven)".into(),
            },
            game_rip: Verdict {
                ok: true,
                why: "Poly Haven publishes only its own scans and models".into(),
            },
            logos: Logos {
                seen: !model,
                hide: vec![],
            },
        },
        status: if model {
            Status::Pending
        } else {
            Status::Ready
        },
        ..Default::default()
    };
    let _guard = lock();
    write(dir, &asset)?;
    Ok(asset)
}

struct SketchfabGate {
    pending: Option<(String, Instant)>,
    last_done: Option<Instant>,
}

fn sketchfab_gate() -> std::sync::MutexGuard<'static, SketchfabGate> {
    static GATE: OnceLock<Mutex<SketchfabGate>> = OnceLock::new();
    GATE.get_or_init(|| {
        Mutex::new(SketchfabGate {
            pending: None,
            last_done: None,
        })
    })
    .lock()
    .unwrap_or_else(|e| e.into_inner())
}

/// The script the agent runs with `eval` on a sketchfab.com page of the built-in browser: with the
/// user's session it asks for the model's glTF archive and returns the signed link to it (or says
/// the session is gone). One `fetch` after the other, no navigation.
pub fn sketchfab_script(uid: &str) -> String {
    format!(
        r#"(async () => {{
  const a = await fetch("/i/models/{uid}/download", {{ credentials: "include" }});
  if (a.status === 401 || a.status === 403) return JSON.stringify({{ login: true, status: a.status }});
  if (!a.ok) return JSON.stringify({{ status: a.status }});
  const j = await a.json();
  const g = (j.latest && j.latest.gltf && j.latest.gltf[0]) || j.gltf;
  if (!g || !g.url) return JSON.stringify({{ noGltf: true, keys: Object.keys(j) }});
  const b = await fetch(g.url, {{ credentials: "include" }});
  if (b.status === 401 || b.status === 403) return JSON.stringify({{ login: true, status: b.status }});
  if (!b.ok) return JSON.stringify({{ status: b.status }});
  return await b.text();
}})()"#
    )
}

/// The signed link inside whatever the script returned: a JSON with it, or the link itself.
pub fn signed_link(answer: &str) -> Option<String> {
    let trimmed = answer.trim().trim_matches('"');
    if trimmed.starts_with("https://") && !trimmed.contains(char::is_whitespace) {
        return Some(trimmed.to_string());
    }
    let v: Value = serde_json::from_str(answer.trim()).ok()?;
    fn find(v: &Value) -> Option<String> {
        match v {
            Value::String(s) if s.starts_with("https://") => Some(s.clone()),
            Value::Object(o) => ["url", "gltf", "link"]
                .iter()
                .find_map(|k| o.get(*k).and_then(find))
                .or_else(|| o.values().find_map(find)),
            Value::Array(a) => a.iter().find_map(find),
            _ => None,
        }
    }
    find(&v)
}

/// Step one of a Sketchfab import: the model's page is checked again (CC BY 4.0, downloadable, no
/// sign of a game, no real make in its name) and the agent gets the script for the browser. Only
/// one at a time, and not too soon after the last.
pub fn sketchfab_prepare(uid: &str, have: &[Asset]) -> Result<Value, String> {
    if uid.is_empty() || !uid.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(format!("\"{uid}\" is not a Sketchfab model id."));
    }
    if let Some(a) = have.iter().find(|a| a.source.uid.as_deref() == Some(uid)) {
        return Ok(json!({ "inLibrary": line(a) }));
    }
    {
        let gate = sketchfab_gate();
        if let Some((other, since)) = &gate.pending {
            if other != uid && since.elapsed() < SKETCHFAB_STALE {
                return Err(format!(
                    "The import of {other} isn't finished: give it its link first (asset_import with uid and answer)."
                ));
            }
        }
        if let Some(done) = gate.last_done {
            let wait = SKETCHFAB_GAP.saturating_sub(done.elapsed());
            if !wait.is_zero() {
                return Err(format!(
                    "Sketchfab refuses downloads in a row: wait {} s and ask again.",
                    wait.as_secs() + 1
                ));
            }
        }
    }
    let m = get_json(&format!("https://api.sketchfab.com/v3/models/{uid}"))?;
    let c = sketchfab_candidate(&m, have);
    if !is_cc_by(&m) {
        return Err(format!(
            "Its licence is {}: only CC BY 4.0 (and CC0) are taken.",
            str_of(m.get("license").unwrap_or(&Value::Null), "label")
        ));
    }
    if m.get("isDownloadable").and_then(Value::as_bool) != Some(true) {
        return Err("Its author doesn't let it be downloaded.".into());
    }
    let verdict: Verdict = serde_json::from_value(c["gameRip"].clone()).unwrap_or_default();
    if !verdict.ok {
        return Err(format!(
            "Left out, it looks taken from a game: {}.",
            verdict.why
        ));
    }
    if c["realBrands"].as_array().is_some_and(|b| !b.is_empty()) {
        return Err(format!(
            "Left out, it is named after a real make ({}): its shape gives the make away.",
            c["realBrands"]
        ));
    }
    sketchfab_gate().pending = Some((uid.to_string(), Instant::now()));
    Ok(json!({ "candidate": c, "script": sketchfab_script(uid) }))
}

/// Unpacks an archive into a folder, refusing any entry that would land outside it.
pub fn unzip(archive: &Path, into: &Path) -> Result<(), String> {
    let file = fs::File::open(archive).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(file).map_err(|e| format!("Not a ZIP archive: {e}"))?;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel) = entry.enclosed_name() else {
            return Err(format!(
                "The archive has a path outside it: {}",
                entry.name()
            ));
        };
        let to = into.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&to).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut out =
            fs::File::create(&to).map_err(|e| format!("Couldn't write {}: {e}", to.display()))?;
        std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The model's main file in an unpacked archive: `scene.gltf`, else the first glTF or GLB found.
fn main_model(folder: &Path) -> Option<String> {
    if folder.join("scene.gltf").is_file() {
        return Some("scene.gltf".into());
    }
    walkdir::WalkDir::new(folder)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file())
        .find(|e| {
            e.path()
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("gltf") || x.eq_ignore_ascii_case("glb"))
        })
        .and_then(|e| {
            e.path()
                .strip_prefix(folder)
                .ok()
                .map(|p| p.to_string_lossy().replace('\\', "/"))
        })
}

/// Step two: downloads the archive behind the signed link (no cookies), unpacks it and keeps the
/// model waiting for its look.
pub fn sketchfab_import(dir: &Path, uid: &str, answer: &str) -> Result<Asset, String> {
    if serde_json::from_str::<Value>(answer.trim())
        .ok()
        .is_some_and(|v| v.get("login").and_then(Value::as_bool) == Some(true))
    {
        sketchfab_gate().pending = None;
        return Err("The user's Sketchfab session is gone: ask them to sign in again in the built-in browser, then start over.".into());
    }
    let link = signed_link(answer).ok_or_else(|| {
        sketchfab_gate().pending = None;
        format!(
            "No download link in the script's answer: {}",
            answer.chars().take(300).collect::<String>()
        )
    })?;
    {
        let gate = sketchfab_gate();
        if gate.pending.as_ref().map(|(u, _)| u.as_str()) != Some(uid) {
            return Err(format!(
                "Prepare {uid} first (asset_import with only its uid)."
            ));
        }
    }
    let m = get_json(&format!("https://api.sketchfab.com/v3/models/{uid}"));
    let result = (|| -> Result<Asset, String> {
        let m = m?;
        let name = str_of(&m, "name").to_string();
        let user = m.get("user").cloned().unwrap_or(Value::Null);
        let mut id = format!("sketchfab.{}", slug(&name));
        if read(dir, &id)?.is_some() {
            id = format!("{id}-{}", uid[..uid.len().min(6)].to_lowercase());
        }
        let part = items_dir(dir).join(format!(".{id}.part"));
        let _ = fs::remove_dir_all(&part);
        fs::create_dir_all(&part).map_err(|e| e.to_string())?;
        let zip = part.join(".download.zip");
        let fetched = download(&link, &zip).and_then(|_| unzip(&zip, &part));
        let _ = fs::remove_file(&zip);
        if let Err(e) = fetched {
            let _ = fs::remove_dir_all(&part);
            return Err(e);
        }
        let Some(main) = main_model(&part) else {
            let _ = fs::remove_dir_all(&part);
            return Err("The archive has no glTF or GLB model.".into());
        };
        let has_license = fs::read_dir(&part)
            .into_iter()
            .flatten()
            .flatten()
            .any(|e| {
                e.file_name()
                    .to_string_lossy()
                    .eq_ignore_ascii_case("license.txt")
            });
        let author = str_of(&user, "displayName").to_string();
        let credit = format!("{name}, de {author} (Sketchfab), CC BY 4.0");
        if !has_license {
            fs::write(
                part.join("LICENSE.txt"),
                format!(
                    "{credit}\n{}\nhttp://creativecommons.org/licenses/by/4.0/\n",
                    str_of(&m, "viewerUrl")
                ),
            )
            .map_err(|e| e.to_string())?;
        }
        let folder = items_dir(dir).join(&id);
        let _ = fs::remove_dir_all(&folder);
        fs::rename(&part, &folder)
            .map_err(|e| format!("Couldn't keep it in {}: {e}", folder.display()))?;
        let c = sketchfab_candidate(&m, &[]);
        let tags: Vec<String> = serde_json::from_value(c["tags"].clone()).unwrap_or_default();
        let asset = Asset {
            id,
            kind: Kind::Model,
            name: name.clone(),
            name_en: Some(name),
            tags,
            files: BTreeMap::from([("main".to_string(), main)]),
            bytes: folder_bytes(&folder),
            faces: m.get("faceCount").and_then(Value::as_u64),
            thumbnail: c["thumbnail"].as_str().map(str::to_string),
            source: Source {
                site: "sketchfab".into(),
                url: str_of(&m, "viewerUrl").into(),
                uid: Some(uid.into()),
            },
            author: Author {
                name: author,
                url: Some(str_of(&user, "profileUrl").to_string()).filter(|u| !u.is_empty()),
            },
            license: License {
                id: "CC-BY-4.0".into(),
                url: "http://creativecommons.org/licenses/by/4.0/".into(),
            },
            credit,
            added: today(),
            checks: Checks {
                license: Verdict {
                    ok: true,
                    why: "CC BY 4.0 (Sketchfab)".into(),
                },
                game_rip: serde_json::from_value(c["gameRip"].clone()).unwrap_or_default(),
                logos: Logos::default(),
            },
            status: Status::Pending,
            ..Default::default()
        };
        let _guard = lock();
        write(dir, &asset)?;
        Ok(asset)
    })();
    let mut gate = sketchfab_gate();
    gate.pending = None;
    gate.last_done = Some(Instant::now());
    result
}

// ------------------------------------------------------------------------------ projects using it

/// The library assets a project uses: those its renders noted (`*.assets.json` under the project)
/// and those its scenes name (`asset("id", …)`). Pieces of the kit that load an asset by
/// themselves show up only through a render.
pub fn used_by_project(project: &Path) -> Vec<String> {
    let mut ids = std::collections::BTreeSet::new();
    for entry in walkdir::WalkDir::new(project)
        .max_depth(4)
        .into_iter()
        .filter_entry(|e| {
            let n = e.file_name().to_string_lossy();
            !matches!(n.as_ref(), "node_modules" | "media" | ".nyxs")
        })
        .flatten()
        .filter(|e| e.file_type().is_file())
    {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Ok(text) = fs::read_to_string(entry.path()) else {
            continue;
        };
        if name.ends_with(".assets.json") {
            if let Ok(v) = serde_json::from_str::<Value>(&text) {
                for a in v
                    .get("assets")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                {
                    ids.insert(str_of(a, "id").to_string());
                }
            }
        } else if name.ends_with(".tsx") || name.ends_with(".ts") {
            let mut rest = text.as_str();
            while let Some(at) = rest.find("asset(") {
                rest = &rest[at + "asset(".len()..];
                let quoted = rest.trim_start();
                if let Some(q) = quoted
                    .chars()
                    .next()
                    .filter(|c| matches!(c, '"' | '\'' | '`'))
                {
                    if let Some(end) = quoted[1..].find(q) {
                        ids.insert(quoted[1..1 + end].to_string());
                    }
                }
            }
        }
    }
    ids.into_iter().filter(|id| valid_id(id)).collect()
}

/// Copies the assets a project uses into `public/library` of a standalone copy of it, so it renders
/// on a computer without this library. Returns the ids it couldn't find.
pub fn copy_for_project(dir: &Path, project: &Path, public: &Path) -> Result<Vec<String>, String> {
    let mut missing = Vec::new();
    for id in used_by_project(project) {
        let from = items_dir(dir).join(&id);
        if from.join("asset.json").is_file() {
            copy_tree(&from, &public.join("library").join(&id))?;
        } else {
            missing.push(id);
        }
    }
    Ok(missing)
}

// ---------------------------------------------------------------------------------- the library

/// After a look at its textures and page: what to hide, whether it came from a game, and its
/// Spanish name and tags. Ready only when its licence and origin are clear.
pub fn review(dir: &Path, id: &str, request: &Value) -> Result<Asset, String> {
    let _guard = lock();
    let mut a = read(dir, id)?.ok_or_else(|| format!("No asset {id} in the library."))?;
    if let Some(hide) = request.get("hide").and_then(Value::as_array) {
        a.checks.logos.hide = hide
            .iter()
            .filter_map(|h| h.as_str().map(str::to_string))
            .collect();
    }
    a.checks.logos.seen = true;
    if let Some(ok) = request.get("game_rip_ok").and_then(Value::as_bool) {
        a.checks.game_rip = Verdict {
            ok,
            why: request
                .get("why")
                .and_then(Value::as_str)
                .unwrap_or(if ok {
                    "looked at: no sign of a game"
                } else {
                    "looked at: taken from a game"
                })
                .into(),
        };
    }
    if let Some(name) = request
        .get("name")
        .and_then(Value::as_str)
        .filter(|n| !n.trim().is_empty())
    {
        a.name = name.trim().into();
    }
    if let Some(tags) = request.get("tags").and_then(Value::as_array) {
        for t in tags.iter().filter_map(Value::as_str) {
            if !a.tags.iter().any(|x| fold(x) == fold(t)) {
                a.tags.push(t.into());
            }
        }
    }
    a.status = if a.checks.license.ok && a.checks.game_rip.ok {
        Status::Ready
    } else {
        Status::Pending
    };
    write(dir, &a)?;
    Ok(a)
}

/// Takes an asset out, files and all.
pub fn remove(dir: &Path, id: &str) -> Result<(), String> {
    let _guard = lock();
    if read(dir, id)?.is_none() {
        return Err(format!("No asset {id} in the library."));
    }
    fs::remove_dir_all(items_dir(dir).join(id)).map_err(|e| e.to_string())?;
    write_catalog(dir)
}

fn copy_tree(from: &Path, to: &Path) -> Result<(), String> {
    for entry in walkdir::WalkDir::new(from).into_iter().flatten() {
        let rel = entry.path().strip_prefix(from).map_err(|e| e.to_string())?;
        let dest = to.join(rel);
        if entry.file_type().is_dir() {
            fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        } else if entry.file_type().is_file() {
            if let Some(p) = dest.parent() {
                fs::create_dir_all(p).map_err(|e| e.to_string())?;
            }
            fs::copy(entry.path(), &dest)
                .map_err(|e| format!("Couldn't copy {}: {e}", entry.path().display()))?;
        }
    }
    Ok(())
}

/// Brings in an asset that is already on disk (a folder, or one file), with its card as given:
/// how the library was first filled with what the road project had.
pub fn adopt(dir: &Path, from: &Path, card: Value) -> Result<Asset, String> {
    let mut a: Asset = serde_json::from_value(card).map_err(|e| format!("Bad card: {e}"))?;
    if !valid_id(&a.id) {
        return Err(format!("\"{}\" is not an asset id (site.name).", a.id));
    }
    if a.credit.trim().is_empty() || a.license.id.trim().is_empty() {
        return Err(format!("{} has no licence or credit line.", a.id));
    }
    let folder = items_dir(dir).join(&a.id);
    let _guard = lock();
    if from.is_dir() {
        copy_tree(from, &folder)?;
    } else if from.is_file() {
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let name = from.file_name().ok_or("No file name.")?;
        fs::copy(from, folder.join(name)).map_err(|e| e.to_string())?;
    } else {
        return Err(format!("Nothing at {}", from.display()));
    }
    for (role, file) in &a.files {
        if !folder.join(file).is_file() {
            return Err(format!(
                "{}: its {role} file {file} isn't in {}",
                a.id,
                from.display()
            ));
        }
    }
    let has_license = fs::read_dir(&folder)
        .into_iter()
        .flatten()
        .flatten()
        .any(|e| {
            e.file_name()
                .to_string_lossy()
                .eq_ignore_ascii_case("license.txt")
        });
    if !has_license {
        fs::write(
            folder.join("LICENSE.txt"),
            format!("{}\n{}\n{}\n", a.credit, a.source.url, a.license.url),
        )
        .map_err(|e| e.to_string())?;
    }
    a.bytes = folder_bytes(&folder);
    if a.added.is_empty() {
        a.added = today();
    }
    write(dir, &a)?;
    Ok(a)
}

/// The library as a tool: `search`, `get`, `list`, `review`, `remove`, `adopt`; `web_search` (Poly
/// Haven and Sketchfab, nothing fetched); `import` (Poly Haven whole, Sketchfab in two steps).
pub fn run(request: Value) -> Result<Value, String> {
    let dir = library_dir()?;
    run_in(&dir, request)
}

pub fn run_in(dir: &Path, request: Value) -> Result<Value, String> {
    let action = str_of(&request, "action");
    let kind: Option<Kind> = request
        .get("kind")
        .and_then(|k| serde_json::from_value(k.clone()).ok());
    let limit = request
        .get("limit")
        .and_then(Value::as_u64)
        .unwrap_or(12)
        .clamp(1, 50) as usize;
    let id = str_of(&request, "id");
    match action {
        "search" | "list" => {
            let (assets, problems) = all(dir);
            let found = search(
                &assets,
                str_of(&request, "query"),
                kind,
                if action == "list" { 500 } else { limit },
            );
            Ok(json!({
                "dir": items_dir(dir).to_string_lossy(),
                "total": assets.len(),
                "assets": found.iter().map(line).collect::<Vec<_>>(),
                "problems": problems,
            }))
        }
        "get" => {
            let a = read(dir, id)?.ok_or_else(|| format!("No asset {id} in the library."))?;
            Ok(
                json!({ "asset": a, "use": usage(&a), "folder": items_dir(dir).join(id).to_string_lossy() }),
            )
        }
        "review" => Ok(json!({ "asset": line(&review(dir, id, &request)?) })),
        "remove" => {
            remove(dir, id)?;
            Ok(json!({ "removed": id }))
        }
        "adopt" => {
            let from = PathBuf::from(str_of(&request, "from"));
            let card = request
                .get("card")
                .cloned()
                .ok_or("adopt needs its card.")?;
            Ok(json!({ "asset": line(&adopt(dir, &from, card)?) }))
        }
        "web_search" => {
            let query = str_of(&request, "query");
            let (have, _) = all(dir);
            let site = str_of(&request, "site");
            let mut out = json!({});
            if site.is_empty() || site == "polyhaven" {
                out["polyhaven"] = json!(polyhaven_search(query, kind, &have, limit)
                    .unwrap_or_else(|e| vec![json!({ "error": e })]));
            }
            if (site.is_empty() || site == "sketchfab") && kind.is_none_or(|k| k == Kind::Model) {
                out["sketchfab"] = json!(sketchfab_search(query, &have, limit)
                    .unwrap_or_else(|e| vec![json!({ "error": e })]));
            }
            Ok(out)
        }
        "import" => match str_of(&request, "site") {
            "polyhaven" => {
                Ok(json!({ "asset": line(&polyhaven_import(dir, str_of(&request, "ref"))?) }))
            }
            "sketchfab" => {
                let uid = str_of(&request, "ref");
                match request.get("answer").and_then(Value::as_str) {
                    None => {
                        let (have, _) = all(dir);
                        sketchfab_prepare(uid, &have)
                    }
                    Some(answer) => {
                        Ok(json!({ "asset": line(&sketchfab_import(dir, uid, answer)?) }))
                    }
                }
            }
            other => Err(format!(
                "Import from polyhaven or sketchfab, not \"{other}\"."
            )),
        },
        other => Err(format!("Unknown action \"{other}\".")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(name: &str) -> Self {
            let d = std::env::temp_dir()
                .join(format!("nyxs-asset-library-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&d);
            fs::create_dir_all(&d).unwrap();
            Self(d)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn card(id: &str, name: &str, tags: &[&str], license: &str) -> Value {
        json!({
            "id": id,
            "kind": "model",
            "name": name,
            "tags": tags,
            "files": { "main": "scene.gltf" },
            "source": { "site": "sketchfab", "url": "https://sketchfab.com/x", "uid": "abc123" },
            "author": { "name": "Someone" },
            "license": { "id": license, "url": "http://creativecommons.org/licenses/by/4.0/" },
            "credit": format!("{name}, de Someone (Sketchfab), CC BY 4.0"),
            "checks": { "license": { "ok": true, "why": "CC BY 4.0" }, "gameRip": { "ok": true, "why": "own designs" } },
        })
    }

    #[test]
    fn ids_and_slugs() {
        assert!(valid_id("polyhaven.clean_asphalt"));
        assert!(valid_id("sketchfab.urban-10"));
        assert!(valid_id("khronos.car-concept"));
        assert!(!valid_id("Sketchfab.x"));
        assert!(!valid_id("sketchfab"));
        assert!(!valid_id("sketchfab...x"));
        assert!(!valid_id("sketchfab./x"));
        assert!(!valid_id("a.b/../c"));
        assert_eq!(
            slug("Urban '10 - Low poly model"),
            "urban-10-low-poly-model"
        );
        assert_eq!(slug("Árbol pequeño"), "arbol-pequeno");
    }

    #[test]
    fn adopts_searches_reviews_and_removes() {
        let t = TempDir::new("cycle");
        let src = t.0.join("src");
        fs::create_dir_all(src.join("textures")).unwrap();
        fs::write(src.join("scene.gltf"), "{}").unwrap();
        fs::write(src.join("textures/a.png"), "x").unwrap();
        let lib = t.0.join("lib");
        let a = adopt(
            &lib,
            &src,
            card(
                "sketchfab.urban-10",
                "Todoterreno urbano",
                &["coche", "suv"],
                "CC-BY-4.0",
            ),
        )
        .unwrap();
        assert_eq!(a.status, Status::Pending);
        assert!(a.bytes >= 3);
        assert!(items_dir(&lib)
            .join("sketchfab.urban-10/LICENSE.txt")
            .is_file());
        assert!(lib.join("catalog.json").is_file());
        // Not the right files: refused.
        let mut bad = card("sketchfab.other", "Otro", &[], "CC-BY-4.0");
        bad["files"]["main"] = json!("missing.gltf");
        assert!(adopt(&lib, &src, bad).is_err());
        let (assets, problems) = all(&lib);
        assert!(problems.is_empty(), "{problems:?}");
        assert_eq!(search(&assets, "coche todoterreno", None, 5).len(), 1);
        assert_eq!(search(&assets, "COCHE", Some(Kind::Model), 5).len(), 1);
        assert!(search(&assets, "coche avion", None, 5).is_empty());
        assert!(search(&assets, "coche", Some(Kind::Texture), 5).is_empty());
        let r = review(
            &lib,
            "sketchfab.urban-10",
            &json!({ "hide": ["*Carbadges*"], "game_rip_ok": true, "tags": ["vehículo", "coche"] }),
        )
        .unwrap();
        assert_eq!(r.status, Status::Ready);
        assert_eq!(r.checks.logos.hide, vec!["*Carbadges*"]);
        assert!(r.checks.logos.seen);
        assert_eq!(r.tags, vec!["coche", "suv", "vehículo"]);
        let r = review(&lib, "sketchfab.urban-10", &json!({ "game_rip_ok": false })).unwrap();
        assert_eq!(r.status, Status::Pending);
        let out = run_in(&lib, json!({ "action": "get", "id": "sketchfab.urban-10" })).unwrap();
        assert_eq!(
            out["use"],
            "<Model src={asset(\"sketchfab.urban-10\", \"scene.gltf\")} />"
        );
        remove(&lib, "sketchfab.urban-10").unwrap();
        assert!(all(&lib).0.is_empty());
        assert!(remove(&lib, "sketchfab.urban-10").is_err());
    }

    #[test]
    fn a_broken_card_is_reported_not_skipped_silently() {
        let t = TempDir::new("broken");
        let folder = items_dir(&t.0).join("polyhaven.x");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("asset.json"), "{ not json").unwrap();
        let (assets, problems) = all(&t.0);
        assert!(assets.is_empty());
        assert_eq!(problems.len(), 1);
        assert!(read(&t.0, "polyhaven.x").is_err());
    }

    #[test]
    fn game_and_brand_signals() {
        let (v, brands) = page_signals(
            "Low poly sedan",
            "A car I made in Blender for my portfolio.",
            &["car".into()],
            0,
        );
        assert!(v.ok && brands.is_empty());
        let (v, _) = page_signals("Trevor", "", &["gta".into(), "character".into()], 0);
        assert!(!v.ok && v.why.contains("gta"));
        let (v, _) = page_signals("Labrador", "", &["dog".into()], 40);
        assert!(!v.ok && v.why.contains("40 animations"));
        let (_, brands) = page_signals("2022 Toyota Hilux", "", &[], 0);
        assert_eq!(brands, vec!["toyota"]);
        // Inside another word it isn't the word.
        let (v, brands) = page_signals("Strip mall", "a tripod", &["framing".into()], 0);
        assert!(v.ok && brands.is_empty(), "{v:?} {brands:?}");
    }

    #[test]
    fn finds_the_signed_link() {
        assert_eq!(
            signed_link("https://s3.amazonaws.com/a.zip?X-Amz=1").as_deref(),
            Some("https://s3.amazonaws.com/a.zip?X-Amz=1")
        );
        assert_eq!(
            signed_link(r#"{"gltf":{"url":"https://x/y.zip","size":3}}"#).as_deref(),
            Some("https://x/y.zip")
        );
        assert_eq!(
            signed_link(r#"{"url":"https://x/z.zip"}"#).as_deref(),
            Some("https://x/z.zip")
        );
        assert!(signed_link(r#"{"status":429}"#).is_none());
        assert!(sketchfab_script("abc").contains("/i/models/abc/download"));
    }

    #[test]
    fn unzip_keeps_everything_inside() {
        let t = TempDir::new("zip");
        let archive = t.0.join("a.zip");
        {
            let mut z = zip::ZipWriter::new(fs::File::create(&archive).unwrap());
            let o = zip::write::SimpleFileOptions::default();
            z.start_file("scene.gltf", o).unwrap();
            std::io::Write::write_all(&mut z, b"{}").unwrap();
            z.start_file("textures/a.png", o).unwrap();
            std::io::Write::write_all(&mut z, b"x").unwrap();
            z.finish().unwrap();
        }
        let out = t.0.join("out");
        unzip(&archive, &out).unwrap();
        assert!(out.join("textures/a.png").is_file());
        assert_eq!(main_model(&out).as_deref(), Some("scene.gltf"));
        let evil = t.0.join("evil.zip");
        {
            let mut z = zip::ZipWriter::new(fs::File::create(&evil).unwrap());
            z.start_file("../escape.txt", zip::write::SimpleFileOptions::default())
                .unwrap();
            std::io::Write::write_all(&mut z, b"x").unwrap();
            z.finish().unwrap();
        }
        assert!(unzip(&evil, &t.0.join("out2")).is_err());
        assert!(!t.0.join("escape.txt").exists());
    }

    #[test]
    fn only_cc_by_from_sketchfab() {
        assert!(is_cc_by(
            &json!({ "license": { "uid": SKETCHFAB_CC_BY, "label": "CC Attribution" } })
        ));
        assert!(is_cc_by(&json!({ "license": { "slug": "by" } })));
        assert!(!is_cc_by(
            &json!({ "license": { "slug": "by-nc", "label": "CC Attribution-NonCommercial" } })
        ));
        assert!(!is_cc_by(&json!({})));
    }

    #[test]
    fn finds_and_copies_what_a_project_uses() {
        let t = TempDir::new("project");
        let lib = t.0.join("lib");
        let src = t.0.join("src");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("scene.gltf"), "{}").unwrap();
        adopt(
            &lib,
            &src,
            card("sketchfab.urban-10", "Todoterreno", &[], "CC-BY-4.0"),
        )
        .unwrap();
        let project = t.0.join("project");
        fs::create_dir_all(project.join("scenes")).unwrap();
        fs::create_dir_all(project.join("out")).unwrap();
        fs::write(
            project.join("scenes/A.tsx"),
            "<Model src={asset( \"sketchfab.urban-10\", \"scene.gltf\")} />
asset(name)
asset('../evil', 'x')",
        )
        .unwrap();
        fs::write(
            project.join("out/short.mp4.assets.json"),
            r#"{"assets":[{"id":"polyhaven.gone"}]}"#,
        )
        .unwrap();
        assert_eq!(
            used_by_project(&project),
            vec!["polyhaven.gone", "sketchfab.urban-10"]
        );
        let public = t.0.join("export").join("public");
        let missing = copy_for_project(&lib, &project, &public).unwrap();
        assert_eq!(missing, vec!["polyhaven.gone"]);
        assert!(public
            .join("library/sketchfab.urban-10/scene.gltf")
            .is_file());
        assert!(public
            .join("library/sketchfab.urban-10/asset.json")
            .is_file());
    }

    #[test]
    fn credits_only_where_needed() {
        assert!(!License {
            id: "CC0-1.0".into(),
            url: String::new()
        }
        .needs_credit());
        assert!(License {
            id: "CC-BY-4.0".into(),
            url: String::new()
        }
        .needs_credit());
        assert_eq!(today().len(), 10);
    }
}
