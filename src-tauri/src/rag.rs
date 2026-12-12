use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};

use crate::agent::text_io::write_atomic;

pub(crate) const DEFAULT_MAX_FILE_BYTES: u64 = 1_500_000;

const IGNORED_EXTS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "ico", "svg", "bmp", "avif", "mp4", "mov", "webm", "mp3",
    "wav", "ogg", "flac", "zip", "gz", "tar", "rar", "7z", "exe", "dll", "so", "dylib", "bin",
    "pdf", "woff", "woff2", "ttf", "otf", "eot", "lock", "map",
];

pub(crate) fn has_ignored_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| IGNORED_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn fnv1a(s: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{h:016x}")
}

pub(crate) fn looks_binary(bytes: &[u8]) -> bool {
    bytes.iter().take(8192).any(|&b| b == 0)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Chunk {
    pub path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub hash: String,
    /// Empty for a `known` chunk: only new text has to cross to the app to be embedded.
    pub text: String,
    /// What is embedded before `text`: its path and the names it defines (`chunker::header`).
    /// Not part of `hash`, so a file that moves keeps its vectors; empty with `text`.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub context: String,
    /// Its vector is already in the index (for the same embeddings model).
    pub known: bool,
}

/// Where a chunk is now, so the index can follow a file that moved or a text found in two.
/// Also what `meta.json` keeps of each indexed chunk.
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ChunkRef {
    pub path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub hash: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
/// A new vector, by the hash of its text: where that text is comes with `current` (rag_store).
pub struct StoredInput {
    pub hash: String,
    pub vector: Vec<f32>,
}

/// An indexed chunk and the slot of its vector in `Index::vectors`.
#[derive(Clone)]
struct IndexEntry {
    path: String,
    start_line: usize,
    end_line: usize,
    hash: String,
    slot: usize,
}

/// The index in memory. On disk it is two files in the project's `rag/` folder:
/// - `vectors.bin`: a header (`VECTORS_MAGIC`, dim and model) and then one record per vector
///   (hash length as `u16`, the hash, `dim` little-endian `f32`). New vectors are appended, so a
///   save writes only what's new; it is rewritten whole only for another model or when most of
///   it is no longer used.
/// - `meta.json`: the model, dim and where each chunk is with the hash of its vector.
///
/// A crash between the two writes leaves vectors no entry uses (harmless) or entries whose
/// vector isn't there (dropped on load, embedded again on the next pass).
#[derive(Default, Clone)]
struct Index {
    model: String,
    dim: usize,
    entries: Vec<IndexEntry>,
    /// Every vector in `vectors.bin`, used or not, one after another (`dim` floats each).
    vectors: Vec<f32>,
    /// The slot of each hash's vector.
    slots: HashMap<String, usize>,
    /// How many vectors `vectors` has (a hash written twice takes two slots).
    count: usize,
    /// Length of `vectors.bin` up to its last whole record: an append goes there.
    bin_len: u64,
    /// `vectors.bin` matches this model and dim, so new vectors can be appended to it.
    bin_ok: bool,
}

impl Index {
    fn vector(&self, slot: usize) -> &[f32] {
        &self.vectors[slot * self.dim..(slot + 1) * self.dim]
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Meta {
    version: u32,
    model: String,
    dim: usize,
    entries: Vec<ChunkRef>,
}

/// The index before `vectors.bin`: one JSON with every vector, rewritten whole on each save.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegacyIndex {
    model: String,
    dim: usize,
    entries: Vec<LegacyEntry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegacyEntry {
    path: String,
    start_line: usize,
    end_line: usize,
    hash: String,
    vector: Vec<f32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub score: f32,
    pub snippet: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub chunks: usize,
    pub files: usize,
    pub model: String,
    pub dim: usize,
    pub exists: bool,
}

const META_FILE: &str = "meta.json";
const VECTORS_FILE: &str = "vectors.bin";
/// The index before `vectors.bin`, migrated on first load.
const LEGACY_FILE: &str = "index.json";
const META_VERSION: u32 = 2;
const VECTORS_MAGIC: &[u8; 8] = b"NYXSVEC1";
/// Below this many vectors `vectors.bin` is never compacted: rewriting it would cost more than
/// the space it frees.
const COMPACT_MIN: usize = 1024;

pub(crate) fn rag_dir(workspace: &str) -> PathBuf {
    crate::project_paths::project_feature_dir(workspace, "rag")
        .unwrap_or_else(|| Path::new(workspace).join(".nyxs").join("rag"))
}

fn meta_path(workspace: &str) -> PathBuf {
    rag_dir(workspace).join(META_FILE)
}

type Stamp = (u64, Option<SystemTime>);

/// Parsed indexes kept in memory, keyed by `meta.json` and checked against its size and mtime
/// and those of `vectors.bin`, so a search doesn't re-read every vector. Files changed by
/// someone else (another Nyxs window) no longer match and are read again.
struct Cached {
    meta: Stamp,
    bin: Option<Stamp>,
    index: Arc<Index>,
}

static CACHE: OnceLock<Mutex<HashMap<PathBuf, Cached>>> = OnceLock::new();

fn cache() -> std::sync::MutexGuard<'static, HashMap<PathBuf, Cached>> {
    CACHE
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

fn file_stamp(p: &Path) -> Option<Stamp> {
    let meta = fs::metadata(p).ok()?;
    Some((meta.len(), meta.modified().ok()))
}

fn vectors_header(model: &str, dim: usize) -> Vec<u8> {
    let mut h = VECTORS_MAGIC.to_vec();
    h.extend_from_slice(&(dim as u32).to_le_bytes());
    h.extend_from_slice(&(model.len() as u32).to_le_bytes());
    h.extend_from_slice(model.as_bytes());
    h
}

fn push_record(buf: &mut Vec<u8>, hash: &str, v: &[f32]) {
    buf.extend_from_slice(&(hash.len() as u16).to_le_bytes());
    buf.extend_from_slice(hash.as_bytes());
    for x in v {
        buf.extend_from_slice(&x.to_le_bytes());
    }
}

/// Reads the vectors of a `vectors.bin` into `idx` if its header is for `idx`'s model and dim.
/// A record a crash cut short at the end is left out (and overwritten by the next append).
fn read_vectors(bytes: &[u8], idx: &mut Index) {
    let header = vectors_header(&idx.model, idx.dim);
    if !bytes.starts_with(&header) {
        return;
    }
    let size = idx.dim * 4;
    let mut at = header.len();
    while let Some(len) = bytes.get(at..at + 2) {
        let hash_len = u16::from_le_bytes([len[0], len[1]]) as usize;
        let Some(record) = bytes.get(at + 2..at + 2 + hash_len + size) else {
            break;
        };
        let Ok(hash) = std::str::from_utf8(&record[..hash_len]) else {
            break;
        };
        idx.vectors.extend(
            record[hash_len..]
                .as_chunks::<4>()
                .0
                .iter()
                .map(|b| f32::from_le_bytes(*b)),
        );
        let slot = idx.count;
        idx.slots.entry(hash.to_string()).or_insert(slot);
        idx.count += 1;
        at += 2 + hash_len + size;
    }
    idx.bin_len = at as u64;
    idx.bin_ok = true;
}

/// The entries for `current` that have a vector in `slots`, once per place.
fn entries_for(current: &[ChunkRef], slots: &HashMap<String, usize>) -> Vec<IndexEntry> {
    let mut seen = std::collections::HashSet::new();
    current
        .iter()
        .filter_map(|c| {
            let slot = *slots.get(&c.hash)?;
            if !seen.insert((c.path.as_str(), c.start_line)) {
                return None;
            }
            Some(IndexEntry {
                path: c.path.clone(),
                start_line: c.start_line,
                end_line: c.end_line,
                hash: c.hash.clone(),
                slot,
            })
        })
        .collect()
}

/// A damaged file is moved aside instead of being silently replaced: the index counts as
/// empty, so the next indexing rebuilds it, and the bad file stays for inspection.
fn move_aside(p: &Path, e: &serde_json::Error) {
    let aside = p.with_extension("json.corrupt");
    let _ = fs::rename(p, &aside);
    log::warn!(
        "[rag] damaged index at {}: {e}; moved to {}",
        p.display(),
        aside.display()
    );
}

fn load_index(workspace: &str) -> Arc<Index> {
    let dir = rag_dir(workspace);
    let meta_p = dir.join(META_FILE);
    let Some(meta_stamp) = file_stamp(&meta_p) else {
        cache().remove(&meta_p);
        return migrate_legacy(&dir).unwrap_or_default();
    };
    let bin_p = dir.join(VECTORS_FILE);
    let bin_stamp = file_stamp(&bin_p);
    if let Some(c) = cache().get(&meta_p) {
        if c.meta == meta_stamp && c.bin == bin_stamp {
            return c.index.clone();
        }
    }
    let meta = match fs::read(&meta_p).map(|raw| serde_json::from_slice::<Meta>(&raw)) {
        Ok(Ok(m)) => m,
        Ok(Err(e)) => {
            move_aside(&meta_p, &e);
            cache().remove(&meta_p);
            return Default::default();
        }
        Err(_) => return Default::default(),
    };
    let mut idx = Index {
        model: meta.model,
        dim: meta.dim,
        ..Default::default()
    };
    match fs::read(&bin_p) {
        Ok(bytes) => read_vectors(&bytes, &mut idx),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return Default::default(),
    }
    idx.entries = entries_for(&meta.entries, &idx.slots);
    let index = Arc::new(idx);
    cache().insert(
        meta_p,
        Cached {
            meta: meta_stamp,
            bin: bin_stamp,
            index: index.clone(),
        },
    );
    index
}

/// Keeps a just-written index in the cache, with the stamps its files have now.
fn remember(dir: &Path, idx: Index) -> Arc<Index> {
    let meta_p = dir.join(META_FILE);
    let index = Arc::new(idx);
    match file_stamp(&meta_p) {
        Some(meta) => {
            cache().insert(
                meta_p,
                Cached {
                    meta,
                    bin: file_stamp(&dir.join(VECTORS_FILE)),
                    index: index.clone(),
                },
            );
        }
        None => {
            cache().remove(&meta_p);
        }
    }
    index
}

/// An index with only the vectors `current` uses, and the `vectors.bin` that holds them.
fn build_whole<'a>(
    model: &str,
    dim: usize,
    current: &[ChunkRef],
    lookup: impl Fn(&str) -> Option<&'a [f32]>,
) -> (Index, Vec<u8>) {
    let mut idx = Index {
        model: model.to_string(),
        dim,
        bin_ok: true,
        ..Default::default()
    };
    let mut bin = vectors_header(model, dim);
    for c in current {
        if idx.slots.contains_key(&c.hash) {
            continue;
        }
        let Some(v) = lookup(&c.hash).filter(|v| v.len() == dim) else {
            continue;
        };
        push_record(&mut bin, &c.hash, v);
        idx.vectors.extend_from_slice(v);
        idx.slots.insert(c.hash.clone(), idx.count);
        idx.count += 1;
    }
    idx.bin_len = bin.len() as u64;
    idx.entries = entries_for(current, &idx.slots);
    (idx, bin)
}

fn write_meta(dir: &Path, idx: &Index) -> Result<(), String> {
    let meta = Meta {
        version: META_VERSION,
        model: idx.model.clone(),
        dim: idx.dim,
        entries: idx
            .entries
            .iter()
            .map(|e| ChunkRef {
                path: e.path.clone(),
                start_line: e.start_line,
                end_line: e.end_line,
                hash: e.hash.clone(),
            })
            .collect(),
    };
    let json =
        serde_json::to_vec(&meta).map_err(|e| format!("Couldn't serialize the index: {e}"))?;
    write_atomic(&dir.join(META_FILE), &json).map_err(|e| format!("Couldn't write the index: {e}"))
}

/// Writes `vectors.bin` whole and then `meta.json`.
fn persist_whole(dir: &Path, idx: &Index, bin: &[u8]) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    write_atomic(&dir.join(VECTORS_FILE), bin)
        .map_err(|e| format!("Couldn't write the index vectors: {e}"))?;
    write_meta(dir, idx)?;
    let _ = fs::remove_file(dir.join(LEGACY_FILE));
    Ok(())
}

/// Adds records at the end of `vectors.bin`, after its last whole one.
fn append_vectors(dir: &Path, at: u64, records: &[u8]) -> Result<(), String> {
    use std::io::{Seek, SeekFrom, Write};
    let p = dir.join(VECTORS_FILE);
    let fail = |e: std::io::Error| format!("Couldn't append to {}: {e}", p.display());
    let mut f = fs::OpenOptions::new().write(true).open(&p).map_err(fail)?;
    f.set_len(at).map_err(fail)?;
    f.seek(SeekFrom::Start(at)).map_err(fail)?;
    f.write_all(records).map_err(fail)?;
    f.sync_data().map_err(fail)
}

/// Turns an `index.json` from before `vectors.bin` into the two files, once, keeping every
/// vector so nothing has to be embedded again. A damaged one is moved aside (empty index).
fn migrate_legacy(dir: &Path) -> Option<Arc<Index>> {
    let p = dir.join(LEGACY_FILE);
    let raw = fs::read(&p).ok()?;
    let old = match serde_json::from_slice::<LegacyIndex>(&raw) {
        Ok(old) => old,
        Err(e) => {
            move_aside(&p, &e);
            return None;
        }
    };
    let mut vectors: HashMap<&str, &[f32]> = HashMap::new();
    for e in &old.entries {
        vectors.entry(e.hash.as_str()).or_insert(&e.vector);
    }
    let current: Vec<ChunkRef> = old
        .entries
        .iter()
        .map(|e| ChunkRef {
            path: e.path.clone(),
            start_line: e.start_line,
            end_line: e.end_line,
            hash: e.hash.clone(),
        })
        .collect();
    let (mut idx, bin) = build_whole(&old.model, old.dim, &current, |h| vectors.get(h).copied());
    match persist_whole(dir, &idx, &bin) {
        Ok(()) => Some(remember(dir, idx)),
        Err(e) => {
            // Still usable in memory; the migration is tried again on the next load.
            log::warn!("[rag] couldn't migrate {}: {e}", p.display());
            idx.bin_ok = false;
            Some(Arc::new(idx))
        }
    }
}

fn normalize(mut v: Vec<f32>) -> Vec<f32> {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 0.0 {
        for x in v.iter_mut() {
            *x /= norm;
        }
    }
    v
}

/// A file's chunks, cut where `chunker` says (whole definitions, Markdown sections), with its
/// text as it is: for what stays on this PC (`code_search`).
pub(crate) fn chunk_file(rel: &str, content: &str, out: &mut Vec<Chunk>) {
    cut(rel, content, content, out);
}

/// A file's chunks as they may leave this PC: the same ones `chunk_file` cuts, without the keys
/// and passwords written in them. They are looked for in the whole file, so one cut in two by a
/// chunk's end (a PEM key) is still found. A chunk with none keeps its hash, and so its vector.
fn chunk_to_send(rel: &str, content: &str, out: &mut Vec<Chunk>) {
    cut(rel, content, &crate::secrets::mask_file(rel, content), out);
}

/// Cuts `content` and fills the chunks with the same lines of `shown`.
fn cut(rel: &str, content: &str, shown: &str, out: &mut Vec<Chunk>) {
    let lines: Vec<&str> = content.lines().collect();
    let shown: Vec<&str> = shown.lines().collect();
    let shown_rel = crate::secrets::mask_known_shapes(rel);
    for (start, end) in crate::chunker::ranges(rel, &lines) {
        let text = shown[start..end].join("\n");
        if text.trim().is_empty() {
            continue;
        }
        out.push(Chunk {
            path: rel.to_string(),
            start_line: start + 1,
            end_line: end,
            hash: fnv1a(&text),
            context: crate::chunker::header(&shown_rel, &text),
            text,
            known: false,
        });
    }
}

/// The hashes already in the index for `model`: none when the index is another model's.
fn known_hashes(workspace: &str, model: Option<&str>) -> std::collections::HashSet<String> {
    let idx = load_index(workspace);
    match model {
        Some(m) if idx.model == m => idx.slots.keys().cloned().collect(),
        _ => Default::default(),
    }
}

/// Marks the chunks already in the index and drops their text.
fn mark_known(chunks: &mut [Chunk], known: &std::collections::HashSet<String>) {
    for c in chunks.iter_mut().filter(|c| known.contains(&c.hash)) {
        c.known = true;
        c.text = String::new();
        c.context = String::new();
    }
}

/// Where the chunks of each project's pass in progress are, by workspace, with the model the
/// pass embeds for: `rag_store` reads them from here instead of receiving them on every save.
/// A newer pass on the same project replaces them; the pass's last save drops them.
static PASSES: OnceLock<Mutex<Passes>> = OnceLock::new();

/// By workspace: the model the pass embeds for, and where its chunks are.
type Passes = HashMap<String, (String, Arc<Vec<ChunkRef>>)>;

fn passes() -> std::sync::MutexGuard<'static, Passes> {
    PASSES
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// The project's chunks as they are now. With `model`, those already in the index for it come
/// without their text (`known`): after a turn that edited two files, only those files' new text
/// crosses to the app instead of the whole project's. Where every chunk is stays here for the
/// pass's `rag_store` calls.
#[tauri::command(async)]
pub fn rag_collect_chunks(
    workspace: String,
    max_file_bytes: Option<u64>,
    model: Option<String>,
) -> Result<Vec<Chunk>, String> {
    let known = known_hashes(&workspace, model.as_deref());
    let mut chunks = collect(&workspace, max_file_bytes, &known)?;
    mark_known(&mut chunks, &known);
    if let Some(model) = model {
        let refs = chunks
            .iter()
            .map(|c| ChunkRef {
                path: c.path.clone(),
                start_line: c.start_line,
                end_line: c.end_line,
                hash: c.hash.clone(),
            })
            .collect();
        passes().insert(workspace, (model, Arc::new(refs)));
    }
    Ok(chunks)
}

/// The chunks of the pass `rag_collect_chunks` started for this project and model.
fn pass_chunks(workspace: &str, model: &str, done: bool) -> Result<Arc<Vec<ChunkRef>>, String> {
    let mut all = passes();
    let refs = match all.get(workspace) {
        Some((m, refs)) if m == model => refs.clone(),
        _ => return Err("No indexing pass in progress for this project: index again.".into()),
    };
    if done {
        all.remove(workspace);
    }
    Ok(refs)
}

fn collect(
    workspace: &str,
    max_file_bytes: Option<u64>,
    known: &std::collections::HashSet<String>,
) -> Result<Vec<Chunk>, String> {
    if let Some(r) = crate::remote::parse(workspace) {
        let max = max_file_bytes.unwrap_or(DEFAULT_MAX_FILE_BYTES);
        return remote_chunks(workspace, &r, max, known);
    }
    let root = Path::new(workspace);
    if !root.is_dir() {
        return Err(format!("The workspace doesn't exist: {workspace}"));
    }
    let max_bytes = max_file_bytes.unwrap_or(DEFAULT_MAX_FILE_BYTES);
    let seen = load_seen_files(workspace, LOCAL_SEEN);
    let mut next = SeenFiles::new();
    let mut chunks: Vec<Chunk> = Vec::new();

    for entry in crate::walk::project_files(root) {
        let path = entry.path();
        if has_ignored_ext(path) || crate::walk::is_secret_file(path) {
            continue;
        }
        let stamp = entry.metadata().ok().map(|m| (mtime_nanos(&m), m.len()));
        if let Some((_, len)) = stamp {
            if len > max_bytes || len == 0 {
                continue;
            }
        }
        let rel = path
            .strip_prefix(root)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        // Unchanged since the last pass and every chunk already embedded: its chunks are the
        // ones kept, without reading or cutting the file again.
        if let (Some((mtime, size)), Some(prev)) = (stamp, seen.get(&rel)) {
            if prev.mtime == mtime
                && prev.size == size
                && prev.chunks.iter().all(|c| known.contains(&c.hash))
            {
                chunks.extend(prev.chunks.iter().map(|c| c.to_chunk(&rel)));
                next.insert(rel, prev.clone());
                continue;
            }
        }
        let first = chunks.len();
        // A binary or non-UTF-8 file is kept with no chunks, so it isn't read again either.
        if let Ok(bytes) = fs::read(path) {
            if !looks_binary(&bytes) {
                if let Ok(content) = String::from_utf8(bytes) {
                    chunk_to_send(&rel, &content, &mut chunks);
                }
            }
        } else {
            continue;
        }
        if let Some((mtime, size)) = stamp {
            next.insert(
                rel,
                SeenFile {
                    mtime,
                    size,
                    chunks: chunks[first..].iter().map(SeenChunk::from).collect(),
                },
            );
        }
    }
    if next != seen {
        save_seen_files(workspace, LOCAL_SEEN, &next);
    }
    Ok(chunks)
}

pub(crate) fn mtime_nanos(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_nanos() as u64)
}

/// A chunk of a file as kept between passes: where it is in the file and its hash.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct SeenChunk {
    start_line: usize,
    end_line: usize,
    hash: String,
}

