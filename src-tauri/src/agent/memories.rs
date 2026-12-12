//! The notes agents keep about a project: one fact per Markdown file and an index, `MEMORY.md`,
//! with a line for each. They live in the folder Claude Code uses for the same thing, in its
//! format, so every agent of the project shares one memory whichever of them wrote a note.
//!
//! A note's topic is its file name: saving the same topic again changes that note instead of
//! adding another. Each change is kept with what it replaced, so the user can undo it from the
//! chat.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use super::text_io::write_atomic;

const INDEX: &str = "MEMORY.md";
const TYPES: [&str; 4] = ["user", "feedback", "project", "reference"];
const MAX_TOPIC: usize = 80;
const MAX_TEXT_BYTES: usize = 16 * 1024;
/// Every session reads the whole index, so a note's line there stays short.
const MAX_DESCRIPTION: usize = 240;
/// A note about the project is worth checking again after this long. What the user prefers
/// (`user`, `feedback`) doesn't go stale by itself, and a `reference` is found wrong when used.
const REVIEW_DAYS: u64 = 90;
/// How many changes can still be undone.
const MAX_CHANGES: usize = 40;
const MAX_SIMILAR: usize = 3;
/// How alike two notes are (0 to 1) to be worth a look: below this they only share a subject.
const SIMILAR_FROM: f64 = 0.1;

/// One writer at a time: each change reads the index and writes it back.
static WRITING: Mutex<()> = Mutex::new(());

/// A note file's frontmatter fields (nested ones by their own name) and the text after it.
pub(crate) fn frontmatter(text: &str) -> (HashMap<&str, String>, &str) {
    let mut fields = HashMap::new();
    let Some(rest) = text.strip_prefix("---") else {
        return (fields, text);
    };
    let Some(end) = rest.find("\n---") else {
        return (fields, text);
    };
    for line in rest[..end].lines() {
        let Some((k, v)) = line.trim().split_once(':') else {
            continue;
        };
        let v = v.trim();
        let v = serde_json::from_str::<String>(v)
            .unwrap_or_else(|_| v.trim_matches(['"', '\'']).to_string());
        if !v.is_empty() {
            fields.entry(k.trim()).or_insert(v);
        }
    }
    (
        fields,
        rest[end + 4..].trim_start_matches(['-', '\r', '\n']),
    )
}

struct Note {
    file: String,
    description: String,
    kind: String,
    body: String,
    modified_ms: u64,
}

impl Note {
    fn parse(file: &str, text: &str, modified_ms: u64) -> Self {
        let (fields, body) = frontmatter(text);
        Note {
            file: file.to_string(),
            description: fields
                .get("description")
                .or_else(|| fields.get("name"))
                .cloned()
                .unwrap_or_else(|| topic_of(file).to_string()),
            kind: fields.get("type").cloned().unwrap_or_default(),
            body: body.trim().to_string(),
            modified_ms,
        }
    }

    /// Days since it was last saved, when that is long enough to check it again.
    fn due(&self, now_ms: u64) -> Option<u64> {
        let days = now_ms.saturating_sub(self.modified_ms) / 86_400_000;
        (self.kind == "project" && days >= REVIEW_DAYS).then_some(days)
    }
}

fn topic_of(file: &str) -> &str {
    file.strip_suffix(".md").unwrap_or(file)
}

