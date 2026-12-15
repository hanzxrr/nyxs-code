use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

use serde::{Deserialize, Serialize};

use crate::agent::text_io::write_atomic;

mod embed;
mod vectors;

use vectors::{push_record, Query, Vectors, VECTORS_FILE};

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

/// The lock files package managers write whose name doesn't end in `.lock` (those are in
/// `IGNORED_EXTS`). Thousands of lines of versions and checksums: their meaning is never what
/// someone asks for. Only the semantic index leaves them out, so a package's exact name is still
/// found in them by its words.
const GENERATED_LOCKS: &[&str] = &[
    "package-lock.json",
    "npm-shrinkwrap.json",
    "pnpm-lock.yaml",
    "packages.lock.json",
    "gradle.lockfile",
    "go.sum",
    "package.resolved",
    ".terraform.lock.hcl",
];

/// Whether the semantic index leaves a file out by its name.
fn has_no_meaning(path: &Path) -> bool {
    has_ignored_ext(path)
        || path
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| GENERATED_LOCKS.contains(&n.to_ascii_lowercase().as_str()))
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

#[derive(Clone)]
pub struct Chunk {
    pub path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub hash: String,
    /// Empty for a `known` chunk: only new text has to be embedded.
    pub text: String,
    /// What is embedded before `text`: its path and the names it defines (`chunker::header`).
    /// Not part of `hash`, so a file that moves keeps its vectors; empty with `text`.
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

impl From<&Chunk> for ChunkRef {
    fn from(c: &Chunk) -> Self {
        ChunkRef {
            path: c.path.clone(),
            start_line: c.start_line,
            end_line: c.end_line,
            hash: c.hash.clone(),
        }
    }
}

/// A new vector, by the hash of its text: where that text is comes with `current` (`save`).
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
/// - `vectors.bin`: a header (dim and model) and then one record per vector (hash length as `u16`,
///   the hash, `dim` little-endian `f32`). New vectors are appended, so a save writes only what's
///   new; it is rewritten whole only for another model or when too much of it is no longer used
///   (`COMPACT_SPARE`). Memory only has a smaller copy of them (`Vectors`).
/// - `meta.json`: the model, dim and where each chunk is with the hash of its vector.
///
/// A crash between the two writes leaves vectors no entry uses (harmless) or entries whose
/// vector isn't there (dropped on load, embedded again on the next pass).
#[derive(Default, Clone)]
struct Index {
    model: String,
    dim: usize,
    entries: Vec<IndexEntry>,
    /// Every vector in `vectors.bin`, used or not.
    vectors: Vectors,
    /// `vectors.bin` matches this model and dim, so new vectors can be appended to it.
    bin_ok: bool,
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
/// Held by the Nyxs that is saving; always empty.
const LOCK_FILE: &str = "index.lock";
/// The index before `vectors.bin`, migrated on first load.
const LEGACY_FILE: &str = "index.json";
const META_VERSION: u32 = 2;
/// Below this many vectors `vectors.bin` is never compacted: rewriting it would cost more than
/// the space it frees.
const COMPACT_MIN: usize = 1024;
/// `vectors.bin` is compacted once one in this many of its vectors isn't used. The unused ones
/// cost disk and memory, but they are also what saves embedding again the text of a branch left
/// for a while, so some stay.
const COMPACT_SPARE: usize = 5;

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
    used: Instant,
}

static CACHE: OnceLock<Mutex<HashMap<PathBuf, Cached>>> = OnceLock::new();

fn cache() -> std::sync::MutexGuard<'static, HashMap<PathBuf, Cached>> {
    CACHE
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// An index takes tens of megabytes of memory (38 for this project's 13,000 chunks), so one
/// nobody has used for this long is let go: reading it again takes a fraction of a second.
const IDLE: Duration = Duration::from_secs(10 * 60);

fn drop_idle<V>(all: &mut HashMap<impl Eq + std::hash::Hash, V>, used: impl Fn(&V) -> Instant) {
    all.retain(|_, v| used(v).elapsed() < IDLE);
}

/// Lets go of the indexes and the passes left idle, from a thread that lasts while there are any.
fn watch_idle() {
    static WATCHING: AtomicBool = AtomicBool::new(false);
    if WATCHING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(|| loop {
        std::thread::sleep(Duration::from_secs(60));
        let (mut passes, mut indexes) = (passes(), cache());
        // A pass whose page was reloaded, or whose user signed out, before its end.
        drop_idle(&mut passes, |p| p.used);
        drop_idle(&mut indexes, |c| c.used);
        if passes.is_empty() && indexes.is_empty() {
            // Said with both held: whoever adds one next starts another watch.
            WATCHING.store(false, Ordering::SeqCst);
            return;
        }
    });
}

fn file_stamp(p: &Path) -> Option<Stamp> {
    let meta = fs::metadata(p).ok()?;
    Some((meta.len(), meta.modified().ok()))
}

/// The entries for `current` that have a vector, once per place.
fn entries_for(current: &[ChunkRef], vectors: &Vectors) -> Vec<IndexEntry> {
    let mut seen = std::collections::HashSet::new();
    current
        .iter()
        .filter_map(|c| {
            let slot = vectors.slot(&c.hash)?;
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

/// The index for a search, which goes on without one it can't read now.
fn load_index(workspace: &str) -> Arc<Index> {
    read_index(workspace).unwrap_or_else(|e| {
        log::warn!("[rag] {e}");
        Default::default()
    })
}

/// The project's index, empty when it has none. One that is there but can't be read (an antivirus
/// holds it, the disk fails) is an error: taken as empty, the pass would embed the whole project
/// again and its save would write over every vector there was.
fn read_index(workspace: &str) -> Result<Arc<Index>, String> {
    let dir = rag_dir(workspace);
    let meta_p = dir.join(META_FILE);
    let unreadable = |p: &Path, e: std::io::Error| format!("Couldn't read {}: {e}", p.display());
    let meta_stamp = match fs::metadata(&meta_p) {
        Ok(m) => (m.len(), m.modified().ok()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            cache().remove(&meta_p);
            return Ok(migrate_legacy(&dir).unwrap_or_default());
        }
        Err(e) => return Err(unreadable(&meta_p, e)),
    };
    let bin_p = dir.join(VECTORS_FILE);
    let bin_stamp = file_stamp(&bin_p);
    if let Some(c) = cache().get_mut(&meta_p) {
        if c.meta == meta_stamp && c.bin == bin_stamp {
            c.used = Instant::now();
            return Ok(c.index.clone());
        }
    }
    let meta = match fs::read(&meta_p).map(|raw| serde_json::from_slice::<Meta>(&raw)) {
        Ok(Ok(m)) => m,
        Ok(Err(e)) => {
            move_aside(&meta_p, &e);
            cache().remove(&meta_p);
            return Ok(Default::default());
        }
        Err(e) => return Err(unreadable(&meta_p, e)),
    };
    let mut idx = Index {
        model: meta.model,
        dim: meta.dim,
        ..Default::default()
    };
    match fs::File::open(&bin_p) {
        Ok(f) => {
            let len = bin_stamp.map_or(0, |(len, _)| len);
            let read = Vectors::read(f, len, &idx.model, idx.dim);
            if let Some(vectors) = read.map_err(|e| unreadable(&bin_p, e))? {
                idx.vectors = vectors;
                idx.bin_ok = true;
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(unreadable(&bin_p, e)),
    }
    idx.entries = entries_for(&meta.entries, &idx.vectors);
    let index = Arc::new(idx);
    let cached = Cached {
        meta: meta_stamp,
        bin: bin_stamp,
        index: index.clone(),
        used: Instant::now(),
    };
    cache().insert(meta_p, cached);
    watch_idle();
    Ok(index)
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
                    used: Instant::now(),
                },
            );
            watch_idle();
        }
        None => {
            cache().remove(&meta_p);
        }
    }
    index
}

/// An index with only the vectors `current` uses, and the `vectors.bin` that holds them. They come
/// from `lookup` as the service gave them: the copies in memory can't be written.
fn build_whole<'a>(
    model: &str,
    dim: usize,
    current: &[ChunkRef],
    lookup: impl Fn(&str) -> Option<&'a [f32]>,
) -> (Index, Vec<u8>) {
    let mut vectors = Vectors::new(model, dim);
    let mut bin = vectors::header(model, dim);
    for c in current {
        if vectors.slot(&c.hash).is_some() {
            continue;
        }
        let Some(v) = lookup(&c.hash).filter(|v| v.len() == dim) else {
            continue;
        };
        push_record(&mut bin, &c.hash, v);
        vectors.add(&c.hash, v);
    }
    let idx = Index {
        model: model.to_string(),
        dim,
        entries: entries_for(current, &vectors),
        vectors,
        bin_ok: true,
    };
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

/// How long a save waits for another Nyxs (the installed one and the one in development, say) to
/// end its own on the same project. One takes well under a second.
const LOCK_WAIT: Duration = Duration::from_secs(30);

/// Keeps other processes from saving this index while the returned file is open. What's read
/// before having it may be old: another Nyxs could write the files anew meanwhile. `None` where
/// the disk has no locks, as it always was there.
fn lock_index(dir: &Path) -> Result<Option<fs::File>, String> {
    fs::create_dir_all(dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    let p = dir.join(LOCK_FILE);
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(&p)
        .map_err(|e| format!("Couldn't open {}: {e}", p.display()))?;
    let deadline = Instant::now() + LOCK_WAIT;
    loop {
        match file.try_lock() {
            Ok(()) => return Ok(Some(file)),
            Err(fs::TryLockError::WouldBlock) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(fs::TryLockError::WouldBlock) => {
                return Err("Another Nyxs is still saving this project's index.".into())
            }
            Err(fs::TryLockError::Error(e)) => {
                log::warn!("[rag] saving without a lock on {}: {e}", p.display());
                return Ok(None);
            }
        }
    }
}

/// Adds records at the end of `vectors.bin`, after its last whole one.
fn append_vectors(dir: &Path, at: u64, records: &[u8]) -> Result<(), String> {
    use std::io::{Seek, SeekFrom};
    let p = dir.join(VECTORS_FILE);
    let fail = |e: std::io::Error| format!("Couldn't append to {}: {e}", p.display());
    let mut f = fs::OpenOptions::new().write(true).open(&p).map_err(fail)?;
    // Shorter than it was read: past its end, the records would follow a hole that can't be read.
    if f.metadata().map_err(fail)?.len() < at {
        return Err(format!("{} changed while saving", p.display()));
    }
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
fn known_hashes(workspace: &str, model: &str) -> Result<std::collections::HashSet<String>, String> {
    let idx = read_index(workspace)?;
    Ok(if idx.model == model {
        idx.vectors.hashes().cloned().collect()
    } else {
        Default::default()
    })
}

/// Marks the chunks already in the index and drops their text.
fn mark_known(chunks: &mut [Chunk], known: &std::collections::HashSet<String>) {
    for c in chunks.iter_mut().filter(|c| known.contains(&c.hash)) {
        c.known = true;
        c.text = String::new();
        c.context = String::new();
    }
}

/// How many texts go in each request.
const EMBED_BATCH: usize = 64;
/// How many new vectors are saved at a time: a batch that fails later loses only what came after
/// the last save, not the whole pass.
const STORE_EVERY: usize = 512;

/// A project's indexing pass in progress. The window asks for each batch (`rag_pass_embed`), as it
/// has the session and the progress bar, but texts and vectors stay here: turning them to and
/// from JSON froze it for up to a quarter of a second.
struct Pass {
    id: u64,
    /// The model it embeds for.
    model: String,
    /// Where every chunk of the project is, for the pass's saves.
    chunks: Arc<Vec<ChunkRef>>,
    /// What's left to embed: the hash of each new text and the text as it's sent.
    todo: VecDeque<(String, String)>,
    /// How many `todo` had at the start.
    total: usize,
    /// Vectors that came and aren't saved yet.
    ready: Vec<StoredInput>,
    used: Instant,
}

/// By workspace. A newer pass on the same project takes the place of the one there, whose next
/// step then fails; a pass leaves with its last save or its first failure.
static PASSES: OnceLock<Mutex<HashMap<String, Pass>>> = OnceLock::new();

fn passes() -> std::sync::MutexGuard<'static, HashMap<String, Pass>> {
    PASSES
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

const NO_PASS: &str = "No indexing pass in progress for this project: index again.";

/// Runs `f` on the project's pass while it's still the one numbered `id`.
fn with_pass<T>(workspace: &str, id: u64, f: impl FnOnce(&mut Pass) -> T) -> Result<T, String> {
    passes()
        .get_mut(workspace)
        .filter(|p| p.id == id)
        .map(|p| {
            p.used = Instant::now();
            f(p)
        })
        .ok_or_else(|| NO_PASS.into())
}

fn end_pass(workspace: &str, id: u64) -> Option<Pass> {
    let mut all = passes();
    if all.get(workspace)?.id != id {
        return None;
    }
    all.remove(workspace)
}

/// The project's chunks as they are now; those already in the index for `model` come without
/// their text (`known`).
pub(crate) fn collect_chunks(
    workspace: &str,
    max_file_bytes: Option<u64>,
    model: &str,
) -> Result<Vec<Chunk>, String> {
    let known = known_hashes(workspace, model)?;
    let mut chunks = collect(workspace, max_file_bytes, &known)?;
    mark_known(&mut chunks, &known);
    Ok(chunks)
}

#[derive(Serialize)]
pub struct PassStart {
    /// What `rag_pass_embed` and `rag_pass_finish` ask for.
    pub pass: u64,
    /// How many new texts it has to embed.
    pub total: usize,
}

/// Starts an indexing pass: finds the project's chunks and which of them have no vector for
/// `model` yet.
#[tauri::command(async)]
pub fn rag_pass_start(
    workspace: String,
    max_file_bytes: Option<u64>,
    model: String,
) -> Result<PassStart, String> {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let chunks = collect_chunks(&workspace, max_file_bytes, &model)?;
    let refs = chunks.iter().map(ChunkRef::from).collect();
    let mut seen = std::collections::HashSet::new();
    let todo: VecDeque<(String, String)> = chunks
        .into_iter()
        .filter(|c| !c.known && seen.insert(c.hash.clone()))
        .map(|c| {
            if c.context.is_empty() {
                (c.hash, c.text)
            } else {
                (c.hash, format!("{}\n\n{}", c.context, c.text))
            }
        })
        .collect();
    let (id, total) = (NEXT.fetch_add(1, Ordering::Relaxed), todo.len());
    let pass = Pass {
        id,
        model,
        chunks: Arc::new(refs),
        todo,
        total,
        ready: Vec::new(),
        used: Instant::now(),
    };
    passes().insert(workspace, pass);
    watch_idle();
    Ok(PassStart { pass: id, total })
}

/// Embeds the pass's next batch, and saves once enough vectors are waiting (the last ones wait for
/// `rag_pass_finish`). Returns how many texts are embedded so far. The window asks for one batch
/// at a time, each with the session's token of that moment.
#[tauri::command]
pub async fn rag_pass_embed(
    workspace: String,
    pass: u64,
    service: embed::Service,
) -> Result<usize, String> {
    let done = embed_next(&workspace, pass, &service).await;
    if done.is_err() {
        end_pass(&workspace, pass);
    }
    done
}

async fn embed_next(workspace: &str, id: u64, service: &embed::Service) -> Result<usize, String> {
    let (hashes, texts): (Vec<String>, Vec<String>) = with_pass(workspace, id, |p| {
        let n = p.todo.len().min(EMBED_BATCH);
        p.todo.drain(..n).unzip()
    })?;
    if !texts.is_empty() {
        let vectors = embed::embed(service, texts, "passage").await?;
        let new = hashes
            .into_iter()
            .zip(vectors)
            .map(|(hash, vector)| StoredInput { hash, vector });
        with_pass(workspace, id, |p| p.ready.extend(new))?;
    }
    let (embedded, save_now) = with_pass(workspace, id, |p| {
        let due = p.ready.len() >= STORE_EVERY && !p.todo.is_empty();
        let save = due.then(|| {
            (
                p.model.clone(),
                std::mem::take(&mut p.ready),
                p.chunks.clone(),
            )
        });
        (p.total - p.todo.len(), save)
    })?;
    if let Some((model, ready, chunks)) = save_now {
        let workspace = workspace.to_string();
        tauri::async_runtime::spawn_blocking(move || save(&workspace, &model, ready, &chunks))
            .await
            .map_err(|e| e.to_string())??;
    }
    Ok(embedded)
}

/// The pass's last save, also with nothing new: the index follows files that moved or were
/// deleted.
#[tauri::command(async)]
pub fn rag_pass_finish(workspace: String, pass: u64) -> Result<Stats, String> {
    let p = end_pass(&workspace, pass).ok_or(NO_PASS)?;
    save(&workspace, &p.model, p.ready, &p.chunks)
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
        if has_no_meaning(path) || crate::walk::is_secret_file(path) {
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
        let stamp = f["mtime"].as_u64().zip(f["size"].as_u64());
        if has_no_meaning(Path::new(path)) {
            // Kept with no chunks, so the helper doesn't send its text on every pass.
            if let Some((mtime, size)) = stamp {
                let chunks = Vec::new();
                let file = SeenFile {
                    mtime,
                    size,
                    chunks,
                };
                next.insert(path.to_string(), file);
            }
            continue;
        }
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
        if text.is_empty() || looks_binary(text.as_bytes()) {
            continue;
        }
        let first = chunks.len();
        chunk_to_send(rel, text, &mut chunks);
        if let Some((mtime, size)) = stamp {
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
/// file is rewritten whole for another model, or afterwards when too much of it isn't used.
pub(crate) fn save(
    workspace: &str,
    model: &str,
    new_entries: Vec<StoredInput>,
    current: &[ChunkRef],
) -> Result<Stats, String> {
    // Two saves at once would append at the same offset.
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    let _guard = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let dir = rag_dir(workspace);
    let other_nyxs = lock_index(&dir)?;
    let old = read_index(workspace)?;
    // Vectors of another size under the same name mean the service changed models: they start
    // a new index instead of being dropped against the old size, which left it stuck forever.
    let incoming_dim = new_entries.first().map(|e| e.vector.len());
    let same_model =
        old.model == model && incoming_dim.is_none_or(|d| old.dim == 0 || d == old.dim);
    // Read from the files of before `vectors.bin`, which couldn't be written: starting it now with
    // the new vectors alone would leave the others behind.
    if same_model && !old.bin_ok && old.vectors.count() > 0 {
        return Err(format!(
            "Couldn't move the index in {} to its new files",
            dir.display()
        ));
    }
    let in_old = |h: &str| same_model && old.vectors.slot(h).is_some();
    let mut dim = if same_model { old.dim } else { 0 };
    let mut fresh: Vec<(String, Vec<f32>)> = Vec::new();
    let mut fresh_at: HashMap<String, usize> = HashMap::new();
    for e in new_entries {
        if e.hash.len() > u16::MAX as usize || in_old(&e.hash) || fresh_at.contains_key(&e.hash) {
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
        .filter(|h| in_old(h) || fresh_at.contains_key(*h))
        .collect();
    let total = old.vectors.count() + fresh.len();
    let can_append = same_model && old.bin_ok && old.dim == dim && !used.is_empty();
    let too_much_spare = total > COMPACT_MIN && (total - used.len()) * COMPACT_SPARE > total;

    let idx = if !can_append {
        if used.is_empty() {
            dim = 0;
        }
        // Nothing of the old index goes on: it's another model's, has no vectors or none is used.
        let lookup = |h: &str| fresh_at.get(h).map(|&i| fresh[i].1.as_slice());
        let (idx, bin) = build_whole(model, dim, current, lookup);
        persist_whole(&dir, &idx, &bin)?;
        idx
    } else {
        let mut records = Vec::new();
        for (h, v) in &fresh {
            push_record(&mut records, h, v);
        }
        if !records.is_empty() {
            append_vectors(&dir, old.vectors.end(), &records)?;
        }
        // Take the cached index to extend it instead of copying every vector.
        cache().remove(&dir.join(META_FILE));
        let mut idx = Arc::try_unwrap(old).unwrap_or_else(|shared| (*shared).clone());
        idx.vectors.reserve(fresh.len());
        for (h, v) in &fresh {
            idx.vectors.add(h, v);
        }
        idx.entries = entries_for(current, &idx.vectors);
        write_meta(&dir, &idx)?;
        // `meta.json` says where the chunks are by their hash, not by their place in the file, so it
        // goes with the file of before and with the compacted one. Never without the lock: another
        // Nyxs could be adding to the file it replaces.
        if too_much_spare && other_nyxs.is_some() {
            let kept: Vec<(usize, &str)> = idx
                .entries
                .iter()
                .map(|e| (e.slot, e.hash.as_str()))
                .collect();
            if let Err(e) = idx.vectors.compact(&dir, &idx.model, &kept) {
                log::warn!(
                    "[rag] couldn't compact {}, left as it was: {e}",
                    dir.display()
                );
            }
            for e in &mut idx.entries {
                e.slot = idx.vectors.slot(&e.hash).unwrap_or(e.slot);
            }
        }
        idx
    };
    let idx = remember(&dir, idx);
    stats_from(workspace, &idx)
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

/// The vector of a search query, which leaves this PC without its keys and passwords. The search
/// by words, which stays here, uses it as written.
#[tauri::command]
pub async fn rag_query_vector(query: String, service: embed::Service) -> Result<Vec<f32>, String> {
    let text = crate::secrets::mask_text(&query).into_owned();
    let vectors = embed::embed(&service, vec![text], "query").await?;
    vectors.into_iter().next().ok_or_else(|| "no vector".into())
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

/// How many more candidates than asked for are scored again from the file: the copies in memory
/// tell apart all but nearly equal ones, which may swap places around the last.
const RESCORE_EXTRA: usize = 16;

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
    if vector.len() != idx.dim {
        return Err(format!(
            "Query dimension ({}) ≠ index dimension ({}). Did the embeddings model change? Re-index.",
            vector.len(),
            idx.dim
        ));
    }
    let q = Query::new(normalize(vector));
    let mut scored: Vec<(f32, &IndexEntry)> = idx
        .entries
        .iter()
        .filter(|e| keep(&e.path))
        .map(|e| (idx.vectors.score(&q, e.slot), e))
        .collect();
    // Only the best are ordered: picking them is linear, sorting all would be n log n.
    let best_first = |a: &(f32, &IndexEntry), b: &(f32, &IndexEntry)| b.0.total_cmp(&a.0);
    let candidates = n.saturating_add(RESCORE_EXTRA);
    if scored.len() > candidates {
        scored.select_nth_unstable_by(candidates - 1, best_first);
        scored.truncate(candidates);
    }
    let found: Vec<(usize, &str)> = scored
        .iter()
        .map(|(_, e)| (e.slot, e.hash.as_str()))
        .collect();
    match idx.vectors.exact(&rag_dir(workspace), &q, &found) {
        Ok(exact) => {
            for (score, e) in &mut scored {
                *score = exact[&e.slot];
            }
        }
        // Another Nyxs wrote the file anew, or it can't be read now: theirs are close enough.
        Err(e) => log::debug!("[rag] ranking by the vectors in memory: {e}"),
    }
    scored.sort_by(best_first);
    scored.truncate(n);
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
    use super::embed::tests::Fake;
    use super::*;
    use serde_json::json;
    use std::collections::HashSet;

    fn store(
        workspace: String,
        model: String,
        new_entries: Vec<StoredInput>,
        current: Vec<ChunkRef>,
    ) -> Result<Stats, String> {
        save(&workspace, &model, new_entries, &current)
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
        let first = collect_chunks(&ws_str, None, "m").unwrap();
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
        let again = collect_chunks(&ws_str, None, "m").unwrap();
        let other_model = collect_chunks(&ws_str, None, "other").unwrap();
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
        assert_eq!(
            (reread.vectors.count(), reread.vectors.end()),
            (2, after.len() as u64)
        );
        assert_eq!(again.unwrap().chunks, 1);
        assert!(last.starts_with(&after) && last.len() == after.len() + 2 + 2 + 2 * 4);
    }

    /// Puts a folder where `p` is while `f` runs: there, but not a file anyone can read.
    fn while_unreadable(p: &Path, f: impl FnOnce()) {
        let aside = p.with_extension("aside");
        fs::rename(p, &aside).unwrap();
        fs::create_dir(p).unwrap();
        f();
        fs::remove_dir(p).unwrap();
        fs::rename(&aside, p).unwrap();
    }

    #[test]
    fn an_index_that_cant_be_read_now_isnt_started_over() {
        let ws = tmp_ws("unreadable");
        let ws_str = ws.to_string_lossy().to_string();
        fs::write(ws.join("a.txt"), "text\n").unwrap();
        let fake = fake_service(0);
        run_pass(&ws_str, &fake.service()).unwrap();
        let dir = rag_dir(&ws_str);
        let before = fs::read(dir.join(VECTORS_FILE)).unwrap();
        let mut failed = Vec::new();
        for name in [VECTORS_FILE, META_FILE] {
            while_unreadable(&dir.join(name), || {
                cache().remove(&dir.join(META_FILE));
                failed.push(rag_pass_start(ws_str.clone(), None, "m".into()).is_err());
                let new = vec![vector("h2", vec![0.0, 1.0])];
                let saved = store(ws_str.clone(), "m".into(), new, vec![at("b", 1, 1, "h2")]);
                failed.push(saved.is_err());
                // A search still answers, by words only.
                assert!(rag_search(ws_str.clone(), vec![1.0, 0.0], None)
                    .unwrap()
                    .is_empty());
            });
        }
        let after = fs::read(dir.join(VECTORS_FILE)).unwrap();
        let (_, stats) = run_pass(&ws_str, &fake.service()).unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(failed, [true; 4]);
        assert!(before == after, "the vectors were touched");
        assert_eq!(stats.chunks, 1);
        assert_eq!(fake.inputs().len(), 1, "nothing was embedded again");
    }

    #[test]
    fn a_save_waits_for_the_other_nyxs_and_goes_on_from_what_it_left() {
        let ws = tmp_ws("two-nyxs");
        let ws_str = ws.to_string_lossy().to_string();
        let dir = rag_dir(&ws_str);
        let one = |h: &str| vec![vector(h, vec![1.0, 0.0])];
        let both = || {
            vec![
                at("a", 1, 1, "h1"),
                at("b", 1, 1, "h2"),
                at("c", 1, 1, "h3"),
            ]
        };
        let (a, b) = (one("h1"), vec![at("a", 1, 1, "h1"), at("z", 1, 1, "gone")]);
        store(ws_str.clone(), "m".into(), a, b).unwrap();
        store(
            ws_str.clone(),
            "m".into(),
            one("gone"),
            vec![at("z", 1, 1, "gone")],
        )
        .unwrap();

        // The other one has the index: this save waits, with its own copy already in memory.
        let other = lock_index(&dir).unwrap();
        let saving = {
            let (ws_str, new, current) = (ws_str.clone(), one("h3"), both());
            std::thread::spawn(move || store(ws_str, "m".into(), new, current))
        };
        std::thread::sleep(Duration::from_millis(300));
        let waited = !saving.is_finished();
        // It leaves a shorter file, as compacting does: h1 and its own h2, without `gone`.
        let mut bin = vectors::header("m", 2);
        push_record(&mut bin, "h1", &[1.0, 0.0]);
        push_record(&mut bin, "h2", &[0.0, 1.0]);
        fs::write(dir.join(VECTORS_FILE), &bin).unwrap();
        drop(other);
        let stats = saving.join().unwrap().unwrap();
        let after = fs::read(dir.join(VECTORS_FILE)).unwrap();
        cache().remove(&dir.join(META_FILE));
        let reread = load_index(&ws_str);
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert!(waited);
        assert_eq!(stats.chunks, 3, "nobody's vectors were lost");
        assert!(after.starts_with(&bin), "added after what the other left");
        assert_eq!((reread.vectors.count(), reread.entries.len()), (3, 3));
    }

    #[test]
    fn nothing_is_added_past_the_end_of_a_file_that_shrank() {
        let dir = tmp_ws("shrank");
        let p = dir.join(VECTORS_FILE);
        fs::write(&p, b"12345").unwrap();
        let past = append_vectors(&dir, 6, b"x");
        let same = fs::read(&p).unwrap();
        append_vectors(&dir, 5, b"x").unwrap();
        let added = fs::read(&p).unwrap();
        let _ = fs::remove_dir_all(&dir);
        assert!(past.is_err());
        assert_eq!(
            (same.as_slice(), added.as_slice()),
            (&b"12345"[..], &b"12345x"[..])
        );
    }

    /// An index of `n` chunks `h0000`…, each with a vector of its own.
    fn numbered(ws: &str, n: usize) -> Vec<ChunkRef> {
        let vectors = (0..n)
            .map(|i| vector(&format!("h{i:04}"), vec![1.0, i as f32]))
            .collect();
        let refs: Vec<ChunkRef> = (0..n)
            .map(|i| at("a.rs", i + 1, i + 1, &format!("h{i:04}")))
            .collect();
        store(ws.into(), "m".into(), vectors, refs.clone()).unwrap();
        refs
    }

    /// Every record of a project's `vectors.bin`: its hash and the bytes of its vector.
    fn records(ws: &str, model: &str, dim: usize) -> Vec<(String, Vec<u8>)> {
        let bin = fs::read(rag_dir(ws).join(VECTORS_FILE)).unwrap();
        let header = vectors::header(model, dim);
        assert!(bin.starts_with(&header));
        let mut rest = &bin[header.len()..];
        let mut all = Vec::new();
        while !rest.is_empty() {
            let hash_len = u16::from_le_bytes([rest[0], rest[1]]) as usize;
            let (record, next) = rest.split_at(2 + hash_len + dim * 4);
            let hash = String::from_utf8(record[2..2 + hash_len].to_vec()).unwrap();
            all.push((hash, record[2 + hash_len..].to_vec()));
            rest = next;
        }
        all
    }

    fn bytes_of(v: &[f32]) -> Vec<u8> {
        v.iter().flat_map(|x| x.to_le_bytes()).collect()
    }

    /// Each entry's place and its vector's bytes, taken from the file where memory says it is.
    fn contents(ws: &str, idx: &Index) -> Vec<(usize, Vec<u8>)> {
        let all = records(ws, &idx.model, idx.dim);
        let of = |e: &IndexEntry| {
            assert_eq!(all[e.slot].0, e.hash, "the slot is another chunk's");
            (e.start_line, all[e.slot].1.clone())
        };
        idx.entries.iter().map(of).collect()
    }

    fn reread(ws: &str) -> Arc<Index> {
        cache().remove(&meta_path(ws));
        load_index(ws)
    }

    #[test]
    fn a_vectors_file_with_too_many_unused_is_compacted() {
        let ws = tmp_ws("compact");
        let ws_str = ws.to_string_lossy().to_string();
        let many = COMPACT_MIN + 10;
        let refs = numbered(&ws_str, many);
        let bin = rag_dir(&ws_str).join(VECTORS_FILE);
        let full = fs::metadata(&bin).unwrap().len();
        let whole = contents(&ws_str, &load_index(&ws_str));

        // A fifth unused: they stay, for when that text comes back.
        let some: Vec<ChunkRef> = refs[..many - many / 5].to_vec();
        store(ws_str.clone(), "m".into(), vec![], some).unwrap();
        let (kept_len, kept) = (
            fs::metadata(&bin).unwrap().len(),
            load_index(&ws_str).vectors.count(),
        );
        // One more than that. The ones used are every other place, from the second.
        let used: Vec<ChunkRef> = refs[1..]
            .iter()
            .enumerate()
            .filter(|(i, _)| i % 4 != 0)
            .map(|(_, r)| r.clone())
            .collect();
        let expected: Vec<_> = used
            .iter()
            .map(|r| whole[r.start_line - 1].clone())
            .collect();
        store(ws_str.clone(), "m".into(), vec![], used.clone()).unwrap();
        let (compacted, read_again) = (load_index(&ws_str), reread(&ws_str));
        let small = fs::metadata(&bin).unwrap().len();
        let compacted_contents = [&compacted, &read_again].map(|i| contents(&ws_str, i));
        let after = store(
            ws_str.clone(),
            "m".into(),
            vec![vector("new", vec![0.0, 1.0])],
            [used.clone(), vec![at("b.rs", 1, 1, "new")]].concat(),
        )
        .unwrap();
        let last = reread(&ws_str);
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!((kept_len, kept), (full, many));
        for idx in [&compacted, &read_again] {
            assert_eq!(
                (idx.vectors.count(), idx.vectors.end()),
                (used.len(), small)
            );
            assert_eq!(idx.vectors.hashes().count(), used.len());
            assert_eq!(idx.vectors.slot("h0000"), None);
        }
        assert!(
            compacted_contents.iter().all(|c| *c == expected),
            "each chunk keeps its own vector"
        );
        assert!(small < full);
        assert_eq!(after.chunks, used.len() + 1);
        assert_eq!(
            last.vectors.count(),
            used.len() + 1,
            "new ones are added after it"
        );
    }

    #[test]
    fn closing_nyxs_halfway_through_a_compaction_loses_nothing() {
        let ws = tmp_ws("compact-crash");
        let ws_str = ws.to_string_lossy().to_string();
        let dir = rag_dir(&ws_str);
        let refs = numbered(&ws_str, COMPACT_MIN + 10);
        let used: Vec<ChunkRef> = refs.iter().step_by(2).cloned().collect();
        let before: Vec<_> = contents(&ws_str, &load_index(&ws_str))
            .into_iter()
            .step_by(2)
            .collect();
        // Closed while it wrote the new file: half of it is left, and the old one whole.
        fs::write(dir.join(vectors::COMPACTING_FILE), b"NYXSVEC1 half").unwrap();
        let with_leftover = load_index(&ws_str).entries.len();
        store(ws_str.clone(), "m".into(), vec![], used.clone()).unwrap();
        let leftover = dir.join(vectors::COMPACTING_FILE).exists();
        let after = contents(&ws_str, &reread(&ws_str));

        // It can't put the new file in place: the save counts all the same, with the old one.
        fs::create_dir(dir.join(vectors::COMPACTING_FILE)).unwrap();
        let fewer: Vec<ChunkRef> = used.iter().step_by(2).cloned().collect();
        let more: Vec<StoredInput> = (0..COMPACT_MIN)
            .map(|i| vector(&format!("x{i}"), vec![2.0, i as f32]))
            .collect();
        let stats = store(ws_str.clone(), "m".into(), more, fewer.clone()).unwrap();
        let uncompacted = reread(&ws_str);
        let _ = fs::remove_dir(dir.join(vectors::COMPACTING_FILE));
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(with_leftover, refs.len());
        assert!(!leftover);
        assert_eq!(after, before);
        assert_eq!(stats.chunks, fewer.len());
        assert_eq!(uncompacted.vectors.count(), used.len() + COMPACT_MIN);
        assert_eq!(uncompacted.entries.len(), fewer.len());
    }

    /// Vectors that are hard to keep in 8 bits, with the one `save` makes of each (unit length).
    fn hard_vectors() -> Vec<(String, Vec<f32>)> {
        let mut raw: Vec<Vec<f32>> = vec![
            vec![0.0; 8],
            vec![f32::MAX, f32::MIN, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            vec![1e-30; 8],
            vec![f32::MIN_POSITIVE, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            vec![1.0, 1e-7, -1e-7, 0.0, -0.0, 0.5, -0.5, 1e-3],
            vec![0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8],
        ];
        // None of these is a whole number of steps of its scale.
        raw.extend((0..COMPACT_MIN * 2).map(|i| {
            (0..8)
                .map(|j| ((i * 8 + j) as f32 * 0.7).sin() / 3.0)
                .collect()
        }));
        raw.into_iter()
            .enumerate()
            .map(|(i, v)| (format!("h{i:04}"), v))
            .collect()
    }

    #[test]
    fn the_file_keeps_every_vector_byte_for_byte() {
        let ws = tmp_ws("bytes");
        let ws_str = ws.to_string_lossy().to_string();
        let all = hard_vectors();
        let expected: HashMap<&str, Vec<u8>> = all
            .iter()
            .map(|(h, v)| (h.as_str(), bytes_of(&normalize(v.clone()))))
            .collect();
        let check = |step: &str, hashes: &[&str]| {
            for (from, idx) in [("memory", load_index(&ws_str)), ("disk", reread(&ws_str))] {
                let got = records(&ws_str, &idx.model, idx.dim);
                let names: Vec<&str> = got.iter().map(|(h, _)| h.as_str()).collect();
                assert_eq!(names, hashes, "{step}, from {from}");
                for (hash, bytes) in &got {
                    assert!(*bytes == expected[hash.as_str()], "{step}: {hash} changed");
                }
                // The slots point at their own records, and the file ends where memory says.
                assert_eq!(contents(&ws_str, &idx).len(), idx.entries.len());
                let len = fs::metadata(rag_dir(&ws_str).join(VECTORS_FILE))
                    .unwrap()
                    .len();
                assert_eq!(idx.vectors.end(), len, "{step}, from {from}");
            }
        };
        let place = |h: &str| at("a.rs", h[1..].parse::<usize>().unwrap() + 1, 1, h);
        let put = |new: &[(String, Vec<f32>)], used: &[&str]| {
            let new = new.iter().map(|(h, v)| vector(h, v.clone())).collect();
            let used = used.iter().map(|h| place(h)).collect();
            store(ws_str.clone(), "m".into(), new, used).unwrap()
        };
        let names: Vec<&str> = all.iter().map(|(h, _)| h.as_str()).collect();
        let half = all.len() / 2;

        put(&all[..half], &names[..half]);
        check("first save", &names[..half]);
        put(&all[half..], &names);
        check("added", &names);
        let two_thirds: Vec<&str> = (0..names.len())
            .filter(|i| i % 3 != 1)
            .map(|i| names[i])
            .collect();
        put(&[], &two_thirds);
        check("compacted", &two_thirds);
        // What comes back after it left is a new vector, added to a compacted file.
        let back: Vec<&str> = [two_thirds.as_slice(), &[names[1]]].concat();
        put(&all[1..2], &back);
        check("added after compacting", &back);
        let again: Vec<&str> = back.iter().copied().step_by(2).collect();
        assert!(back.len() > COMPACT_MIN);
        put(&[], &again);
        check("compacted again", &again);

        // Another model, with another size: only its own vectors, as they came.
        let other = [
            vector("n1", vec![3.0, 4.0, 0.0]),
            vector("n2", vec![0.0, 0.0, 0.1]),
        ];
        let places = vec![
            at("a.rs", 1, 1, "n1"),
            at("b.rs", 1, 1, "n2"),
            place(again[0]),
        ];
        let stats = store(ws_str.clone(), "other".into(), other.into(), places).unwrap();
        let got = records(&ws_str, "other", 3);
        rag_clear(ws_str.clone()).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!((stats.chunks, stats.dim), (2, 3));
        assert_eq!(got[0], ("n1".into(), bytes_of(&[0.6, 0.8, 0.0])));
        assert_eq!(got[1], ("n2".into(), bytes_of(&[0.0, 0.0, 1.0])));
    }

    /// Vectors that point every way, as a model's do, the same on each run.
    fn spread_vectors(n: usize, dim: usize) -> Vec<(String, Vec<f32>)> {
        let mut seed = 7_u32;
        let mut next = move || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 8) as f32 / (1 << 23) as f32 - 1.0
        };
        (0..n)
            .map(|i| (format!("h{i:04}"), (0..dim).map(|_| next()).collect()))
            .collect()
    }

    /// What the search gave when every vector was whole in memory.
    fn ranked_whole(all: &[(String, Vec<f32>)], q: &[f32], n: usize) -> Vec<(usize, f32)> {
        let q = normalize(q.to_vec());
        let mut scored: Vec<(usize, f32)> = all
            .iter()
            .enumerate()
            .map(|(i, (_, v))| {
                let v = normalize(v.clone());
                (i + 1, v.iter().zip(&q).map(|(a, b)| a * b).sum())
            })
            .collect();
        scored.sort_by(|a, b| b.1.total_cmp(&a.1));
        scored.truncate(n);
        scored
    }

    #[test]
    fn a_search_ranks_as_with_the_whole_vectors_and_goes_on_without_the_file() {
        let ws = tmp_ws("rescored");
        let ws_str = ws.to_string_lossy().to_string();
        let all = spread_vectors(600, 64);
        let new = all.iter().map(|(h, v)| vector(h, v.clone())).collect();
        let places = (0..all.len())
            .map(|i| at("a.rs", i + 1, i + 1, &all[i].0))
            .collect();
        store(ws_str.clone(), "m".into(), new, places).unwrap();
        let search = |q: &[f32]| -> Vec<(usize, f32)> {
            vector_ranked(&ws_str, q.to_vec(), 10, |_| true)
                .unwrap()
                .iter()
                .map(|r| (r.start_line, r.score))
                .collect()
        };
        for i in [0, 5, 100, 333, 599] {
            assert_eq!(
                search(&all[i].1),
                ranked_whole(&all, &all[i].1, 10),
                "query {i}"
            );
        }
        let nothing = search(&[0.0; 64]);
        // Another Nyxs compacted it since: the records aren't where this one thinks.
        let bin = rag_dir(&ws_str).join(VECTORS_FILE);
        let idx = load_index(&ws_str);
        let q = Query::new(normalize(all[100].1.clone()));
        let best = [(100, all[100].0.as_str())];
        let exact = idx.vectors.exact(&rag_dir(&ws_str), &q, &best).unwrap()[&100];
        let mut moved = fs::read(&bin).unwrap();
        let first = vectors::header("m", 64).len();
        moved.drain(first..first + 2 + 5 + 64 * 4);
        fs::write(&bin, &moved).unwrap();
        let after_moving = idx.vectors.exact(&rag_dir(&ws_str), &q, &best);
        // The file can't be read: the ones in memory still rank.
        let near = idx.vectors.score(&q, 100);
        fs::remove_file(&bin).unwrap();
        let without = idx.vectors.exact(&rag_dir(&ws_str), &q, &best);
        rag_clear(ws_str.clone()).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert!(nothing.len() == 10 && nothing.iter().all(|(_, s)| *s == 0.0));
        assert!(after_moving.is_err() && without.is_err());
        assert!(
            (exact - 1.0).abs() < 1e-5 && (near - exact).abs() < 0.02,
            "{near}"
        );
    }

    #[test]
    fn a_file_that_isnt_the_one_read_isnt_compacted() {
        let ws = tmp_ws("compact-doubt");
        let ws_str = ws.to_string_lossy().to_string();
        let dir = rag_dir(&ws_str);
        let bin = dir.join(VECTORS_FILE);
        let refs = numbered(&ws_str, 20);
        let idx = load_index(&ws_str);
        let good = fs::read(&bin).unwrap();
        let kept: Vec<(usize, &str)> = (0..5).map(|i| (i * 3, refs[i * 3].hash.as_str())).collect();
        let header = vectors::header("m", 2).len();
        let record = 2 + 5 + 2 * 4;
        // Another Nyxs added to it, dropped its first record, or put others in its place.
        let longer = [good.as_slice(), &good[header..header + record]].concat();
        let mut shorter = good.clone();
        shorter.drain(header..header + record);
        let mut swapped = good.clone();
        swapped[header..].rotate_left(record);
        let mut model = good.clone();
        model[header - 1] = b'x';
        for (what, bytes) in [
            ("longer", longer),
            ("shorter", shorter),
            ("swapped", swapped),
            ("model", model),
        ] {
            fs::write(&bin, &bytes).unwrap();
            let mut vectors = idx.vectors.clone();
            let result = vectors.compact(&dir, "m", &kept);
            assert!(result.is_err(), "{what}");
            assert!(
                fs::read(&bin).unwrap() == bytes,
                "{what}: the file was touched"
            );
            assert!(!dir.join(vectors::COMPACTING_FILE).exists(), "{what}");
            assert_eq!(
                (vectors.count(), vectors.end()),
                (20, good.len() as u64),
                "{what}"
            );
        }
        fs::write(&bin, &good).unwrap();
        let mut vectors = idx.vectors.clone();
        vectors.compact(&dir, "m", &kept).unwrap();
        let left: Vec<String> = records(&ws_str, "m", 2)
            .into_iter()
            .map(|(h, _)| h)
            .collect();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(left, ["h0000", "h0003", "h0006", "h0009", "h0012"]);
    }

    #[test]
    fn an_old_json_index_that_cant_be_moved_yet_keeps_its_vectors() {
        let ws = tmp_ws("legacy-stuck");
        let ws_str = ws.to_string_lossy().to_string();
        fs::write(ws.join("a.rs"), "fn login() {}\n").unwrap();
        let dir = rag_dir(&ws_str);
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join(VECTORS_FILE)).unwrap();
        let v = [0.36_f32, 0.48, 0.8];
        let legacy = json!({
            "model": "m",
            "dim": 3,
            "entries": [{ "path": "a.rs", "startLine": 1, "endLine": 1, "hash": "h1", "vector": v }],
        });
        fs::write(dir.join(LEGACY_FILE), legacy.to_string()).unwrap();
        // Something is where `vectors.bin` goes: it searches, and a save doesn't start over.
        let found = rag_search(ws_str.clone(), v.to_vec(), Some(1)).unwrap();
        let places = || vec![at("a.rs", 1, 1, "h1"), at("b.rs", 1, 1, "h2")];
        let new = || vec![vector("h2", vec![0.0, 1.0, 0.0])];
        let stuck = store(ws_str.clone(), "m".into(), new(), places());
        let kept = dir.join(LEGACY_FILE).exists();
        fs::remove_dir(dir.join(VECTORS_FILE)).unwrap();
        let stats = store(ws_str.clone(), "m".into(), new(), places()).unwrap();
        let got = records(&ws_str, "m", 3);
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(found[0].path, "a.rs");
        assert!((found[0].score - 1.0).abs() < 0.02);
        assert!(stuck.is_err() && kept);
        assert_eq!(stats.chunks, 2);
        assert_eq!(got[0], ("h1".into(), bytes_of(&v)));
        assert_eq!(got[1], ("h2".into(), bytes_of(&[0.0, 1.0, 0.0])));
    }

    #[test]
    fn the_mock_provider_indexes_and_finds_and_an_empty_project_has_nothing() {
        let ws = tmp_ws("mock");
        let ws_str = ws.to_string_lossy().to_string();
        let empty = run_pass(&ws_str, &embed::Service::Mock).unwrap().1;
        let query = |q: &str| {
            let q = rag_query_vector(q.into(), embed::Service::Mock);
            tauri::async_runtime::block_on(q).unwrap()
        };
        let nothing = rag_search(ws_str.clone(), query("login"), None).unwrap();
        fs::write(ws.join("auth.txt"), "login logout session token\n").unwrap();
        fs::write(ws.join("math.txt"), "add sub mul div\n").unwrap();
        let (_, stats) = run_pass(&ws_str, &embed::Service::Mock).unwrap();
        cache().remove(&meta_path(&ws_str));
        let hits = rag_search(ws_str.clone(), query("session login"), None).unwrap();
        for f in ["auth.txt", "math.txt"] {
            fs::remove_file(ws.join(f)).unwrap();
        }
        let emptied = run_pass(&ws_str, &embed::Service::Mock).unwrap().1;
        let gone = rag_search(ws_str.clone(), query("login"), None).unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!((empty.chunks, nothing.len()), (0, 0));
        assert_eq!((stats.chunks, stats.dim), (2, 256));
        assert_eq!(hits[0].path, "auth.txt");
        assert!(hits[0].score > 0.5 && hits[1].score == 0.0);
        assert_eq!((emptied.chunks, gone.len()), (0, 0));
    }

    #[test]
    fn an_index_takes_no_more_memory_than_its_vectors() {
        let ws = tmp_ws("capacity");
        let ws_str = ws.to_string_lossy().to_string();
        let mut refs = numbered(&ws_str, 700);
        let read = reread(&ws_str);
        refs.push(at("b.rs", 1, 1, "new"));
        let new = vec![vector("new", vec![0.0, 1.0])];
        store(ws_str.clone(), "m".into(), new, refs).unwrap();
        let saved = load_index(&ws_str);
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        for (idx, n) in [(read, 700), (saved, 701)] {
            assert_eq!(idx.vectors.count(), n);
            // Two numbers of a byte each, the scale and the place in the file.
            let room = idx.vectors.room();
            assert!(room <= (n + 2) * (2 + 4 + 8), "{room}");
        }
    }

    #[test]
    fn what_nobody_used_for_a_while_is_let_go() {
        let ago = |d: Duration| Instant::now().checked_sub(d);
        // A PC just started has no instant that old.
        let (Some(old), Some(recent)) = (ago(IDLE), ago(IDLE / 2)) else {
            return;
        };
        let mut all = HashMap::from([("old", old), ("recent", recent), ("now", Instant::now())]);
        drop_idle(&mut all, |t| *t);
        let mut left: Vec<_> = all.into_keys().collect();
        left.sort_unstable();
        assert_eq!(left, ["now", "recent"]);
    }

    #[test]
    fn an_unchanged_local_file_isnt_read_again() {
        let ws = tmp_ws("local-seen");
        let ws_str = ws.to_string_lossy().to_string();
        let file = ws.join("a.rs");
        fs::write(&file, "fn a() {}\n").unwrap();
        let first = collect_chunks(&ws_str, None, "m").unwrap();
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
        let cached = collect_chunks(&ws_str, None, "m").unwrap();
        // Another model has none of those vectors: the file is read again.
        let other = collect_chunks(&ws_str, None, "other").unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!(cached.len(), 1);
        assert!(cached[0].known && cached[0].hash == first[0].hash);
        assert_eq!(other[0].text, "fn b() {}");
    }

    /// The vector the fake service gives each text: the same on every request.
    fn vector_of(text: &str) -> Vec<f32> {
        vec![1.0, text.len() as f32]
    }

    fn fake_service(fail_on: usize) -> Fake {
        let requests = AtomicU64::new(0);
        Fake::new(move |body| {
            if requests.fetch_add(1, Ordering::Relaxed) + 1 == fail_on as u64 {
                return (503, "{}".into());
            }
            let texts: Vec<String> = serde_json::from_value(body["input"].clone()).unwrap();
            let vectors: Vec<Vec<f32>> = texts.iter().map(|t| vector_of(t)).collect();
            (200, json!({ "embeddings": vectors }).to_string())
        })
    }

    fn step(ws: &str, pass: u64, service: &embed::Service) -> Result<usize, String> {
        tauri::async_runtime::block_on(rag_pass_embed(ws.into(), pass, service.clone()))
    }

    /// A pass from start to end as the window runs it: how far it said it was after each batch.
    fn run_pass(ws: &str, service: &embed::Service) -> Result<(Vec<usize>, Stats), String> {
        let start = rag_pass_start(ws.into(), None, "m".into())?;
        let mut progress = vec![0];
        while *progress.last().unwrap() < start.total {
            progress.push(step(ws, start.pass, service)?);
        }
        Ok((progress, rag_pass_finish(ws.into(), start.pass)?))
    }

    /// `n` files, each with a text of its own.
    fn write_files(ws: &Path, n: usize) {
        for i in 0..n {
            fs::write(ws.join(format!("f{i}.txt")), format!("text {i}\n")).unwrap();
        }
    }

    #[test]
    fn a_pass_embeds_only_new_text_once_with_its_header() {
        let ws = tmp_ws("pass");
        let ws_str = ws.to_string_lossy().to_string();
        let fake = fake_service(0);
        let text: String = (1..=120).map(|n| format!("line {n}\r\n")).collect();
        fs::write(ws.join("a.rs"), text).unwrap();
        let (progress, stats) = run_pass(&ws_str, &fake.service()).unwrap();
        fs::write(ws.join("b.txt"), "same\n").unwrap();
        fs::write(ws.join("c.txt"), "same\n").unwrap();
        fs::write(ws.join("config.ts"), "const password = \"hunter2\";\n").unwrap();
        let (_, second) = run_pass(&ws_str, &fake.service()).unwrap();
        // Nothing new: no request, but the index follows the file that was renamed.
        fs::rename(ws.join("a.rs"), ws.join("z.rs")).unwrap();
        let (third_progress, third) = run_pass(&ws_str, &fake.service()).unwrap();
        // Two hits in one file, each with its own lines and no `\r`.
        let hits = rag_search(ws_str.clone(), vec![0.0, 1.0], Some(2)).unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        let inputs = fake.inputs();
        assert_eq!(inputs.len(), 2, "one request per pass with new text");
        assert!(inputs[0].len() >= 2, "one file, several chunks");
        assert!(inputs[0][0].starts_with("a.rs\n\nline 1\n"));
        assert_eq!(progress, [0, inputs[0].len()]);
        assert_eq!(stats.chunks, inputs[0].len());
        // In the order the disk lists them, which ext4 hashes (config.ts came first on CI once).
        // The shared text goes once, under whichever of its two files is listed first.
        let mut second_inputs: Vec<&str> = inputs[1].iter().map(String::as_str).collect();
        second_inputs.sort_unstable();
        assert_eq!(
            second_inputs.len(),
            2,
            "a text in two files goes once: {:?}",
            inputs[1]
        );
        assert!(
            ["b.txt\n\nsame", "c.txt\n\nsame"].contains(&second_inputs[0]),
            "{:?}",
            inputs[1]
        );
        assert_eq!(
            second_inputs[1], "config.ts · password\n\nconst password = \"[redacted]\";",
            "a secret never goes"
        );
        assert_eq!(second.chunks, stats.chunks + 3);
        assert_eq!(third_progress, [0]);
        assert_eq!(third.chunks, second.chunks);
        assert_eq!(hits.len(), 2);
        for h in &hits {
            assert_eq!(h.path, "z.rs");
            let lines: Vec<&str> = h.snippet.lines().collect();
            assert_eq!(lines.len(), h.end_line - h.start_line + 1);
            assert_eq!(lines[0], format!("line {}", h.start_line));
            assert!(!h.snippet.contains('\r'));
        }
    }

    #[test]
    fn a_batch_that_fails_keeps_what_was_saved_before_it() {
        let ws = tmp_ws("pass-fails");
        let ws_str = ws.to_string_lossy().to_string();
        write_files(&ws, 600);
        // Eight batches make the first save (512); the ninth fails.
        let failing = fake_service(9);
        let failed = run_pass(&ws_str, &failing.service()).err().unwrap();
        let kept = rag_stats(ws_str.clone()).unwrap().chunks;
        let left_over = passes().contains_key(&ws_str);
        let again = fake_service(0);
        let (progress, stats) = run_pass(&ws_str, &again.service()).unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert!(failed.contains("503"), "{failed}");
        assert_eq!(kept, 512);
        assert!(!left_over, "the failed pass let its texts go");
        assert_eq!(
            progress,
            [0, 64, 88],
            "only what was missing is asked again"
        );
        assert_eq!(stats.chunks, 600);
        let sizes: Vec<usize> = failing.inputs().iter().map(Vec::len).collect();
        assert_eq!(sizes, [64; 9]);
    }

    #[test]
    fn a_newer_pass_on_the_project_ends_the_one_before() {
        let ws = tmp_ws("pass-newer");
        let ws_str = ws.to_string_lossy().to_string();
        write_files(&ws, 2);
        let fake = fake_service(0);
        let start = || rag_pass_start(ws_str.clone(), None, "m".into()).unwrap();
        let (old, new) = (start(), start());
        let stale = step(&ws_str, old.pass, &fake.service());
        let stale_end = rag_pass_finish(ws_str.clone(), old.pass);
        let embedded = step(&ws_str, new.pass, &fake.service());
        let stats = rag_pass_finish(ws_str.clone(), new.pass).unwrap();
        let after = rag_pass_finish(ws_str.clone(), new.pass);
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert!(stale.is_err() && stale_end.is_err());
        assert_eq!((embedded, stats.chunks), (Ok(2), 2));
        assert!(after.is_err(), "the last save ended the pass");
        assert_eq!(fake.inputs().len(), 1, "the old pass asked for nothing");
    }

    #[test]
    fn the_query_leaves_without_its_secrets() {
        let fake = fake_service(0);
        let query = "who uses password=hunter2".to_string();
        let got = tauri::async_runtime::block_on(rag_query_vector(query, fake.service())).unwrap();
        assert_eq!(fake.inputs(), [["who uses password=[redacted]"]]);
        assert_eq!(got, vector_of("who uses password=[redacted]"));
        assert!(fake.got.lock().unwrap()[0].contains(r#""inputType":"query""#));
        let mock =
            tauri::async_runtime::block_on(rag_query_vector("login".into(), embed::Service::Mock));
        assert_eq!(mock.unwrap().len(), 256);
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

        let chunks = collect_chunks(&ws_str, None, "m").unwrap();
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

    /// Every chunk of these files with a vector in the index, as an earlier version left them: the
    /// lock file's too.
    fn index_as_before(ws: &str, name: &str, stamps: &SeenFiles, texts: &[(&str, &str)]) {
        let mut chunks = Vec::new();
        let mut seen = SeenFiles::new();
        for (path, text) in texts {
            let first = chunks.len();
            let rel = path.strip_prefix(ROOT).unwrap_or(path);
            chunk_to_send(rel, text, &mut chunks);
            let kept = chunks[first..].iter().map(SeenChunk::from).collect();
            let file = SeenFile {
                chunks: kept,
                ..stamps[*path].clone()
            };
            seen.insert(path.to_string(), file);
        }
        let refs = chunks.iter().map(ChunkRef::from).collect();
        let vectors = chunks.iter().map(|c| vector(&c.hash, vec![1.0, 0.0]));
        store(ws.into(), "m".into(), vectors.collect(), refs).unwrap();
        save_seen_files(ws, name, &seen);
    }

    const LOCK: &str = "{ \"name\": \"app\", \"packages\": { \"node_modules/leftpadish\": {} } }\n";

    #[test]
    fn lock_files_leave_an_index_that_has_them_without_a_request() {
        let ws = tmp_ws("locks");
        let ws_str = ws.to_string_lossy().to_string();
        let files = [
            ("a.ts", "export const a = 1;\n"),
            ("package-lock.json", LOCK),
        ];
        let mut stamps = SeenFiles::new();
        for (name, text) in files {
            fs::write(ws.join(name), text).unwrap();
            let meta = fs::metadata(ws.join(name)).unwrap();
            let file = SeenFile {
                mtime: mtime_nanos(&meta),
                size: meta.len(),
                chunks: Vec::new(),
            };
            stamps.insert(name.into(), file);
        }
        index_as_before(&ws_str, LOCAL_SEEN, &stamps, &files);
        let before = rag_stats(ws_str.clone()).unwrap();
        // The other lock files arrive now; one written by hand with a similar name stays.
        for name in [
            "pnpm-lock.yaml",
            "go.sum",
            "Cargo.lock",
            "web/package-lock.json",
        ] {
            let p = ws.join(name);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, "something: 1\n").unwrap();
        }
        let fake = fake_service(0);
        let (progress, after) = run_pass(&ws_str, &fake.service()).unwrap();
        let paths: Vec<String> = load_index(&ws_str)
            .entries
            .iter()
            .map(|e| e.path.clone())
            .collect();
        fs::write(
            ws.join("lock-notes.json"),
            "{ \"why\": \"kept by hand\" }\n",
        )
        .unwrap();
        let (_, by_hand) = run_pass(&ws_str, &fake.service()).unwrap();
        rag_clear(ws_str).unwrap();
        let _ = fs::remove_dir_all(&ws);
        assert_eq!((before.files, after.files), (2, 1));
        assert_eq!(paths, ["a.ts"]);
        assert_eq!(progress, [0], "nothing was embedded");
        assert_eq!(by_hand.files, 2);
        assert_eq!(fake.inputs().len(), 1);
    }

    #[test]
    fn lock_files_leave_a_remote_projects_index_and_arent_sent_again() {
        let ws = "ssh://test-rag-locks/home/me/app";
        std::env::set_var(
            "NYXS_PROJECTS_ROOT",
            std::env::temp_dir().join("nyxs-test-projects"),
        );
        let a = format!("{ROOT}a.ts");
        let (lock, yarn) = (
            format!("{ROOT}package-lock.json"),
            format!("{ROOT}yarn.lock"),
        );
        let texts = [(a.as_str(), "export const a = 1;\n"), (lock.as_str(), LOCK)];
        let stamp = |mtime: u64, size: usize| SeenFile {
            mtime,
            size: size as u64,
            chunks: Vec::new(),
        };
        let stamps = SeenFiles::from([
            (a.clone(), stamp(10, texts[0].1.len())),
            (lock.clone(), stamp(20, LOCK.len())),
        ]);
        index_as_before(ws, REMOTE_SEEN, &stamps, &texts);
        let indexed = known_hashes(ws, "m").unwrap();
        let seen = load_seen_files(ws, REMOTE_SEEN);
        let offered = known_for_helper(&seen, &indexed).len();
        // The helper says both are as they were, and sends a lock file it hadn't told about.
        let unchanged = |path: &str, f: &SeenFile| json!({ "path": path, "mtime": f.mtime, "size": f.size, "unchanged": true });
        let walk = [
            unchanged(&a, &seen[&a]),
            unchanged(&lock, &seen[&lock]),
            text_file("yarn.lock", 30, "left-pad@1:\n"),
        ];
        let (mut chunks, next) = chunks_from_walk(&walk, ROOT, &seen);
        mark_known(&mut chunks, &indexed);
        let refs = chunks.iter().map(ChunkRef::from).collect();
        let stats = store(ws.into(), "m".into(), vec![], refs).unwrap();
        let mut offered_next: Vec<String> = known_for_helper(&next, &indexed)
            .iter()
            .map(|k| k["path"].as_str().unwrap().to_string())
            .collect();
        offered_next.sort_unstable();
        // It changes: its text comes once more, and still isn't indexed.
        let changed = [text_file("package-lock.json", 21, "{ \"packages\": {} }\n")];
        let (none, after) = chunks_from_walk(&changed, ROOT, &next);
        let _ = rag_clear(ws.into());
        let _ = fs::remove_dir_all(rag_dir(ws));
        assert_eq!(offered, 2);
        assert!(chunks.len() == 1 && chunks[0].known && chunks[0].path == "a.ts");
        assert_eq!((stats.chunks, stats.files), (1, 1));
        assert_eq!(offered_next, [a, lock.clone(), yarn], "none is sent again");
        assert!(none.is_empty() && after[&lock].mtime == 21);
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