impl SeenChunk {
    /// The chunk again, without its text (its vector is in the index).
    fn to_chunk(&self, rel: &str) -> Chunk {
        Chunk {
            path: rel.to_string(),
            start_line: self.start_line,
            end_line: self.end_line,
            hash: self.hash.clone(),
            text: String::new(),
            context: String::new(),
            known: false,
        }
    }
}

impl From<&Chunk> for SeenChunk {
    fn from(c: &Chunk) -> Self {
        SeenChunk {
            start_line: c.start_line,
            end_line: c.end_line,
            hash: c.hash.clone(),
        }
    }
}

/// A file as the last pass saw it: its modification time and size, and its chunks without
/// their text.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct SeenFile {
    mtime: u64,
    size: u64,
    chunks: Vec<SeenChunk>,
}

/// A project's files: by their path on the machine for a remote one (`remote-files-v3.json`),
/// by their path in the project for a local one (`local-files-v3.json`).
type SeenFiles = HashMap<String, SeenFile>;

/// Named after the way files are cut (`chunker`) and masked (`secrets`): the chunks a list from
/// another version kept would be taken as current without reading the file again. Raise the
/// number when either changes; only the chunks whose text comes out different are embedded again.
const REMOTE_SEEN: &str = "remote-files-v3.json";
const LOCAL_SEEN: &str = "local-files-v3.json";
/// The lists of earlier versions (fifty-line chunks; chunks with their secrets), deleted when the
/// new ones are saved.
const OLD_SEEN: &[&str] = &[
    "remote-files.json",
    "local-files.json",
    "remote-files-v2.json",
    "local-files-v2.json",
];