fn ms_since_epoch(t: std::time::SystemTime) -> u64 {
    t.duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

fn now_ms() -> u64 {
    ms_since_epoch(std::time::SystemTime::now())
}

/// The project's notes, without the index.
fn notes(dir: &Path) -> Result<Vec<Note>, String> {
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Couldn't read the notes: {e}")),
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let file = entry.file_name().to_string_lossy().to_string();
        if !file.ends_with(".md") || file.eq_ignore_ascii_case(INDEX) {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(entry.path()) else {
            continue;
        };
        let modified = entry.metadata().and_then(|m| m.modified());
        out.push(Note::parse(
            &file,
            &text,
            modified.map_or(0, ms_since_epoch),
        ));
    }
    out.sort_by(|a, b| a.file.cmp(&b.file));
    Ok(out)
}

/// A file's text; None only when there is no such file.
fn read(path: &Path) -> Result<Option<String>, String> {
    match std::fs::read_to_string(path) {
        Ok(t) => Ok(Some(t)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Couldn't read {}: {e}", path.display())),
    }
}

/// Writes a file, or removes it when there is no text.
fn put(path: &Path, text: Option<&str>) -> Result<(), String> {
    match text {
        Some(t) => write_atomic(path, t.as_bytes())
            .map_err(|e| format!("Couldn't save {}: {e}", path.display())),
        None => match std::fs::remove_file(path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                Err(format!("Couldn't delete {}: {e}", path.display()))
            }
            _ => Ok(()),
        },
    }
}

/// The file a topic names, as the agent wrote it ("auth model", "auth-model.md"): an existing
/// note as it is called, else a plain lowercase name. Never a path.
fn file_for(topic: &str, existing: &[Note]) -> Result<String, String> {
    let topic = topic_of(topic.trim().trim_matches(['[', ']']));
    if let Some(n) = existing
        .iter()
        .find(|n| topic_of(&n.file).eq_ignore_ascii_case(topic))
    {
        return Ok(n.file.clone());
    }
    let mut slug = String::new();
    for c in topic.chars().map(fold) {
        if c.is_ascii_alphanumeric() {
            slug.push(c);
        } else if !slug.is_empty() && !slug.ends_with('-') {
            slug.push('-');
        }
    }
    let slug = slug.trim_end_matches('-');
    if slug.is_empty() || slug.len() > MAX_TOPIC || slug == "memory" {
        return Err(format!(
            "{topic:?} isn't a topic: name it with a few words in Latin letters, such as \"auth-model\"."
        ));
    }
    let file = format!("{slug}.md");
    Ok(existing
        .iter()
        .find(|n| n.file.eq_ignore_ascii_case(&file))
        .map_or(file, |n| n.file.clone()))
}

/// Lowercase, and without the accents of the languages written in Latin letters.
fn fold(c: char) -> char {
    match c.to_lowercase().next().unwrap_or(c) {
        'á' | 'à' | 'â' | 'ä' | 'ã' => 'a',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'í' | 'ì' | 'î' | 'ï' => 'i',
        'ó' | 'ò' | 'ô' | 'ö' | 'õ' => 'o',
        'ú' | 'ù' | 'û' | 'ü' => 'u',
        'ñ' => 'n',
        'ç' => 'c',
        l => l,
    }
}

fn one_line(text: &str, max: usize) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    match line.char_indices().nth(max) {
        Some((at, _)) => format!("{}…", line[..at].trim_end()),
        None => line,
    }
}

/// A YAML value: quoted only when it would be read as something else.
fn yaml(value: &str) -> String {
    let plain = value.chars().next().is_some_and(char::is_alphanumeric)
        && !value.contains(": ")
        && !value.contains(" #")
        && !value.ends_with([':', '"', '\'']);
    if plain {
        value.to_string()
    } else {
        serde_json::to_string(value).unwrap_or_else(|_| value.to_string())
    }
}

fn links_to(line: &str, file: &str) -> bool {
    line.contains(&format!("]({file})"))
}

fn index_line(index: &str, file: &str) -> Option<String> {
    index
        .lines()
        .find(|l| links_to(l, file))
        .map(str::to_string)
}

/// The title a line of the index gives its note.
fn title_in(line: &str) -> Option<String> {
    let (title, _) = line.split_once('[')?.1.split_once("](")?;
    Some(title.to_string())
}

/// The index with `file`'s line set to `line`, in its place or at the end, or without it.
fn with_line(index: &str, file: &str, line: Option<&str>) -> String {
    let eol = if index.contains("\r\n") { "\r\n" } else { "\n" };
    let mut lines: Vec<&str> = Vec::new();
    let mut placed = false;
    for l in index.lines() {
        if !links_to(l, file) {
            lines.push(l);
        } else if let (Some(line), false) = (line, placed) {
            lines.push(line);
            placed = true;
        }
    }
    while lines.last().is_some_and(|l| l.trim().is_empty()) {
        lines.pop();
    }
    if let (Some(line), false) = (line, placed) {
        lines.push(line);
    }
    if lines.is_empty() {
        return String::new();
    }
    lines.join(eol) + eol
}