/// Kept next to the index: machine state, never in the project.
fn seen_files_path(workspace: &str, name: &str) -> Option<PathBuf> {
    crate::project_paths::project_feature_dir(workspace, "rag").map(|d| d.join(name))
}

/// What the last pass kept. It only saves reading (or bringing over) files again, so one that
/// can't be read is started over, which costs one full pass.
fn load_seen_files(workspace: &str, name: &str) -> SeenFiles {
    let Some(p) = seen_files_path(workspace, name) else {
        return SeenFiles::new();
    };
    let Ok(raw) = fs::read(&p) else {
        return SeenFiles::new();
    };
    serde_json::from_slice(&raw).unwrap_or_else(|e| {
        log::warn!("{}: {e}; the next pass reads every file", p.display());
        SeenFiles::new()
    })
}

fn save_seen_files(workspace: &str, name: &str, files: &SeenFiles) {
    let Some(p) = seen_files_path(workspace, name) else {
        return;
    };
    if let Some(dir) = p.parent() {
        let _ = fs::create_dir_all(dir);
        for old in OLD_SEEN {
            let _ = fs::remove_file(dir.join(old));
        }
    }
    if let Ok(json) = serde_json::to_vec(files) {
        if let Err(e) = write_atomic(&p, &json) {
            log::warn!("{}: {e}", p.display());
        }
    }
}

/// The files to tell the helper the app already has: those whose every chunk has its vector.
/// One with a chunk not embedded yet comes with its text again, which that chunk still needs.
fn known_for_helper(
    files: &SeenFiles,
    indexed: &std::collections::HashSet<String>,
) -> Vec<serde_json::Value> {
    files
        .iter()
        .filter(|(_, f)| f.chunks.iter().all(|c| indexed.contains(&c.hash)))
        .map(|(path, f)| serde_json::json!({ "path": path, "mtime": f.mtime, "size": f.size }))
        .collect()
}

/// The chunks of what the helper sent (`root` is the project's path with a trailing slash),
/// and what to keep of each file for the next pass. A file it says is `unchanged` keeps the
/// chunks `seen` has for it, without their text. A helper from before `known` sends every
/// text and no size: nothing is kept, so it is never asked to leave any out.
fn chunks_from_walk(
    files: &[serde_json::Value],
    root: &str,
    seen: &SeenFiles,
) -> (Vec<Chunk>, SeenFiles) {
    let mut chunks: Vec<Chunk> = Vec::new();
    let mut next = SeenFiles::new();
    for f in files {
        let Some(path) = f["path"].as_str() else {
            continue;
        };
        let rel = path.strip_prefix(root).unwrap_or(path);
        if f["unchanged"].as_bool() == Some(true) {
            // Only files this side offered come back unchanged; any other can't be cut here.
            let Some(prev) = seen.get(path) else {
                continue;
            };
            chunks.extend(prev.chunks.iter().map(|c| c.to_chunk(rel)));
            next.insert(path.to_string(), prev.clone());
            continue;
        }
        let Some(text) = f["text"].as_str() else {
            continue;
        };
        if text.is_empty() || has_ignored_ext(Path::new(path)) || looks_binary(text.as_bytes()) {
            continue;
        }
        let first = chunks.len();
        chunk_to_send(rel, text, &mut chunks);
        if let (Some(mtime), Some(size)) = (f["mtime"].as_u64(), f["size"].as_u64()) {
            next.insert(
                path.to_string(),
                SeenFile {
                    mtime,
                    size,
                    chunks: chunks[first..].iter().map(SeenChunk::from).collect(),
                },
            );
        }
    }
    (chunks, next)
}

/// A remote project's chunks: the helper sends its text files (secrets already left out) and
/// they are cut the same way as local ones. The index itself stays on this PC. Files whose
/// chunks are all indexed (`indexed`) and that didn't change since come without their text.
fn remote_chunks(
    workspace: &str,
    r: &crate::remote::RemotePath,
    max_bytes: u64,
    indexed: &std::collections::HashSet<String>,
) -> Result<Vec<Chunk>, String> {
    let seen = load_seen_files(workspace, REMOTE_SEEN);
    let files = crate::remote::call_with(
        &r.host,
        "walkText",
        serde_json::json!({
            "root": r.path,
            "maxFile": max_bytes,
            "known": known_for_helper(&seen, indexed),
        }),
        Some(std::time::Duration::from_secs(300)),
    )
    .map_err(String::from)?;
    let root = format!("{}/", r.path.trim_end_matches('/'));
    let (chunks, next) = chunks_from_walk(files.as_array().map_or(&[], |v| v), &root, &seen);
    save_seen_files(workspace, REMOTE_SEEN, &next);
    Ok(chunks)
}

/// Rebuilds the index from `current`, the project's chunks where they are now: each gets the
/// vector of its text, new (`new_entries`) or already indexed. A chunk whose file moved keeps
/// its vector under the new path, a text in two files is found in both, and a deleted file's
/// chunks leave. A chunk with no vector yet (not embedded so far) is left for the next call.
/// Another embeddings model's vectors don't count, and the index takes the new model's size.
///
/// Only the new vectors are written (appended to `vectors.bin`) plus `meta.json`; the vectors
/// file is rewritten whole for another model or when less than half of it is still used.
///
/// Without `current`, the chunks are those the last `rag_collect_chunks` for this project and
/// model kept, so a pass's partial saves don't send the whole project's list each time; `done`
/// marks the pass's last save, which lets them go.
#[tauri::command(async)]
pub fn rag_store(
    workspace: String,
    model: String,
    new_entries: Vec<StoredInput>,
    current: Option<Vec<ChunkRef>>,
    done: Option<bool>,
) -> Result<Stats, String> {
    let current = match current {
        Some(c) => Arc::new(c),
        None => pass_chunks(&workspace, &model, done.unwrap_or(false))?,
    };
    let current = current.as_slice();
    // Two saves at once would append at the same offset.
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    let _guard = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let dir = rag_dir(&workspace);
    let old = load_index(&workspace);
    // Vectors of another size under the same name mean the service changed models: they start
    // a new index instead of being dropped against the old size, which left it stuck forever.
    let incoming_dim = new_entries.first().map(|e| e.vector.len());
    let same_model =
        old.model == model && incoming_dim.is_none_or(|d| old.dim == 0 || d == old.dim);
    let in_old = |h: &str| {
        if same_model {
            old.slots.get(h).copied()
        } else {
            None
        }
    };
    let mut dim = if same_model { old.dim } else { 0 };
    let mut fresh: Vec<(String, Vec<f32>)> = Vec::new();
    let mut fresh_at: HashMap<String, usize> = HashMap::new();
    for e in new_entries {
        if e.hash.len() > u16::MAX as usize
            || in_old(&e.hash).is_some()
            || fresh_at.contains_key(&e.hash)
        {
            continue;
        }
        let v = normalize(e.vector);
        if dim == 0 {
            dim = v.len();
        }
        if v.len() != dim {
            continue;
        }
        fresh_at.insert(e.hash.clone(), fresh.len());
        fresh.push((e.hash, v));
    }

    let used: std::collections::HashSet<&str> = current
        .iter()
        .map(|c| c.hash.as_str())
        .filter(|h| in_old(h).is_some() || fresh_at.contains_key(*h))
        .collect();
    let total = old.count + fresh.len();
    let can_append = same_model && old.bin_ok && old.dim == dim && !used.is_empty();
    let compact = total > COMPACT_MIN && used.len() * 2 < total;

    let idx = if !can_append || compact {
        if used.is_empty() {
            dim = 0;
        }
        let lookup = |h: &str| {
            in_old(h)
                .map(|s| old.vector(s))
                .or_else(|| fresh_at.get(h).map(|&i| fresh[i].1.as_slice()))
        };
        let (idx, bin) = build_whole(&model, dim, current, lookup);
        persist_whole(&dir, &idx, &bin)?;
        idx
    } else {
        let mut records = Vec::new();
        for (h, v) in &fresh {
            push_record(&mut records, h, v);
        }
        if !records.is_empty() {
            append_vectors(&dir, old.bin_len, &records)?;
        }
        // Take the cached index to extend it instead of copying every vector.
        cache().remove(&dir.join(META_FILE));
        let mut idx = Arc::try_unwrap(old).unwrap_or_else(|shared| (*shared).clone());
        for (h, v) in fresh {
            idx.vectors.extend_from_slice(&v);
            let slot = idx.count;
            idx.slots.entry(h).or_insert(slot);
            idx.count += 1;
        }
        idx.bin_len += records.len() as u64;
        idx.entries = entries_for(current, &idx.slots);
        write_meta(&dir, &idx)?;
        idx
    };
    let idx = remember(&dir, idx);
    stats_from(&workspace, &idx)
}

fn stats_from(workspace: &str, idx: &Index) -> Result<Stats, String> {
    let files: std::collections::HashSet<&str> =
        idx.entries.iter().map(|e| e.path.as_str()).collect();
    Ok(Stats {
        chunks: idx.entries.len(),
        files: files.len(),
        model: idx.model.clone(),
        dim: idx.dim,
        exists: meta_path(workspace).exists(),
    })
}