/// What a change did to one note: its file and its line in the index, before and after.
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NoteChange {
    file: String,
    before: Option<String>,
    after: Option<String>,
    line_before: Option<String>,
    line_after: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Change {
    id: String,
    at: u64,
    /// The chat whose agent made it, so its card finds it.
    chat: Option<String>,
    topic: String,
    title: String,
    undone: bool,
    notes: Vec<NoteChange>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ReplacedNote {
    topic: String,
    title: String,
}

/// A change as the chat shows it.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MemoryChange {
    id: String,
    at: u64,
    chat: Option<String>,
    topic: String,
    title: String,
    /// "saved", "updated" or "forgotten".
    action: &'static str,
    /// The note's line in the index and its text; those it had, for one removed.
    description: String,
    text: String,
    /// The notes it took the place of.
    replaced: Vec<ReplacedNote>,
    /// The note's file, while there is one.
    path: Option<String>,
    undone: bool,
}

impl Change {
    fn shown(&self, dir: &Path) -> MemoryChange {
        let own = self.notes.iter().find(|n| topic_of(&n.file) == self.topic);
        let note = own
            .and_then(|n| Some((n, n.after.as_ref().or(n.before.as_ref())?)))
            .map(|(n, text)| Note::parse(&n.file, text, 0));
        let (description, text) = note.map(|n| (n.description, n.body)).unwrap_or_default();
        MemoryChange {
            id: self.id.clone(),
            at: self.at,
            chat: self.chat.clone(),
            topic: self.topic.clone(),
            title: self.title.clone(),
            description,
            text,
            action: match own {
                Some(n) if n.after.is_none() => "forgotten",
                Some(n) if n.before.is_some() => "updated",
                _ => "saved",
            },
            replaced: self
                .notes
                .iter()
                .filter(|n| n.after.is_none() && topic_of(&n.file) != self.topic)
                .map(|n| ReplacedNote {
                    topic: topic_of(&n.file).to_string(),
                    title: n
                        .line_before
                        .as_deref()
                        .and_then(title_in)
                        .unwrap_or_else(|| topic_of(&n.file).to_string()),
                })
                .collect(),
            path: own
                .map(|n| dir.join(&n.file))
                .filter(|p| p.is_file())
                .map(|p| p.to_string_lossy().to_string()),
            undone: self.undone,
        }
    }
}

fn read_changes(log: &Path) -> Result<Vec<Change>, String> {
    let Some(text) = read(log)? else {
        return Ok(Vec::new());
    };
    serde_json::from_str(&text).or_else(|e| {
        log::warn!("[memory] {}: {e}; set aside", log.display());
        std::fs::rename(log, log.with_extension("json.corrupt"))
            .map_err(|e| format!("Couldn't set aside {}: {e}", log.display()))?;
        Ok(Vec::new())
    })
}

fn write_changes(log: &Path, changes: &[Change]) -> Result<(), String> {
    let json = serde_json::to_string(changes).map_err(|e| e.to_string())?;
    if let Some(dir) = log.parent() {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    }
    write_atomic(log, json.as_bytes()).map_err(|e| format!("Couldn't save {}: {e}", log.display()))
}

/// Puts each note and its index line as they are after the change, or before it.
fn apply(dir: &Path, changed: &[NoteChange], after: bool) -> Result<(), String> {
    for n in changed {
        let text = if after { &n.after } else { &n.before };
        put(&dir.join(&n.file), text.as_deref())?;
    }
    let path = dir.join(INDEX);
    let mut index = read(&path)?.unwrap_or_default();
    for n in changed {
        let line = if after { &n.line_after } else { &n.line_before };
        index = with_line(&index, &n.file, line.as_deref());
    }
    put(&path, (!index.is_empty()).then_some(index.as_str()))
}

/// Makes the change and keeps it in the log; one that fails halfway is taken back.
fn commit(store: &Store, change: Change) -> Result<MemoryChange, String> {
    std::fs::create_dir_all(&store.dir)
        .map_err(|e| format!("Couldn't create {}: {e}", store.dir.display()))?;
    let mut changes = read_changes(&store.log)?;
    let undo = change.notes.clone();
    changes.push(change.clone());
    let old = changes.len().saturating_sub(MAX_CHANGES);
    changes.drain(..old);
    let done =
        apply(&store.dir, &change.notes, true).and_then(|()| write_changes(&store.log, &changes));
    if let Err(e) = done {
        let _ = apply(&store.dir, &undo, false);
        return Err(e);
    }
    Ok(change.shown(&store.dir))
}

/// Where a project's notes are, and the log of their changes (in Nyxs' own data folder).
struct Store {
    dir: PathBuf,
    log: PathBuf,
}

impl Store {
    fn of(workspace: &str) -> Result<Self, String> {
        if workspace.is_empty() || crate::remote::is_remote(workspace) {
            return Err("Notes are kept only for a project on this computer.".into());
        }
        let (home, dir) = super::skills::claude_memory_home(workspace)?;
        let log = crate::project_paths::project_feature_dir(&home, "memory")
            .ok_or("Couldn't find the app's data folder.")?
            .join("changes.json");
        Ok(Store { dir, log })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryNote {
    topic: String,
    title: String,
    description: String,
    #[serde(rename = "type")]
    kind: String,
    text: String,
    /// The notes this one takes the place of; its own topic, to change a note that is there.
    #[serde(default)]
    replaces: Vec<String>,
}

/// A note that resembles another, for the agent to tell whether they can both stay.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SimilarNote {
    topic: String,
    description: String,
}

/// A note about the project nobody has checked for a long time.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DueNote {
    topic: String,
    days: u64,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MemorySaved {
    change: MemoryChange,
    similar: Vec<SimilarNote>,
    due: Vec<DueNote>,
}

fn save_in(store: &Store, note: MemoryNote, chat: Option<String>) -> Result<MemorySaved, String> {
    let kind = note.kind.trim();
    if !TYPES.contains(&kind) {
        return Err(format!("Unknown type {kind:?}: use {}.", TYPES.join(", ")));
    }
    let title = one_line(&note.title.replace(['[', ']'], ""), 80);
    let description = one_line(&note.description, MAX_DESCRIPTION);
    let text = note.text.trim();
    if title.is_empty() || description.is_empty() || text.is_empty() {
        return Err("A note needs its title, description and text.".into());
    }
    if text.len() > MAX_TEXT_BYTES {
        return Err(format!(
            "Not saved: a note holds one fact, at most {} KB. Shorten it or split it.",
            MAX_TEXT_BYTES / 1024
        ));
    }
    if [title.as_str(), description.as_str(), text]
        .iter()
        .any(|part| crate::secrets::mask_text(part) != *part)
    {
        return Err(
            "Not saved: it seems to hold a password or key. Save where it is kept instead.".into(),
        );
    }

    let _writing = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let existing = notes(&store.dir)?;
    let file = file_for(&note.topic, &existing)?;
    let mut replaced: Vec<String> = Vec::new();
    for r in &note.replaces {
        let f = file_for(r, &existing)?;
        if f != file && !existing.iter().any(|n| n.file == f) {
            return Err(format!(
                "Not saved: there is no note {:?} to replace.",
                topic_of(&f)
            ));
        }
        if !replaced.contains(&f) {
            replaced.push(f);
        }
    }
    let before = read(&store.dir.join(&file))?;
    if let (Some(now), false) = (&before, replaced.contains(&file)) {
        return Err(format!(
            "Not saved: there is already a note on {topic:?}, below. If yours is about the same thing, save it again with the whole new text (keeping what is still true) and replaces: [{topic:?}]. If it is about something else, give it another topic.\n\n{now}",
            topic = topic_of(&file)
        ));
    }

    let index = read(&store.dir.join(INDEX))?.unwrap_or_default();
    let body = format!(
        "---\nname: {}\ndescription: {}\nmetadata:\n  type: {kind}\n---\n\n{text}\n",
        topic_of(&file),
        yaml(&description)
    );
    let mut changed = vec![NoteChange {
        line_before: index_line(&index, &file),
        line_after: Some(format!("- [{title}]({file}) — {description}")),
        before,
        after: Some(body.clone()),
        file: file.clone(),
    }];
    for f in replaced.iter().filter(|f| **f != file) {
        changed.push(NoteChange {
            line_before: index_line(&index, f),
            line_after: None,
            before: read(&store.dir.join(f))?,
            after: None,
            file: f.clone(),
        });
    }
    let now = now_ms();
    let change = commit(store, new_change(now, chat, &file, title, changed))?;
    let others: Vec<Note> = existing
        .into_iter()
        .filter(|n| n.file != file && !replaced.contains(&n.file))
        .collect();
    Ok(MemorySaved {
        change,
        similar: similar(&Note::parse(&file, &body, now), &others),
        due: due(&others, now),
    })
}

fn new_change(
    now: u64,
    chat: Option<String>,
    file: &str,
    title: String,
    notes: Vec<NoteChange>,
) -> Change {
    static COUNT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let n = COUNT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    Change {
        id: format!("{now:x}-{n:x}"),
        at: now,
        chat,
        topic: topic_of(file).to_string(),
        title,
        undone: false,
        notes,
    }
}

fn forget_in(store: &Store, topic: &str, chat: Option<String>) -> Result<MemoryChange, String> {
    let _writing = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let existing = notes(&store.dir)?;
    let file = file_for(topic, &existing)?;
    let Some(note) = existing.iter().find(|n| n.file == file) else {
        return Err(format!("There is no note {:?}.", topic_of(&file)));
    };
    let index = read(&store.dir.join(INDEX))?.unwrap_or_default();
    let line = index_line(&index, &file);
    let title = line
        .as_deref()
        .and_then(title_in)
        .unwrap_or_else(|| one_line(&note.description, 80));
    let gone = NoteChange {
        before: read(&store.dir.join(&file))?,
        after: None,
        line_before: line,
        line_after: None,
        file: file.clone(),
    };
    commit(store, new_change(now_ms(), chat, &file, title, vec![gone]))
}

/// Puts the notes back as they were. False when one of them changed since (undoing would lose
/// what was written after) or the change is no longer kept.
fn undo_in(store: &Store, id: &str) -> Result<bool, String> {
    let _writing = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let mut changes = read_changes(&store.log)?;
    let Some(change) = changes.iter_mut().find(|c| c.id == id) else {
        return Ok(false);
    };
    if change.undone {
        return Ok(true);
    }
    for n in &change.notes {
        if read(&store.dir.join(&n.file))? != n.after {
            return Ok(false);
        }
    }
    apply(&store.dir, &change.notes, false)?;
    change.undone = true;
    write_changes(&store.log, &changes)?;
    Ok(true)
}

fn due(notes: &[Note], now: u64) -> Vec<DueNote> {
    let mut out: Vec<DueNote> = notes
        .iter()
        .filter_map(|n| {
            n.due(now).map(|days| DueNote {
                topic: topic_of(&n.file).to_string(),
                days,
            })
        })
        .collect();
    out.sort_by_key(|n| std::cmp::Reverse(n.days));
    out
}

/// The notes of the folder due for a check, for the prompt that carries its index.
pub(super) fn due_notes(dir: &Path) -> Vec<DueNote> {
    due(&notes(dir).unwrap_or_default(), now_ms())
}

/// A note's words and how often each is there; those that say what it is about count double.
fn words(note: &Note) -> HashMap<String, f64> {
    let mut out: HashMap<String, f64> = HashMap::new();
    for (text, weight) in [
        (note.description.as_str(), 2.0),
        (topic_of(&note.file), 2.0),
        (note.body.as_str(), 1.0),
    ] {
        let folded: String = text.chars().map(fold).collect();
        for w in folded.split(|c: char| !c.is_alphanumeric()) {
            if w.chars().count() >= 3 {
                *out.entry(w.to_string()).or_default() += weight;
            }
        }
    }
    out
}

/// The notes most like `note`, by the words they share: a rare word says more than one most
/// notes have.
fn similar(note: &Note, others: &[Note]) -> Vec<SimilarNote> {
    likeness(note, others)
        .into_iter()
        .take_while(|(score, _)| *score >= SIMILAR_FROM)
        .take(MAX_SIMILAR)
        .map(|(_, n)| SimilarNote {
            topic: topic_of(&n.file).to_string(),
            description: n.description.clone(),
        })
        .collect()
}

/// How alike `note` and each of the others are (0 to 1), the most alike first.
fn likeness<'a>(note: &Note, others: &'a [Note]) -> Vec<(f64, &'a Note)> {
    let mine = words(note);
    let theirs: Vec<HashMap<String, f64>> = others.iter().map(words).collect();
    let mut in_notes: HashMap<&str, f64> = HashMap::new();
    for set in theirs.iter().chain([&mine]) {
        for w in set.keys() {
            *in_notes.entry(w).or_default() += 1.0;
        }
    }
    let total = (others.len() + 1) as f64;
    let weigh = |set: &HashMap<String, f64>| -> HashMap<String, f64> {
        set.iter()
            .map(|(w, n)| {
                // Never zero: with two notes, every word they share is in all of them.
                let rarity = (1.0 + total / in_notes[w.as_str()]).ln();
                (w.clone(), (1.0 + n.ln()) * rarity * rarity)
            })
            .collect()
    };
    let length = |v: &HashMap<String, f64>| v.values().map(|x| x * x).sum::<f64>().sqrt();
    let a = weigh(&mine);
    let mut scored: Vec<(f64, &Note)> = others
        .iter()
        .zip(&theirs)
        .map(|(n, set)| {
            let b = weigh(set);
            let shared: f64 = a.iter().filter_map(|(w, x)| b.get(w).map(|y| x * y)).sum();
            (shared / (length(&a) * length(&b)).max(f64::EPSILON), n)
        })
        .collect();
    scored.sort_by(|x, y| y.0.total_cmp(&x.0));
    scored
}

/// Saves a note on a topic, in place of the ones it replaces.
#[tauri::command(async)]
pub fn nyxs_memory_save(
    workspace: String,
    note: MemoryNote,
    chat: Option<String>,
) -> Result<MemorySaved, String> {
    save_in(&Store::of(&workspace)?, note, chat)
}

#[tauri::command(async)]
pub fn nyxs_memory_forget(
    workspace: String,
    topic: String,
    chat: Option<String>,
) -> Result<MemoryChange, String> {
    forget_in(&Store::of(&workspace)?, &topic, chat)
}

/// A note's text, or the index without a topic.
#[tauri::command(async)]
pub fn nyxs_memory_recall(workspace: String, topic: Option<String>) -> Result<String, String> {
    let store = Store::of(&workspace)?;
    let Some(topic) = topic.filter(|t| !t.trim().is_empty()) else {
        return Ok(read(&store.dir.join(INDEX))?.unwrap_or_default());
    };
    let file = file_for(&topic, &notes(&store.dir)?)?;
    read(&store.dir.join(&file))?.ok_or_else(|| format!("There is no note {:?}.", topic_of(&file)))
}

/// The changes that can still be undone, and those that were.
#[tauri::command(async)]
pub fn nyxs_memory_changes(workspace: String) -> Result<Vec<MemoryChange>, String> {
    let store = Store::of(&workspace)?;
    let changes = read_changes(&store.log)?;
    Ok(changes.iter().map(|c| c.shown(&store.dir)).collect())
}

#[tauri::command(async)]
pub fn nyxs_memory_undo(workspace: String, id: String) -> Result<bool, String> {
    undo_in(&Store::of(&workspace)?, &id)
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct MemoryReview {
    similar: Vec<SimilarNote>,
    due: Vec<DueNote>,
}

/// What to look at after Claude Code wrote the note at `path` with its own tools: the notes like
/// it and those nobody has checked for long. Empty for a file that isn't one of the notes.
#[tauri::command(async)]
pub fn nyxs_memory_review(workspace: String, path: String) -> Result<MemoryReview, String> {
    review_in(&Store::of(&workspace)?, Path::new(&path))
}

fn review_in(store: &Store, path: &Path) -> Result<MemoryReview, String> {
    let (Ok(path), Ok(dir)) = (path.canonicalize(), store.dir.canonicalize()) else {
        return Ok(MemoryReview::default());
    };
    let Some(name) = path.file_name().map(|n| n.to_string_lossy().to_string()) else {
        return Ok(MemoryReview::default());
    };
    if path.parent() != Some(dir.as_path()) {
        return Ok(MemoryReview::default());
    }
    let (mine, others): (Vec<Note>, Vec<Note>) =
        notes(&store.dir)?.into_iter().partition(|n| n.file == name);
    Ok(mine
        .first()
        .map(|note| MemoryReview {
            similar: similar(note, &others),
            due: due(&others, now_ms()),
        })
        .unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(Store, PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let root =
                std::env::temp_dir().join(format!("nyxs-memories-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let store = Store {
                dir: root.join("memory"),
                log: root.join("data/changes.json"),
            };
            Folder(store, root)
        }
        fn index(&self) -> String {
            self.file(INDEX).unwrap_or_default()
        }
        fn file(&self, name: &str) -> Option<String> {
            read(&self.0.dir.join(name)).unwrap()
        }
        fn save(&self, topic: &str, text: &str, replaces: &[&str]) -> Result<MemorySaved, String> {
            let note = MemoryNote {
                topic: topic.into(),
                title: format!("About {topic}"),
                description: format!("What to know: {text}"),
                kind: "project".into(),
                text: text.into(),
                replaces: replaces.iter().map(|s| s.to_string()).collect(),
            };
            save_in(&self.0, note, Some("chat".into()))
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.1);
        }
    }

    #[test]
    fn saves_a_note_with_its_line_in_the_index() {
        let f = Folder::new("save");
        let r = f
            .save("Modelo de sesión", "Tokens live 15 minutes", &[])
            .unwrap();
        assert_eq!(r.change.action, "saved");
        assert_eq!(r.change.topic, "modelo-de-sesion");
        assert_eq!(
            f.index(),
            "- [About Modelo de sesión](modelo-de-sesion.md) — What to know: Tokens live 15 minutes\n"
        );
        let text = f.file("modelo-de-sesion.md").unwrap();
        let (fields, body) = frontmatter(&text);
        assert_eq!(
            fields["description"],
            "What to know: Tokens live 15 minutes"
        );
        assert_eq!(fields["type"], "project");
        assert_eq!(body, "Tokens live 15 minutes\n");
    }

    #[test]
    fn a_topic_with_a_note_changes_it_only_when_asked_to() {
        let f = Folder::new("topic");
        f.save("auth", "Uses JWT", &[]).unwrap();
        let refused = f.save("Auth.md", "Uses sessions", &[]).unwrap_err();
        assert!(refused.contains("Uses JWT"), "{refused}");
        let r = f.save("auth", "Uses sessions", &["auth"]).unwrap();
        assert_eq!(r.change.action, "updated");
        assert!(f.file("auth.md").unwrap().contains("Uses sessions"));
        assert_eq!(f.index().lines().count(), 1);
    }

    #[test]
    fn a_note_takes_the_place_of_others_and_undo_brings_them_back() {
        let f = Folder::new("undo");
        f.save("deploy-a", "Deploy with ssh", &[]).unwrap();
        f.save("deploy-b", "Deploy on fridays", &[]).unwrap();
        let before = f.index();
        let r = f
            .save("deploy", "Deploy with CI", &["deploy-a", "deploy-b"])
            .unwrap();
        let replaced: Vec<&str> = r.change.replaced.iter().map(|n| n.title.as_str()).collect();
        assert_eq!(replaced, ["About deploy-a", "About deploy-b"]);
        assert_eq!(r.change.text, "Deploy with CI");
        assert_eq!(r.change.description, "What to know: Deploy with CI");
        assert!(f.file("deploy-a.md").is_none());
        assert_eq!(f.index().lines().count(), 1);

        assert!(undo_in(&f.0, &r.change.id).unwrap());
        assert!(f.file("deploy.md").is_none());
        assert!(f.file("deploy-b.md").unwrap().contains("fridays"));
        assert_eq!(f.index(), before);
        assert!(read_changes(&f.0.log).unwrap().last().unwrap().undone);
    }

    #[test]
    fn undo_leaves_a_note_that_changed_since() {
        let f = Folder::new("undo-late");
        let r = f.save("auth", "Uses JWT", &[]).unwrap();
        std::fs::write(f.0.dir.join("auth.md"), "edited by hand").unwrap();
        assert!(!undo_in(&f.0, &r.change.id).unwrap());
        assert_eq!(f.file("auth.md").unwrap(), "edited by hand");
    }

    #[test]
    fn forgets_a_note_and_keeps_the_rest_of_the_index() {
        let f = Folder::new("forget");
        f.save("one", "First", &[]).unwrap();
        f.save("two", "Second", &[]).unwrap();
        let c = forget_in(&f.0, "one", None).unwrap();
        assert_eq!((c.action, c.title.as_str()), ("forgotten", "About one"));
        assert!(f.index().contains("two.md") && !f.index().contains("one.md"));
        assert!(forget_in(&f.0, "one", None).is_err());
        assert!(undo_in(&f.0, &c.id).unwrap());
        assert!(f.file("one.md").unwrap().contains("First"));
    }

    #[test]
    fn never_leaves_the_folder_nor_keeps_a_secret() {
        let f = Folder::new("safe");
        let r = f.save("../../outside", "Text", &[]).unwrap();
        assert_eq!(r.change.topic, "outside");
        assert!(f.0.dir.join("outside.md").is_file());
        assert!(f.save("MEMORY", "Text", &[]).is_err());
        assert!(f.save("...", "Text", &[]).is_err());
        let key = format!("The key is ghp_{}", "a1B2c3D4e5F6".repeat(3));
        let refused = f.save("key", &key, &[]).unwrap_err();
        assert!(refused.contains("password or key"), "{refused}");
        assert!(f.file("key.md").is_none());
    }

    #[test]
    fn names_the_notes_about_the_same_thing() {
        let f = Folder::new("similar");
        f.save(
            "deploy-steps",
            "Deploy the website with coolify from the main branch, then purge the cloudflare cache",
            &[],
        )
        .unwrap();
        f.save("corner-radius", "Corners are 8px at most in the app", &[])
            .unwrap();
        f.save("icons", "Icons come from lucide, 16px wide", &[])
            .unwrap();
        let r = f
            .save(
                "website-release",
                "The website is deployed with coolify; the cloudflare cache is purged by hand",
                &[],
            )
            .unwrap();
        let topics: Vec<&str> = r.similar.iter().map(|s| s.topic.as_str()).collect();
        assert_eq!(topics, ["deploy-steps"]);

        let path = f.0.dir.join("website-release.md");
        assert_eq!(
            review_in(&f.0, &path).unwrap().similar[0].topic,
            "deploy-steps"
        );
        let elsewhere = f.1.join("website-release.md");
        std::fs::write(&elsewhere, "x").unwrap();
        assert!(review_in(&f.0, &elsewhere).unwrap().similar.is_empty());
    }

    #[test]
    fn tells_two_notes_that_disagree_from_two_unrelated_ones() {
        let parse = |file: &str, description: &str, body: &str| {
            let text = format!("---\ndescription: {description}\n---\n\n{body}");
            Note::parse(file, &text, 0)
        };
        let cents = || {
            parse(
                "amount-storage.md",
                "Los importes del proyecto se guardan como enteros en céntimos.",
                "Los importes de este proyecto se almacenan como enteros en céntimos para evitar pérdidas de precisión. Al trabajar con importes, tratarlos siempre como valores enteros.",
            )
        };
        let euros = parse(
            "importes-en-euros.md",
            "Los importes de este proyecto se guardan en euros con decimales.",
            "Los importes de este proyecto se guardan en euros con decimales (por ejemplo 12.50 €). Al leer o escribir importes, tratarlos como euros.",
        );
        let dates = parse(
            "fechas-en-utc.md",
            "En este proyecto todas las fechas se guardan siempre en UTC.",
            "Decisión del 12 de diciembre de 2026: hay clientes en varios países, así que no se usa la hora local. Convertir a la zona horaria del usuario solo al mostrarla.",
        );
        let score = |a: &Note| likeness(a, &[cents()])[0].0;
        assert!(score(&euros) >= SIMILAR_FROM, "{}", score(&euros));
        assert!(score(&dates) < SIMILAR_FROM, "{}", score(&dates));
    }

    #[test]
    fn only_old_project_notes_are_due() {
        let now = 200 * 86_400_000;
        let at = |kind: &str, days: u64| {
            Note::parse(
                &format!("{kind}-{days}.md"),
                &format!("---\nmetadata:\n  type: {kind}\n---\nText"),
                now - days * 86_400_000,
            )
        };
        let all = [
            at("project", 91),
            at("project", 10),
            at("feedback", 150),
            at("project", 120),
        ];
        let topics: Vec<String> = due(&all, now).into_iter().map(|n| n.topic).collect();
        assert_eq!(topics, ["project-120", "project-91"]);
    }

    #[test]
    fn the_index_keeps_its_other_lines_and_line_ends() {
        let index = "# Notes\r\n\r\n- [A](a.md) — one\r\n- [B](b.md) — two\r\n";
        let out = with_line(index, "a.md", Some("- [A](a.md) — new"));
        assert_eq!(
            out,
            "# Notes\r\n\r\n- [A](a.md) — new\r\n- [B](b.md) — two\r\n"
        );
        assert_eq!(
            with_line(&out, "a.md", None),
            "# Notes\r\n\r\n- [B](b.md) — two\r\n"
        );
    }

    /// `NYXS_NOTES_DIR=<a memory folder> cargo test --lib -- --ignored similar_in_a_real_folder --nocapture`
    /// lists each note's most alike, to tune SIMILAR_FROM.
    #[test]
    #[ignore]
    fn similar_in_a_real_folder() {
        let Some(dir) = std::env::var_os("NYXS_NOTES_DIR") else {
            return;
        };
        let mut all = notes(Path::new(&dir)).unwrap();
        for _ in 0..all.len() {
            let n = all.remove(0);
            let near: Vec<String> = likeness(&n, &all)
                .iter()
                .take(4)
                .map(|(score, o)| format!("{score:.2} {}", o.file))
                .collect();
            println!("{} -> {near:?}", n.file);
            all.push(n);
        }
    }
}