#[tauri::command(async)]
pub fn rag_stats(workspace: String) -> Result<Stats, String> {
    let idx = load_index(&workspace);
    stats_from(&workspace, &idx)
}

#[cfg(test)]
fn rag_clear(workspace: String) -> Result<(), String> {
    let dir = rag_dir(&workspace);
    cache().remove(&dir.join(META_FILE));
    for name in [META_FILE, VECTORS_FILE, LEGACY_FILE] {
        let p = dir.join(name);
        if p.exists() {
            fs::remove_file(&p).map_err(|e| format!("Couldn't delete the index: {e}"))?;
        }
    }
    if let Some(seen) = seen_files_path(&workspace, LOCAL_SEEN) {
        let _ = fs::remove_file(seen);
    }
    Ok(())
}

/// A search query as it may leave this PC to be embedded: without keys or passwords. The search
/// by words, which stays here, uses it as written.
#[tauri::command(async)]
pub fn rag_query_text(query: String) -> String {
    crate::secrets::mask_text(&query).into_owned()
}

#[tauri::command(async)]
pub fn rag_search(
    workspace: String,
    vector: Vec<f32>,
    top_k: Option<usize>,
) -> Result<Vec<Hit>, String> {
    let k = top_k.unwrap_or(8).clamp(1, 50);
    let ranked = vector_ranked(&workspace, vector, k, |_| true)?;
    let snippets = snippets_for(&workspace, &ranked);
    Ok(ranked
        .into_iter()
        .zip(snippets)
        .map(|(r, snippet)| Hit {
            path: r.path,
            start_line: r.start_line,
            end_line: r.end_line,
            score: r.score,
            snippet,
        })
        .collect())
}

/// A chunk a search found, before its text is read.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Ranked {
    pub path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub score: f32,
}

/// The `n` indexed chunks closest to `vector` among those whose path `keep` lets through, best
/// first. None while the project has no semantic index.
pub(crate) fn vector_ranked(
    workspace: &str,
    vector: Vec<f32>,
    n: usize,
    keep: impl Fn(&str) -> bool,
) -> Result<Vec<Ranked>, String> {
    let idx = load_index(workspace);
    if idx.entries.is_empty() || n == 0 {
        return Ok(Vec::new());
    }
    let q = normalize(vector);
    if q.len() != idx.dim {
        return Err(format!(
            "Query dimension ({}) ≠ index dimension ({}). Did the embeddings model change? Re-index.",
            q.len(),
            idx.dim
        ));
    }
    let mut scored: Vec<(f32, &IndexEntry)> = idx
        .entries
        .iter()
        .filter(|e| keep(&e.path))
        .map(|e| {
            let dot: f32 = idx
                .vector(e.slot)
                .iter()
                .zip(q.iter())
                .map(|(a, b)| a * b)
                .sum();
            (dot, e)
        })
        .collect();
    // Only the best `n` are ordered: picking them is linear, sorting all would be n log n.
    let best_first = |a: &(f32, &IndexEntry), b: &(f32, &IndexEntry)| b.0.total_cmp(&a.0);
    if scored.len() > n {
        scored.select_nth_unstable_by(n - 1, best_first);
        scored.truncate(n);
    }
    scored.sort_by(best_first);
    Ok(scored
        .into_iter()
        .map(|(score, e)| Ranked {
            path: e.path.clone(),
            start_line: e.start_line,
            end_line: e.end_line,
            score,
        })
        .collect())
}

/// The text of each found chunk, read from the project as it is now.
pub(crate) fn snippets_for(workspace: &str, ranked: &[Ranked]) -> Vec<String> {
    let root = Path::new(workspace);
    // Several hits often come from one file: it is read once, and only up to its last hit's line.
    let mut last_line: HashMap<&str, usize> = HashMap::new();
    for r in ranked {
        let end = last_line.entry(r.path.as_str()).or_default();
        *end = (*end).max(r.end_line);
    }
    let mut files: HashMap<&str, Option<Vec<String>>> = HashMap::new();
    ranked
        .iter()
        .map(|r| {
            let lines = files
                .entry(r.path.as_str())
                .or_insert_with(|| read_lines(root, &r.path, last_line[r.path.as_str()]));
            lines
                .as_deref()
                .and_then(|l| snippet_of(l, r.start_line, r.end_line))
                .unwrap_or_else(|| "[couldn't read the snippet]".to_string())
        })
        .collect()
}

/// The first `upto` lines of a project file. A local one is read only that far.
fn read_lines(root: &Path, rel: &str, upto: usize) -> Option<Vec<String>> {
    let root_text = root.to_string_lossy();
    if crate::remote::is_remote(&root_text) {
        let content =
            crate::agent::vfs::read_to_string(&crate::agent::vfs::join(&root_text, rel)).ok()?;
        return Some(content.lines().take(upto).map(str::to_string).collect());
    }
    use std::io::BufRead;
    let full = root.join(rel.replace('/', std::path::MAIN_SEPARATOR_STR));
    let reader = std::io::BufReader::new(fs::File::open(full).ok()?);
    // Ends lines like `str::lines`, which the chunks were cut with (a `\r\n` goes whole).
    reader.lines().take(upto).collect::<Result<_, _>>().ok()
}

/// Lines `start..=end` (1-based) of `lines`.
fn snippet_of(lines: &[String], start: usize, end: usize) -> Option<String> {
    let s = start.saturating_sub(1);
    let e = end.min(lines.len());
    if s >= e {
        return None;
    }
    Some(lines[s..e].join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::collections::HashSet;

    fn store(
        workspace: String,
        model: String,
        new_entries: Vec<StoredInput>,
        current: Vec<ChunkRef>,
    ) -> Result<Stats, String> {
        rag_store(workspace, model, new_entries, Some(current), None)
    }

    fn tmp_ws(name: &str) -> PathBuf {
        std::env::set_var(
            "NYXS_PROJECTS_ROOT",
            std::env::temp_dir().join("nyxs-test-projects"),
        );
        let dir = std::env::temp_dir().join(format!("nyxs-rag-test-{name}"));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn chunks_overlap_and_track_lines() {
        let content = (1..=120)
            .map(|n| format!("line {n}"))
            .collect::<Vec<_>>()
            .join("\n");
        let mut out = Vec::new();
        chunk_file("a.rs", &content, &mut out);
        assert!(out.len() >= 2, "120 lines should produce more than 1 chunk");
        assert_eq!(out[0].start_line, 1);
        assert_eq!(out[0].end_line, crate::chunker::WINDOW_LINES);
        assert_eq!(
            out[1].start_line,
            crate::chunker::WINDOW_LINES - crate::chunker::WINDOW_OVERLAP + 1
        );
        // The hash is the text's alone: the header (path, names) only goes to the embedding.
        assert_eq!(out[0].hash, fnv1a(&out[0].text));
        assert_eq!(out[0].context, "a.rs");
    }

    #[test]
    fn normalize_makes_unit_vectors() {
        let v = normalize(vec![3.0, 4.0]);
        let norm = (v[0] * v[0] + v[1] * v[1]).sqrt();
        assert!((norm - 1.0).abs() < 1e-6);
    }

    #[test]
    fn store_then_search_ranks_by_similarity() {
        let ws = tmp_ws("search");
        let ws_str = ws.to_string_lossy().to_string();
        fs::write(ws.join("auth.rs"), "fn login() {}\nfn logout() {}\n").unwrap();
        fs::write(ws.join("math.rs"), "fn add() {}\nfn sub() {}\n").unwrap();

        let entries = vec![
            StoredInput {
                hash: "h1".into(),
                vector: vec![1.0, 0.0, 0.0],
            },
            StoredInput {
                hash: "h2".into(),
                vector: vec![0.0, 1.0, 0.0],
            },
        ];
        let all = vec![at("auth.rs", 1, 2, "h1"), at("math.rs", 1, 2, "h2")];
        let stats = store(ws_str.clone(), "mock:test".into(), entries, all).unwrap();
        assert_eq!(stats.chunks, 2);
        assert_eq!(stats.files, 2);
        assert_eq!(stats.dim, 3);

        let hits = rag_search(ws_str.clone(), vec![0.9, 0.1, 0.0], Some(2)).unwrap();
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].path, "auth.rs");
        assert!(hits[0].score > hits[1].score);
        assert!(hits[0].snippet.contains("login"));

        let stats2 = store(
            ws_str.clone(),
            "mock:test".into(),
            vec![],
            vec![at("auth.rs", 1, 2, "h1")],
        )
        .unwrap();
        assert_eq!(stats2.chunks, 1);

        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn a_damaged_index_is_moved_aside_and_rebuilt() {
        let ws = tmp_ws("corrupt");
        let ws_str = ws.to_string_lossy().to_string();
        let p = meta_path(&ws_str);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, "{\"model\": \"m\", \"entr").unwrap();

        assert_eq!(rag_stats(ws_str.clone()).unwrap().chunks, 0);
        assert!(!p.exists());
        let aside = p.with_extension("json.corrupt");
        assert!(aside.exists(), "the damaged index should be kept aside");

        let entries = vec![StoredInput {
            hash: "h".into(),
            vector: vec![1.0, 0.0],
        }];
        assert_eq!(
            store(
                ws_str.clone(),
                "m".into(),
                entries,
                vec![at("a.rs", 1, 1, "h")]
            )
            .unwrap()
            .chunks,
            1
        );

        rag_clear(ws_str).unwrap();
        let _ = fs::remove_file(&aside);
        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn a_cached_index_is_reread_when_the_file_changes() {
        let ws = tmp_ws("cache");
        let ws_str = ws.to_string_lossy().to_string();
        let one = vec![StoredInput {
            hash: "h1".into(),
            vector: vec![1.0, 0.0],
        }];
        store(
            ws_str.clone(),
            "m".into(),
            one,
            vec![at("a.rs", 1, 1, "h1")],
        )
        .unwrap();
        let first = load_index(&ws_str);
        assert!(
            Arc::ptr_eq(&first, &load_index(&ws_str)),
            "with no changes the in-memory index is reused"
        );

        // Another window rewrites meta.json: the size changes, so it is read again.
        let other = Meta {
            version: META_VERSION,
            model: "m".into(),
            dim: 2,
            entries: vec![at("a.rs", 1, 1, "h1"), at("b.rs", 1, 1, "h1")],
        };
        fs::write(meta_path(&ws_str), serde_json::to_vec(&other).unwrap()).unwrap();
        assert_eq!(load_index(&ws_str).entries.len(), 2);

        rag_clear(ws_str.clone()).unwrap();
        assert_eq!(load_index(&ws_str).entries.len(), 0);
        let _ = fs::remove_dir_all(&ws);
    }

    fn at(path: &str, start: usize, end: usize, hash: &str) -> ChunkRef {
        ChunkRef {
            path: path.into(),
            start_line: start,
            end_line: end,
            hash: hash.into(),
        }
    }

    fn vector(hash: &str, v: Vec<f32>) -> StoredInput {
        StoredInput {
            hash: hash.into(),
            vector: v,
        }
    }

    #[test]
    fn a_moved_file_keeps_its_vectors_under_the_new_path() {
        let ws = tmp_ws("moved");
        let ws_str = ws.to_string_lossy().to_string();
        fs::write(ws.join("new.rs"), "fn login() {}\n").unwrap();
        store(
            ws_str.clone(),
            "m".into(),
            vec![vector("h1", vec![1.0, 0.0])],
            vec![at("old.rs", 1, 1, "h1")],
        )
        .unwrap();
        // old.rs became new.rs: same text, nothing to embed again.
        let stats = store(
            ws_str.clone(),
            "m".into(),
            vec![],
            vec![at("new.rs", 1, 1, "h1")],
        )
        .unwrap();
        let hits = rag_search(ws_str.clone(), vec![1.0, 0.0], None).unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(stats.chunks, 1);
        assert_eq!(hits[0].path, "new.rs");
        assert!(hits[0].snippet.contains("login"), "{}", hits[0].snippet);
    }

    #[test]
    fn the_same_text_in_two_files_is_found_in_both() {
        let ws = tmp_ws("dup");
        let ws_str = ws.to_string_lossy().to_string();
        let stats = store(
            ws_str.clone(),
            "m".into(),
            vec![vector("h1", vec![1.0, 0.0])],
            vec![at("a.rs", 1, 1, "h1"), at("b.rs", 5, 5, "h1")],
        )
        .unwrap();
        let paths: Vec<String> = load_index(&ws_str)
            .entries
            .iter()
            .map(|e| e.path.clone())
            .collect();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(stats.files, 2);
        assert_eq!(paths, ["a.rs", "b.rs"]);
    }

    #[test]
    fn a_deleted_files_chunks_leave_the_index() {
        let ws = tmp_ws("deleted");
        let ws_str = ws.to_string_lossy().to_string();
        store(
            ws_str.clone(),
            "m".into(),
            vec![vector("h1", vec![1.0, 0.0]), vector("h2", vec![0.0, 1.0])],
            vec![at("a.rs", 1, 1, "h1"), at("gone.rs", 1, 1, "h2")],
        )
        .unwrap();
        let stats = store(
            ws_str.clone(),
            "m".into(),
            vec![],
            vec![at("a.rs", 1, 1, "h1")],
        )
        .unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!((stats.chunks, stats.files), (1, 1));
    }

    #[test]
    fn a_new_embeddings_model_starts_a_new_index_with_its_own_size() {
        let ws = tmp_ws("model");
        let ws_str = ws.to_string_lossy().to_string();
        fs::write(ws.join("a.rs"), "fn a() {}\n").unwrap();
        store(
            ws_str.clone(),
            "old".into(),
            vec![vector("h1", vec![1.0, 0.0])],
            vec![at("a.rs", 1, 1, "h1")],
        )
        .unwrap();
        let stats = store(
            ws_str.clone(),
            "new".into(),
            vec![vector("h1", vec![0.0, 0.0, 1.0])],
            vec![at("a.rs", 1, 1, "h1")],
        )
        .unwrap();
        let found = rag_search(ws_str.clone(), vec![0.0, 0.0, 1.0], None);
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(
            (stats.model.as_str(), stats.dim, stats.chunks),
            ("new", 3, 1)
        );
        assert_eq!(found.unwrap().len(), 1);
    }

    #[test]
    fn vectors_of_another_size_under_the_same_name_start_a_new_index() {
        let ws = tmp_ws("resized");
        let ws_str = ws.to_string_lossy().to_string();
        store(
            ws_str.clone(),
            "m".into(),
            vec![vector("h1", vec![1.0, 0.0]), vector("h2", vec![0.0, 1.0])],
            vec![at("a.rs", 1, 1, "h1"), at("b.rs", 1, 1, "h2")],
        )
        .unwrap();
        let stats = store(
            ws_str.clone(),
            "m".into(),
            vec![vector("h1", vec![0.0, 0.0, 1.0])],
            vec![at("a.rs", 1, 1, "h1"), at("b.rs", 1, 1, "h2")],
        )
        .unwrap();
        let found = rag_search(ws_str.clone(), vec![0.0, 0.0, 1.0], None);
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        // b.rs has no vector of the new size yet: the next pass sends its text again.
        assert_eq!((stats.dim, stats.chunks), (3, 1));
        assert_eq!(found.unwrap().len(), 1);
    }

    #[test]
    fn collecting_leaves_out_the_text_of_chunks_already_indexed() {
        let ws = tmp_ws("known");
        let ws_str = ws.to_string_lossy().to_string();
        fs::write(ws.join("a.rs"), "fn a() {}\n").unwrap();
        fs::write(ws.join("b.rs"), "fn b() {}\n").unwrap();
        let first = rag_collect_chunks(ws_str.clone(), None, Some("m".into())).unwrap();
        assert!(first.iter().all(|c| !c.known && !c.text.is_empty()));
        let a = first.iter().find(|c| c.path == "a.rs").unwrap();
        let refs: Vec<ChunkRef> = first
            .iter()
            .map(|c| at(&c.path, c.start_line, c.end_line, &c.hash))
            .collect();
        store(
            ws_str.clone(),
            "m".into(),
            vec![vector(&a.hash, vec![1.0, 0.0])],
            refs,
        )
        .unwrap();

        fs::write(ws.join("b.rs"), "fn b2() {}\n").unwrap();
        let again = rag_collect_chunks(ws_str.clone(), None, Some("m".into())).unwrap();
        let other_model = rag_collect_chunks(ws_str.clone(), None, Some("other".into())).unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        let a2 = again.iter().find(|c| c.path == "a.rs").unwrap();
        let b2 = again.iter().find(|c| c.path == "b.rs").unwrap();
        assert!(
            a2.known && a2.text.is_empty(),
            "a known chunk's text crossed over"
        );
        assert!(!b2.known && b2.text.contains("b2"));
        assert!(other_model.iter().all(|c| !c.known && !c.text.is_empty()));
    }

    #[test]
    fn an_old_json_index_is_migrated_keeping_its_vectors() {
        let ws = tmp_ws("legacy");
        let ws_str = ws.to_string_lossy().to_string();
        fs::write(ws.join("a.rs"), "fn login() {}\n").unwrap();
        let dir = rag_dir(&ws_str);
        fs::create_dir_all(&dir).unwrap();
        let legacy = json!({
            "model": "m",
            "dim": 2,
            "entries": [
                { "path": "a.rs", "startLine": 1, "endLine": 1, "hash": "h1", "vector": [1.0, 0.0] },
                { "path": "b.rs", "startLine": 1, "endLine": 1, "hash": "h2", "vector": [0.0, 1.0] },
            ],
        });
        fs::write(dir.join(LEGACY_FILE), legacy.to_string()).unwrap();

        let stats = rag_stats(ws_str.clone()).unwrap();
        let migrated = !dir.join(LEGACY_FILE).exists() && dir.join(VECTORS_FILE).exists();
        let hits = rag_search(ws_str.clone(), vec![1.0, 0.0], Some(1)).unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!((stats.chunks, stats.files, stats.dim), (2, 2, 2));
        assert!(stats.exists && migrated);
        assert_eq!(hits[0].path, "a.rs");
    }

    #[test]
    fn a_save_appends_only_the_new_vectors() {
        let ws = tmp_ws("append");
        let ws_str = ws.to_string_lossy().to_string();
        let bin = rag_dir(&ws_str).join(VECTORS_FILE);
        store(
            ws_str.clone(),
            "m".into(),
            vec![vector("h1", vec![1.0, 0.0])],
            vec![at("a.rs", 1, 1, "h1")],
        )
        .unwrap();
        let before = fs::read(&bin).unwrap();
        let stats = store(
            ws_str.clone(),
            "m".into(),
            vec![vector("h1", vec![1.0, 0.0]), vector("h2", vec![0.0, 1.0])],
            vec![at("a.rs", 1, 1, "h1"), at("b.rs", 1, 1, "h2")],
        )
        .unwrap();
        let after = fs::read(&bin).unwrap();
        // A record cut short at the end (a crash mid-append) is ignored and then overwritten.
        let mut torn = after.clone();
        torn.extend_from_slice(&[2, 0, b'h']);
        fs::write(&bin, &torn).unwrap();
        let reread = load_index(&ws_str);
        let again = store(
            ws_str.clone(),
            "m".into(),
            vec![vector("h3", vec![1.0, 1.0])],
            vec![at("c.rs", 1, 1, "h3")],
        );
        let last = fs::read(&bin).unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(stats.chunks, 2);
        assert!(after.starts_with(&before));
        assert_eq!(
            after.len() - before.len(),
            2 + 2 + 2 * 4,
            "only h2 was added"
        );
        assert_eq!((reread.count, reread.bin_len), (2, after.len() as u64));
        assert_eq!(again.unwrap().chunks, 1);
        assert!(last.starts_with(&after) && last.len() == after.len() + 2 + 2 + 2 * 4);
    }

    #[test]
    fn a_mostly_unused_vectors_file_is_compacted() {
        let ws = tmp_ws("compact");
        let ws_str = ws.to_string_lossy().to_string();
        let many = COMPACT_MIN + 10;
        let vectors = (0..many)
            .map(|i| vector(&format!("h{i}"), vec![1.0, i as f32]))
            .collect();
        let refs = (0..many)
            .map(|i| at("a.rs", i + 1, i + 1, &format!("h{i}")))
            .collect();
        store(ws_str.clone(), "m".into(), vectors, refs).unwrap();
        let stats = store(
            ws_str.clone(),
            "m".into(),
            vec![],
            vec![at("a.rs", 1, 1, "h0")],
        )
        .unwrap();
        let idx = load_index(&ws_str);
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(stats.chunks, 1);
        assert_eq!(idx.count, 1, "the unused vectors were dropped");
    }

    #[test]
    fn an_unchanged_local_file_isnt_read_again() {
        let ws = tmp_ws("local-seen");
        let ws_str = ws.to_string_lossy().to_string();
        let file = ws.join("a.rs");
        fs::write(&file, "fn a() {}\n").unwrap();
        let first = rag_collect_chunks(ws_str.clone(), None, Some("m".into())).unwrap();
        let refs: Vec<ChunkRef> = first
            .iter()
            .map(|c| at(&c.path, c.start_line, c.end_line, &c.hash))
            .collect();
        let vectors = first
            .iter()
            .map(|c| vector(&c.hash, vec![1.0, 0.0]))
            .collect();
        store(ws_str.clone(), "m".into(), vectors, refs).unwrap();

        // Same size and modification time: the kept chunks are used, so the new text isn't seen.
        let mtime = fs::metadata(&file).unwrap().modified().unwrap();
        fs::write(&file, "fn b() {}\n").unwrap();
        fs::File::options()
            .write(true)
            .open(&file)
            .unwrap()
            .set_modified(mtime)
            .unwrap();
        let cached = rag_collect_chunks(ws_str.clone(), None, Some("m".into())).unwrap();
        // Another model has none of those vectors: the file is read again.
        let other = rag_collect_chunks(ws_str.clone(), None, Some("other".into())).unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(cached.len(), 1);
        assert!(cached[0].known && cached[0].hash == first[0].hash);
        assert_eq!(other[0].text, "fn b() {}");
    }

    #[test]
    fn a_pass_saves_without_sending_its_chunks_again() {
        let ws = tmp_ws("pass");
        let ws_str = ws.to_string_lossy().to_string();
        let text: String = (1..=120).map(|n| format!("line {n}\r\n")).collect();
        fs::write(ws.join("a.rs"), text).unwrap();
        let chunks = rag_collect_chunks(ws_str.clone(), None, Some("m".into())).unwrap();
        assert!(chunks.len() >= 2, "one file, several chunks");
        let (first, rest) = chunks.split_at(1);
        let one = |c: &Chunk| vector(&c.hash, vec![1.0, 0.0]);
        // A partial save, then the last one: both read where the chunks are from the pass.
        let partial =
            rag_store(ws_str.clone(), "m".into(), vec![one(&first[0])], None, None).unwrap();
        let last = rag_store(
            ws_str.clone(),
            "m".into(),
            rest.iter().map(one).collect(),
            None,
            Some(true),
        )
        .unwrap();
        let after = rag_store(ws_str.clone(), "m".into(), vec![], None, Some(true));
        // Two hits in one file, each with its own lines and no `\r`.
        let hits = rag_search(ws_str.clone(), vec![1.0, 0.0], Some(2)).unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(partial.chunks, 1);
        assert_eq!(last.chunks, chunks.len());
        assert!(after.is_err(), "the last save ended the pass");
        assert_eq!(hits.len(), 2);
        for h in &hits {
            let lines: Vec<&str> = h.snippet.lines().collect();
            assert_eq!(lines.len(), h.end_line - h.start_line + 1);
            assert_eq!(lines[0], format!("line {}", h.start_line));
            assert!(!h.snippet.contains('\r'));
        }
    }

    /// A made-up private key, put together here so no scanner takes it for a real one.
    fn private_key(lines: usize) -> String {
        let body = "Zx9Kq2Lm7Pw4Rt8Vn3Bc6Yd1Hf5Gj0SaQwErTyUiZx9Kq2Lm7Pw4Rt8Vn3Bc6Yd1\n";
        let kind = "PRIVATE KEY";
        format!(
            "-----BEGIN {kind}-----\n{}-----END {kind}-----\n",
            body.repeat(lines)
        )
    }

    #[test]
    fn no_secret_leaves_in_a_chunk_also_one_cut_in_two() {
        let text = format!("{}{}after\n", "line\n".repeat(40), private_key(60));
        let (mut sent, mut raw) = (Vec::new(), Vec::new());
        chunk_to_send("notes.txt", &text, &mut sent);
        chunk_file("notes.txt", &text, &mut raw);
        assert!(sent.len() > 2, "the key spans several chunks");
        assert!(raw.iter().filter(|c| c.text.contains("Zx9Kq2")).count() > 1);
        assert!(sent.iter().all(|c| !c.text.contains("Zx9Kq2")));
        let places = |cs: &[Chunk]| -> Vec<(usize, usize)> {
            cs.iter().map(|c| (c.start_line, c.end_line)).collect()
        };
        assert_eq!(
            places(&sent),
            places(&raw),
            "both indexes share their chunks"
        );

        // A remote project's files are cut here too.
        let remote = [text_file("config.ts", 1, "const password = \"hunter2\";\n")];
        let (chunks, _) = chunks_from_walk(&remote, ROOT, &SeenFiles::new());
        assert_eq!(chunks[0].text, "const password = \"[redacted]\";");
        assert_eq!(
            rag_query_text("password=hunter2".into()),
            "password=[redacted]"
        );
    }

    #[test]
    fn an_index_from_before_masking_embeds_only_the_chunks_with_secrets_again() {
        let ws = tmp_ws("unmasked");
        let ws_str = ws.to_string_lossy().to_string();
        let files = [
            ("a.ts", "export const a = 1;\n"),
            ("config.ts", "export const password = \"hunter2\";\n"),
        ];
        // As the previous version left it: raw chunks with their vectors, and its list of files.
        let mut old = Vec::new();
        let mut seen = SeenFiles::new();
        for (name, text) in files {
            fs::write(ws.join(name), text).unwrap();
            let first = old.len();
            chunk_file(name, text, &mut old);
            let meta = fs::metadata(ws.join(name)).unwrap();
            seen.insert(
                name.into(),
                SeenFile {
                    mtime: mtime_nanos(&meta),
                    size: meta.len(),
                    chunks: old[first..].iter().map(SeenChunk::from).collect(),
                },
            );
        }
        let refs = old
            .iter()
            .map(|c| at(&c.path, c.start_line, c.end_line, &c.hash))
            .collect();
        let vectors = old.iter().map(|c| vector(&c.hash, vec![1.0, 0.0]));
        store(ws_str.clone(), "m".into(), vectors.collect(), refs).unwrap();
        save_seen_files(&ws_str, "local-files-v2.json", &seen);

        let chunks = rag_collect_chunks(ws_str.clone(), None, Some("m".into())).unwrap();
        let old_list = rag_dir(&ws_str).join("local-files-v2.json").exists();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        let new: Vec<&Chunk> = chunks.iter().filter(|c| !c.known).collect();
        assert_eq!(chunks.len(), 2);
        assert_eq!(new.len(), 1, "a.ts keeps its vector");
        assert_eq!(new[0].path, "config.ts");
        assert_eq!(new[0].text, "export const password = \"[redacted]\";");
        assert!(!old_list);
    }

    #[test]
    fn search_rejects_dim_mismatch() {
        let ws = tmp_ws("dim");
        let ws_str = ws.to_string_lossy().to_string();
        let entries = vec![StoredInput {
            hash: "h".into(),
            vector: vec![1.0, 0.0],
        }];
        store(
            ws_str.clone(),
            "m".into(),
            entries,
            vec![at("a.rs", 1, 1, "h")],
        )
        .unwrap();
        assert!(rag_search(ws_str.clone(), vec![1.0, 0.0, 0.0], None).is_err());
        let _ = fs::remove_dir_all(&ws);
    }

    const ROOT: &str = "/home/me/app/";

    fn text_file(name: &str, mtime: u64, text: &str) -> serde_json::Value {
        json!({ "path": format!("{ROOT}{name}"), "mtime": mtime, "size": text.len(), "text": text })
    }

    fn refs(chunks: &[Chunk]) -> Vec<(String, usize, usize, String)> {
        chunks
            .iter()
            .map(|c| (c.path.clone(), c.start_line, c.end_line, c.hash.clone()))
            .collect()
    }

    #[test]
    fn a_remote_file_that_didnt_change_isnt_sent_again() {
        let a = "export const a = 1;\n".repeat(70);
        let first = [text_file("src/a.ts", 10, &a), text_file("b.ts", 20, "b\n")];
        let (chunks, seen) = chunks_from_walk(&first, ROOT, &SeenFiles::new());
        assert_eq!(chunks.len(), 3, "a.ts in two chunks and b.ts in one");
        assert_eq!(seen.len(), 2);

        // Nothing is offered as known while its vectors aren't in the index.
        assert!(known_for_helper(&seen, &HashSet::new()).is_empty());
        let indexed: HashSet<String> = chunks.iter().map(|c| c.hash.clone()).collect();
        let mut offered = known_for_helper(&seen, &indexed);
        offered.sort_by_key(|k| k["path"].as_str().unwrap().to_string());
        assert_eq!(
            offered,
            [
                json!({ "path": format!("{ROOT}b.ts"), "mtime": 20, "size": 2 }),
                json!({ "path": format!("{ROOT}src/a.ts"), "mtime": 10, "size": a.len() }),
            ]
        );

        // The helper says a.ts didn't change and sends b.ts's new text.
        let second = [
            json!({ "path": format!("{ROOT}src/a.ts"), "mtime": 10, "size": a.len(), "unchanged": true }),
            text_file("b.ts", 21, "b changed\n"),
        ];
        let (again, seen2) = chunks_from_walk(&second, ROOT, &seen);
        let a_before: Vec<_> = refs(&chunks)
            .into_iter()
            .filter(|c| c.0 == "src/a.ts")
            .collect();
        let a_after: Vec<_> = refs(&again)
            .into_iter()
            .filter(|c| c.0 == "src/a.ts")
            .collect();
        assert_eq!(a_after, a_before);
        assert!(again
            .iter()
            .filter(|c| c.path == "src/a.ts")
            .all(|c| c.text.is_empty()));
        let b = again.iter().find(|c| c.path == "b.ts").unwrap();
        assert_eq!(b.text, "b changed");
        assert_eq!(seen2[&format!("{ROOT}b.ts")].mtime, 21);

        // A file that is gone is forgotten.
        let (_, seen3) = chunks_from_walk(&second[..1], ROOT, &seen2);
        assert_eq!(seen3.len(), 1);
    }

    #[test]
    fn an_older_helper_still_indexes_everything() {
        // It ignores `known` and sends every text, with no size: nothing is kept to offer later.
        let old = [json!({ "path": format!("{ROOT}a.ts"), "mtime": 10, "text": "a\n" })];
        let (chunks, seen) = chunks_from_walk(&old, ROOT, &SeenFiles::new());
        assert_eq!(chunks.len(), 1);
        assert_eq!(chunks[0].text, "a");
        assert!(seen.is_empty());
        // An `unchanged` for a file this side never kept can't be cut: it's skipped.
        let odd =
            [json!({ "path": format!("{ROOT}x.ts"), "mtime": 1, "size": 1, "unchanged": true })];
        assert!(chunks_from_walk(&odd, ROOT, &SeenFiles::new()).0.is_empty());
    }
}
