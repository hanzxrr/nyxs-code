use super::vfs;
use super::*;

/// The folder of a project's sessions, its data folder: on this PC, or on the remote machine for
/// an `ssh://` project (see `project_paths::project_data_dir_str`). A path or an `ssh://` URI.
/// The same folder as every other feature's, which `project_data_dir` moves to its new name.
pub(super) fn sessions_dir(workspace: &str) -> Result<String, String> {
    if workspace.is_empty() {
        return Err("A workspace is required for sessions".to_string());
    }
    crate::project_paths::project_data_dir_str(workspace).ok_or_else(|| {
        if crate::remote::is_remote(workspace) {
            "Couldn't reach the remote machine to read its sessions.".to_string()
        } else {
            "Couldn't find the home folder for sessions.".to_string()
        }
    })
}

fn session_jsonl(workspace: &str, session_id: &str) -> Result<String, String> {
    Ok(vfs::join(
        &sessions_dir(workspace)?,
        &format!("{}.jsonl", safe_component(session_id)),
    ))
}

pub(super) fn session_meta_path(workspace: &str, session_id: &str) -> Result<String, String> {
    Ok(vfs::join(
        &sessions_dir(workspace)?,
        &format!("{}.meta.json", safe_component(session_id)),
    ))
}

/// The folder, in a project's data folder, with one empty file per deleted session. Written
/// before the session's files are removed, so the delete holds against whatever writes the
/// session afterwards: a save already on its way, another window, another Nyxs on the same
/// project. Sessions with a mark are never listed nor written again.
const DELETED_SESSIONS: &str = ".deleted-sessions";

fn deleted_mark(workspace: &str, session_id: &str) -> Result<String, String> {
    Ok(vfs::join(
        &vfs::join(&sessions_dir(workspace)?, DELETED_SESSIONS),
        &safe_component(session_id),
    ))
}

/// The folder, in a project's data folder, where a deleted session's files wait in case the
/// user takes the delete back (`nyxs_session_restore`, the only way out of it). Nothing lists
/// or searches it.
const TRASH: &str = ".trash";

/// How long a deleted session's files are kept.
const TRASH_KEEP: Duration = Duration::from_secs(7 * 86_400);

/// A session's transcript and meta, each with its place in the trash.
fn trash_pairs(workspace: &str, session_id: &str) -> Result<[(String, String); 2], String> {
    let trash = vfs::join(&sessions_dir(workspace)?, TRASH);
    let id = safe_component(session_id);
    Ok([
        (
            session_jsonl(workspace, session_id)?,
            vfs::join(&trash, &format!("{id}.jsonl")),
        ),
        (
            session_meta_path(workspace, session_id)?,
            vfs::join(&trash, &format!("{id}.meta.json")),
        ),
    ])
}

/// Moves a file, saying whether there was one.
fn move_if_there(from: &str, to: &str) -> std::io::Result<bool> {
    match vfs::rename(from, to) {
        Ok(()) => Ok(true),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

/// Removes for good what was deleted longer than `keep` ago in a project's data folder, with its
/// file backups. A session's mark was written when it was deleted, so its date is the delete's.
/// The mark itself stays: the session is still deleted.
fn purge_trash(dir: &str, keep: Duration) {
    let Ok(files) = vfs::read_dir(&vfs::join(dir, TRASH)) else {
        return;
    };
    let cutoff = SystemTime::now()
        .checked_sub(keep)
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64);
    let marks: HashMap<String, u64> = vfs::read_dir(&vfs::join(dir, DELETED_SESSIONS))
        .map(|m| m.into_iter().map(|e| (e.name, e.mtime)).collect())
        .unwrap_or_default();
    for file in files {
        let Some(id) = file
            .name
            .strip_suffix(".meta.json")
            .or_else(|| file.name.strip_suffix(".jsonl"))
        else {
            continue;
        };
        // Without a mark its delete's date isn't known: the file's own decides.
        if marks.get(id).copied().unwrap_or(file.mtime) > cutoff {
            continue;
        }
        let _ = vfs::remove_file(&vfs::join(&vfs::join(dir, TRASH), &file.name));
        if !crate::remote::is_remote(dir) {
            let _ = fs::remove_dir_all(Path::new(dir).join("file-history").join(id));
        }
    }
}

pub(crate) fn session_is_deleted(workspace: &str, session_id: &str) -> bool {
    deleted_mark(workspace, session_id).is_ok_and(|p| vfs::exists(&p))
}

/// How long a save waits for another Nyxs. After that it goes ahead, as it did before there was a
/// lock: a process stuck with it must not keep this one from saving.
const SESSION_LOCK_WAIT: Duration = Duration::from_secs(3);

/// Runs `change` with the session's files to itself: the check that a save, a delete or a restore
/// makes and the write after it are one step for this Nyxs and any other on this PC. A remote project's are only locked in this
/// process; another PC's writes are told by the file having changed (`TranscriptStamp`).
fn with_session<T>(
    workspace: &str,
    session_id: &str,
    change: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    let local = text_io::edit_lock(&session_jsonl(workspace, session_id)?);
    let _local = local.lock().unwrap_or_else(|e| e.into_inner());
    let dir = sessions_dir(workspace)?;
    let _shared = (!crate::remote::is_remote(&dir))
        .then(|| FileLock::acquire(&Path::new(&dir).join(".sessions.lock"), SESSION_LOCK_WAIT))
        .flatten();
    change()
}

fn ensure_dir_of(path: &str) -> Result<(), String> {
    // A remote write makes its own folders.
    if crate::remote::is_remote(path) {
        return Ok(());
    }
    if let Some(parent) = Path::new(path).parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Couldn't create the sessions folder: {e}"))?;
    }
    Ok(())
}

#[tauri::command(async)]
pub fn nyxs_session_append(
    workspace: String,
    session_id: String,
    line: String,
) -> Result<(), String> {
    with_session(&workspace, &session_id, || {
        if session_is_deleted(&workspace, &session_id) {
            return Ok(());
        }
        let path = session_jsonl(&workspace, &session_id)?;
        ensure_dir_of(&path)?;
        let mut buf = line;
        buf.push('\n');
        vfs::append(&path, buf.as_bytes())
            .map_err(|e| format!("Couldn't write to the session: {e}"))
    })
}

fn unchanged(path: &str, content: impl AsRef<[u8]>) -> bool {
    vfs::read(path).is_ok_and(|existing| existing == content.as_ref())
}

/// What this process last wrote to a transcript: its size and time on disk then, and a hash of
/// the content. While the file still has that size and time, the next save knows what's in it
/// without reading it back (a trip over SSH for a remote project, and transcripts grow large).
#[derive(Clone, Copy)]
struct Written {
    len: u64,
    mtime: u64,
    hash: u64,
}

static WRITTEN: OnceLock<Mutex<HashMap<String, Written>>> = OnceLock::new();

fn written() -> std::sync::MutexGuard<'static, HashMap<String, Written>> {
    WRITTEN
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

fn content_hash(bytes: &[u8]) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    bytes.hash(&mut h);
    h.finish()
}

/// A transcript's size and time on disk: how the app tells the version it knows from one written
/// by another PC on the same remote project, or by another Nyxs.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, serde::Deserialize)]
pub struct TranscriptStamp {
    len: u64,
    mtime: u64,
}

/// The transcript's stamp, `None` when there's no file. Any other failure is an error: a file that
/// couldn't be looked at isn't a missing one.
fn transcript_stamp(path: &str) -> Result<Option<TranscriptStamp>, String> {
    match vfs::metadata(path) {
        Ok(m) => Ok(Some(TranscriptStamp {
            len: m.len,
            mtime: m.mtime,
        })),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Couldn't read the session ({path}): {e}")),
    }
}

/// What became of a transcript's save.
#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptSave {
    /// The file as it is now; none when nothing was written (a deleted session).
    stamp: Option<TranscriptStamp>,
    /// The file isn't the one the caller knows and holds something else: nothing was written. The
    /// caller reads it and saves both together.
    changed_elsewhere: bool,
}

/// How a save changes the transcript, from what is known of the file now.
#[derive(Debug, PartialEq)]
enum TranscriptWrite {
    Unchanged,
    /// The file holds the first `n` bytes of the new content: only the rest goes.
    Append(usize),
    Replace,
}

fn plan_transcript_write(
    path: &str,
    on_disk: Option<TranscriptStamp>,
    content: &[u8],
) -> TranscriptWrite {
    let Some(on_disk) = on_disk else {
        return TranscriptWrite::Replace;
    };
    let last = written().get(path).copied();
    if let Some(w) = last.filter(|w| w.len == on_disk.len && w.mtime == on_disk.mtime) {
        let len = w.len as usize;
        if content.len() == len && content_hash(content) == w.hash {
            return TranscriptWrite::Unchanged;
        }
        if content.len() > len && content_hash(&content[..len]) == w.hash {
            return TranscriptWrite::Append(len);
        }
        return TranscriptWrite::Replace;
    }
    // Written by someone else, or before this run: only content of the same size can be the same.
    if on_disk.len == content.len() as u64 && unchanged(path, content) {
        TranscriptWrite::Unchanged
    } else {
        TranscriptWrite::Replace
    }
}

/// Notes what the transcript holds after a write: for the next save, and for the listing's
/// message count, which then doesn't read the file again.
fn record_transcript(path: &str, content: &[u8]) -> Option<TranscriptStamp> {
    let Ok(m) = vfs::metadata(path) else {
        written().remove(path);
        return None;
    };
    written().insert(
        path.to_string(),
        Written {
            len: m.len,
            mtime: m.mtime,
            hash: content_hash(content),
        },
    );
    let count = content.iter().filter(|&&c| c == b'\n').count();
    remember(&COUNTS, path, m.len, m.mtime, count);
    Some(TranscriptStamp {
        len: m.len,
        mtime: m.mtime,
    })
}

#[cfg(test)]
mod unchanged_tests {
    use super::*;

    #[test]
    fn only_identical_content_counts_as_unchanged() {
        let path = std::env::temp_dir().join(format!(
            "nyxs-session-unchanged-{}.jsonl",
            std::process::id()
        ));
        let p = path.to_string_lossy().to_string();
        assert!(!unchanged(
            &p, "a
"
        ));
        fs::write(
            &path, "a
",
        )
        .unwrap();
        assert!(unchanged(
            &p, "a
"
        ));
        assert!(!unchanged(
            &p, "a
b
"
        ));
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn a_save_knows_what_it_wrote_without_reading_it_back() {
        let path =
            std::env::temp_dir().join(format!("nyxs-session-plan-{}.jsonl", std::process::id()));
        let p = path.to_string_lossy().to_string();
        let _ = fs::remove_file(&path);
        let plan =
            |content: &[u8]| plan_transcript_write(&p, transcript_stamp(&p).unwrap(), content);
        assert_eq!(plan(b"a\n"), TranscriptWrite::Replace);
        fs::write(&path, "a\n").unwrap();
        record_transcript(&p, b"a\n");
        let same = plan(b"a\n");
        let grown = plan(b"a\nb\n");
        let other = plan(b"c\nd\n");
        let meta = vfs::metadata(&p).unwrap();
        // The count comes from the write: gone from disk, it's still known at that size and time.
        fs::remove_file(&path).unwrap();
        let count = message_count(&p, meta.len, meta.mtime);
        // Changed by someone else: compared with what's on disk, not with what was written.
        fs::write(&path, "a\nb\nc\n").unwrap();
        let foreign_same = plan(b"a\nb\nc\n");
        let foreign_grown = plan(b"a\nb\nc\nd\n");
        let _ = fs::remove_file(&path);
        assert_eq!(
            (same, grown, other, count),
            (
                TranscriptWrite::Unchanged,
                TranscriptWrite::Append(2),
                TranscriptWrite::Replace,
                1
            )
        );
        assert_eq!(foreign_same, TranscriptWrite::Unchanged);
        assert_eq!(foreign_grown, TranscriptWrite::Replace);
    }

    #[test]
    fn a_grown_transcript_is_appended_to_and_ends_up_whole() {
        std::env::set_var(
            "NYXS_PROJECTS_ROOT",
            std::env::temp_dir().join("nyxs-test-projects"),
        );
        let ws = format!(r"C:\nyxs-append-{}\App", std::process::id());
        let id = "grown-session".to_string();
        let write = |c: &str, known: Option<TranscriptStamp>| {
            let save =
                nyxs_session_write_transcript(ws.clone(), id.clone(), c.into(), known).unwrap();
            assert!(!save.changed_elsewhere);
            save.stamp
        };
        let first = write("{\"a\":1}\n", None);
        let grown = write("{\"a\":1}\n{\"b\":2}\n", first);
        let after_append = fs::read_to_string(session_jsonl(&ws, &id).unwrap()).unwrap();
        write("{\"c\":3}\n", grown);
        let after_replace = fs::read_to_string(session_jsonl(&ws, &id).unwrap()).unwrap();
        let _ = fs::remove_dir_all(sessions_dir(&ws).unwrap());
        assert_eq!(after_append, "{\"a\":1}\n{\"b\":2}\n");
        assert_eq!(after_replace, "{\"c\":3}\n");
    }

    #[test]
    fn a_transcript_changed_elsewhere_is_never_written_over() {
        std::env::set_var(
            "NYXS_PROJECTS_ROOT",
            std::env::temp_dir().join("nyxs-test-projects"),
        );
        let ws = format!(r"C:\nyxs-elsewhere-{}\App", std::process::id());
        let id = "shared-session".to_string();
        let write = |c: &str, known: Option<TranscriptStamp>| {
            nyxs_session_write_transcript(ws.clone(), id.clone(), c.into(), known).unwrap()
        };
        let path = session_jsonl(&ws, &id).unwrap();
        let mine = write("{\"a\":1}\n", None).stamp;
        let seen = nyxs_session_read_meta(ws.clone(), id.clone(), Some(true)).unwrap();
        // Another PC goes on with the session.
        fs::write(&path, "{\"a\":1}\n{\"b\":2}\n").unwrap();
        let stale = write("{\"a\":1}\n{\"c\":3}\n", mine);
        let unknown = write("{\"a\":1}\n{\"c\":3}\n", None);
        let kept = fs::read_to_string(&path).unwrap();
        // The same content isn't a conflict, whoever wrote it.
        let same = write("{\"a\":1}\n{\"b\":2}\n", mine);
        let merged = write("{\"a\":1}\n{\"b\":2}\n{\"c\":3}\n", same.stamp);
        let _ = fs::remove_dir_all(sessions_dir(&ws).unwrap());
        assert!(mine.is_some() && seen.stamp == mine);
        assert!(stale.changed_elsewhere && unknown.changed_elsewhere);
        assert_eq!(kept, "{\"a\":1}\n{\"b\":2}\n");
        assert!(!same.changed_elsewhere && same.stamp.is_some());
        assert!(!merged.changed_elsewhere && merged.stamp.is_some());
    }
}

/// Saves the transcript over the version the caller knows (`known`; none: it knows of no file). One that
/// changed since is left alone (`changed_elsewhere`): the project of a remote machine is used from
/// several PCs, and writing an older copy over it lost the messages of the others.
#[tauri::command(async)]
pub fn nyxs_session_write_transcript(
    workspace: String,
    session_id: String,
    content: String,
    known: Option<TranscriptStamp>,
) -> Result<TranscriptSave, String> {
    with_session(&workspace, &session_id, || {
        write_transcript(&workspace, &session_id, content.as_bytes(), known)
    })
}

fn write_transcript(
    workspace: &str,
    session_id: &str,
    bytes: &[u8],
    known: Option<TranscriptStamp>,
) -> Result<TranscriptSave, String> {
    if session_is_deleted(workspace, session_id) {
        return Ok(TranscriptSave::default());
    }
    let path = session_jsonl(workspace, session_id)?;
    let on_disk = transcript_stamp(&path)?;
    let saved = |stamp| {
        Ok(TranscriptSave {
            stamp,
            changed_elsewhere: false,
        })
    };
    if let Some(now) = on_disk.filter(|now| known != Some(*now)) {
        if now.len == bytes.len() as u64 && unchanged(&path, bytes) {
            return saved(on_disk);
        }
        // An empty file has nothing to lose.
        if now.len > 0 {
            return Ok(TranscriptSave {
                stamp: None,
                changed_elsewhere: true,
            });
        }
    }
    // The transcript's mtime orders Recents, so only real changes may touch it: opening a
    // session saves it again with the same content, which used to bump it to the top.
    let result = match plan_transcript_write(&path, on_disk, bytes) {
        TranscriptWrite::Unchanged => return saved(on_disk),
        // Messages added after the ones on disk. A crash mid-append leaves a partial last line,
        // which reading skips, and the next save (the file no longer as written) replaces it.
        TranscriptWrite::Append(from) => vfs::append(&path, &bytes[from..]),
        TranscriptWrite::Replace => {
            ensure_dir_of(&path)?;
            vfs::write_atomic(&path, bytes)
        }
    };
    match result {
        Ok(()) => saved(record_transcript(&path, bytes)),
        Err(e) => {
            written().remove(&path);
            Err(format!("Couldn't save the session: {e}"))
        }
    }
}

/// Saves the session's meta, which the app edits from what it read (`expected`, "" for none). False,
/// and nothing written, when the file holds something else by now: another window renamed or
/// archived the session, and the caller makes its change again on that. A file that can't be read
/// is an error, never written over.
#[tauri::command(async)]
pub fn nyxs_session_write_meta(
    workspace: String,
    session_id: String,
    json: String,
    expected: Option<String>,
) -> Result<bool, String> {
    with_session(&workspace, &session_id, || {
        if session_is_deleted(&workspace, &session_id) {
            return Ok(true);
        }
        let path = session_meta_path(&workspace, &session_id)?;
        if let Some(expected) = expected {
            if read_session_file(&path)? != expected {
                return Ok(false);
            }
        }
        ensure_dir_of(&path)?;
        vfs::write_atomic(&path, json.as_bytes())
            .map_err(|e| format!("Couldn't save the session: {e}"))?;
        Ok(true)
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionData {
    transcript: String,
    meta: String,
    /// Why the files couldn't be read; both are then empty and must not be taken for the session.
    error: Option<String>,
    /// The session's folder on this PC, for the app to offer opening it when `error` is set;
    /// none for a remote project's, which can't be opened here.
    dir: Option<String>,
    /// The transcript's, when asked for; none when it has no file.
    stamp: Option<TranscriptStamp>,
}

#[tauri::command(async)]
pub fn nyxs_session_read(workspace: String, session_id: String) -> Result<SessionData, String> {
    Ok(read_session_data(
        sessions_dir(&workspace)?,
        &session_jsonl(&workspace, &session_id)?,
        &session_meta_path(&workspace, &session_id)?,
    ))
}

/// Only the session's meta (`transcript` is left empty): what edits of the meta (a rename, a PR
/// link, a save) read, without sending the whole transcript over IPC. `with_stamp` adds the
/// transcript's size and time, which tell whether it changed since it was last read.
#[tauri::command(async)]
pub fn nyxs_session_read_meta(
    workspace: String,
    session_id: String,
    with_stamp: Option<bool>,
) -> Result<SessionData, String> {
    let mut data = read_meta_data(
        sessions_dir(&workspace)?,
        &session_meta_path(&workspace, &session_id)?,
    );
    if with_stamp == Some(true) && data.error.is_none() {
        match transcript_stamp(&session_jsonl(&workspace, &session_id)?) {
            Ok(stamp) => data.stamp = stamp,
            Err(e) => data.error = Some(e),
        }
    }
    Ok(data)
}

/// A run of a transcript's lines. A session is read from its end towards its start
/// (`nyxs_session_read_tail`, then `nyxs_session_read_before`), so a long one doesn't come over IPC
/// and get parsed in the window as one piece.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptPage {
    /// The lines, in file order, without empty ones.
    lines: Vec<String>,
    /// Where the first line starts, the cursor of the page before it: 0 once the start is reached.
    start: u64,
    /// The file's size and time when it was read. The pages before are read only from this same
    /// file: one changed in between answers an error, and the app reads it whole instead.
    len: u64,
    mtime: u64,
}

/// A page stops at this many bytes (once it has a line) or lines, whichever comes first.
const PAGE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_PAGE_LINES: usize = 2000;

#[tauri::command(async)]
pub fn nyxs_session_read_tail(
    workspace: String,
    session_id: String,
    limit: usize,
) -> Result<TranscriptPage, String> {
    read_page(&session_jsonl(&workspace, &session_id)?, None, limit)
}

#[tauri::command(async)]
pub fn nyxs_session_read_before(
    workspace: String,
    session_id: String,
    cursor: u64,
    len: u64,
    mtime: u64,
    limit: usize,
) -> Result<TranscriptPage, String> {
    read_page(
        &session_jsonl(&workspace, &session_id)?,
        Some((cursor, len, mtime)),
        limit,
    )
}

/// The page that ends at the end of the file, or at `before`'s cursor in the file of that size and
/// time. A remote transcript comes whole in the first page: each page would read it all over SSH.
fn read_page(
    path: &str,
    before: Option<(u64, u64, u64)>,
    limit: usize,
) -> Result<TranscriptPage, String> {
    const CHANGED: &str = "The session changed while it was read";
    let limit = limit.clamp(1, MAX_PAGE_LINES);
    let on_disk = match vfs::metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound && before.is_none() => {
            return Ok(TranscriptPage {
                lines: Vec::new(),
                start: 0,
                len: 0,
                mtime: 0,
            })
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(CHANGED.to_string()),
        Err(e) => return Err(format!("Couldn't read the session ({path}): {e}")),
    };
    let end = match before {
        Some((cursor, len, mtime)) => {
            if on_disk.len != len || on_disk.mtime != mtime || cursor > len {
                return Err(CHANGED.to_string());
            }
            cursor
        }
        None => on_disk.len,
    };
    let read_err = |e: std::io::Error| format!("Couldn't read the session ({path}): {e}");
    if crate::remote::is_remote(path) {
        let bytes = vfs::read(path).map_err(read_err)?;
        let end = (end as usize).min(bytes.len());
        return Ok(TranscriptPage {
            lines: split_lines(&bytes[..end]),
            start: 0,
            len: bytes.len() as u64,
            mtime: on_disk.mtime,
        });
    }
    use std::io::{Read, Seek, SeekFrom};
    let mut f = fs::File::open(path).map_err(read_err)?;
    let start = page_start(&mut f, end, limit, PAGE_BYTES).map_err(read_err)?;
    let mut bytes = vec![0u8; (end - start) as usize];
    f.seek(SeekFrom::Start(start)).map_err(read_err)?;
    f.read_exact(&mut bytes).map_err(read_err)?;
    Ok(TranscriptPage {
        lines: split_lines(&bytes),
        start,
        len: on_disk.len,
        mtime: on_disk.mtime,
    })
}

/// Where the page that ends at `end` starts: after the newline `limit` lines back, or the first
/// line start at which the page reaches `budget` bytes, or the start of the file. The byte before
/// `end` is the last line's own newline, so the scan begins before it.
fn page_start(f: &mut fs::File, end: u64, limit: usize, budget: u64) -> std::io::Result<u64> {
    use std::io::{Read, Seek, SeekFrom};
    let mut buf = vec![0u8; 64 * 1024];
    let mut found = 0;
    let mut pos = end.saturating_sub(1);
    while pos > 0 {
        let from = pos.saturating_sub(buf.len() as u64);
        let n = (pos - from) as usize;
        f.seek(SeekFrom::Start(from))?;
        f.read_exact(&mut buf[..n])?;
        for i in (0..n).rev() {
            if buf[i] != b'\n' {
                continue;
            }
            let line_start = from + i as u64 + 1;
            found += 1;
            if found >= limit || end - line_start >= budget {
                return Ok(line_start);
            }
        }
        pos = from;
    }
    Ok(0)
}

/// A transcript's lines, without empty ones or a `\r` before the newline. Bad UTF-8 costs only
/// the bad bytes, as when the whole file is read.
fn split_lines(bytes: &[u8]) -> Vec<String> {
    bytes
        .split(|&b| b == b'\n')
        .map(|l| l.strip_suffix(b"\r").unwrap_or(l))
        .filter(|l| l.iter().any(|b| !b.is_ascii_whitespace()))
        .map(|l| String::from_utf8_lossy(l).into_owned())
        .collect()
}

#[cfg(test)]
mod page_tests {
    use super::*;

    #[test]
    fn a_transcript_is_read_in_pages_from_its_end() {
        let path =
            std::env::temp_dir().join(format!("nyxs-session-page-{}.jsonl", std::process::id()));
        let p = path.to_string_lossy().to_string();
        let lines: Vec<String> = (0..10).map(|i| format!("{{\"n\":{i}}}")).collect();
        fs::write(&path, lines.join("\n") + "\n\n").unwrap();
        let mut pages = vec![read_page(&p, None, 4).unwrap()];
        while pages[0].start > 0 {
            let last = &pages[0];
            let before = (last.start, last.len, last.mtime);
            pages.insert(0, read_page(&p, Some(before), 4).unwrap());
        }
        let first = &pages[0];
        let stale = read_page(&p, Some((first.start, first.len + 1, first.mtime)), 4);
        let _ = fs::remove_file(&path);
        let missing = read_page(&p, None, 4).unwrap();
        let counts: Vec<usize> = pages.iter().map(|pg| pg.lines.len()).collect();
        let all: Vec<String> = pages.into_iter().flat_map(|pg| pg.lines).collect();
        // The blank line at the end counts as a line of the last page, but isn't returned.
        assert_eq!(counts, vec![3, 4, 3]);
        assert_eq!(all, lines);
        assert!(stale.is_err());
        assert_eq!((missing.lines.len(), missing.start, missing.len), (0, 0, 0));
    }

    #[test]
    fn a_page_stops_at_its_byte_budget_but_keeps_a_line_bigger_than_it() {
        let path =
            std::env::temp_dir().join(format!("nyxs-session-budget-{}.jsonl", std::process::id()));
        fs::write(&path, "aaaa\nbbbbbbbbbb\ncc\r\n").unwrap();
        let mut f = fs::File::open(&path).unwrap();
        let end = fs::metadata(&path).unwrap().len();
        let small = page_start(&mut f, end, 100, 4).unwrap();
        let tiny = page_start(&mut f, small, 100, 4).unwrap();
        let _ = fs::remove_file(&path);
        assert_eq!((small, tiny), (16, 5));
        assert_eq!(
            split_lines(b"x\r\n \n\ny"),
            vec!["x".to_string(), "y".to_string()]
        );
    }
}

fn read_meta_data(dir: String, meta: &str) -> SessionData {
    let dir = (!crate::remote::is_remote(&dir)).then_some(dir);
    match read_session_file(meta) {
        Ok(meta) => SessionData {
            transcript: String::new(),
            meta,
            error: None,
            dir,
            stamp: None,
        },
        Err(e) => SessionData {
            transcript: String::new(),
            meta: String::new(),
            error: Some(e),
            dir,
            stamp: None,
        },
    }
}

fn read_session_data(dir: String, transcript: &str, meta: &str) -> SessionData {
    let dir = (!crate::remote::is_remote(&dir)).then_some(dir);
    let read = read_session_file(transcript).and_then(|t| Ok((t, read_session_file(meta)?)));
    match read {
        Ok((transcript, meta)) => SessionData {
            transcript,
            meta,
            error: None,
            dir,
            stamp: None,
        },
        Err(e) => SessionData {
            transcript: String::new(),
            meta: String::new(),
            error: Some(e),
            dir,
            stamp: None,
        },
    }
}

/// A session file's text, `""` when it doesn't exist. Any other failure (a file another process
/// holds for a moment on Windows, a dropped SSH link) is an error: read as `""`, the session
/// would open empty and its next save would replace it. Bad UTF-8 costs only the bad bytes.
fn read_session_file(path: &str) -> Result<String, String> {
    match vfs::read(path) {
        Ok(bytes) => Ok(String::from_utf8_lossy(&bytes).into_owned()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(format!("Couldn't read the session ({path}): {e}")),
    }
}

#[cfg(test)]
mod read_tests {
    use super::*;

    #[test]
    fn reading_a_session_file_only_answers_empty_when_it_is_missing() {
        let dir = std::env::temp_dir().join(format!("nyxs-session-read-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = |name: &str| dir.join(name).to_string_lossy().to_string();
        fs::write(dir.join("bad.jsonl"), b"{\"content\":\"caf\xE9\"}\n").unwrap();
        // A folder where the file should be: it's there, but reading it fails.
        fs::create_dir_all(dir.join("locked.jsonl")).unwrap();
        let missing = read_session_file(&path("none.jsonl"));
        let lossy = read_session_file(&path("bad.jsonl"));
        let failed = read_session_file(&path("locked.jsonl"));
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(missing, Ok(String::new()));
        assert_eq!(lossy, Ok("{\"content\":\"caf\u{FFFD}\"}\n".to_string()));
        assert!(failed.is_err());
    }

    #[test]
    fn an_unreadable_session_comes_back_as_an_error_with_its_folder() {
        let dir = std::env::temp_dir().join(format!("nyxs-session-data-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("s.meta.json")).unwrap();
        fs::write(dir.join("s.jsonl"), "{}\n").unwrap();
        let p = |name: &str| dir.join(name).to_string_lossy().to_string();
        let data = read_session_data(p(""), &p("s.jsonl"), &p("s.meta.json"));
        let fine = read_session_data(p(""), &p("s.jsonl"), &p("none.meta.json"));
        let _ = fs::remove_dir_all(&dir);
        assert!(data.error.is_some());
        assert_eq!((data.transcript.as_str(), data.meta.as_str()), ("", ""));
        assert_eq!(data.dir, Some(p("")));
        let remote = read_session_data("ssh://box/home/me/.nyxs/projects/r".into(), "", "");
        assert_eq!(remote.dir, None);
        assert_eq!(fine.error, None);
        assert_eq!(fine.transcript, "{}\n");
    }
}

#[cfg(test)]
mod list_tests {
    use super::*;

    #[test]
    fn a_deleted_session_is_never_written_or_listed_again() {
        std::env::set_var(
            "NYXS_PROJECTS_ROOT",
            std::env::temp_dir().join("nyxs-test-projects"),
        );
        let ws = format!(r"C:\nyxs-deleted-{}\App", std::process::id());
        let (id, keep) = ("gone-session".to_string(), "kept-session".to_string());
        nyxs_session_append(ws.clone(), id.clone(), "{}".into()).unwrap();
        nyxs_session_append(ws.clone(), keep.clone(), "{}".into()).unwrap();
        nyxs_session_delete(ws.clone(), id.clone()).unwrap();
        // A save that was on its way, another window, another Nyxs: none brings it back.
        nyxs_session_write_transcript(ws.clone(), id.clone(), "{}\n".into(), None).unwrap();
        nyxs_session_write_meta(ws.clone(), id.clone(), "{\"title\":\"t\"}".into(), None).unwrap();
        nyxs_session_append(ws.clone(), id.clone(), "{}".into()).unwrap();
        assert!(!vfs::exists(&session_jsonl(&ws, &id).unwrap()));
        // Nor a file written around the delete, which the listing removes.
        fs::write(session_jsonl(&ws, &id).unwrap(), "{}\n").unwrap();
        let ids: Vec<String> = nyxs_list_sessions(ws.clone())
            .unwrap()
            .into_iter()
            .map(|s| s.id)
            .collect();
        assert_eq!(ids, vec![keep.clone()]);
        assert!(!vfs::exists(&session_jsonl(&ws, &id).unwrap()));
        let _ = fs::remove_dir_all(sessions_dir(&ws).unwrap());
    }

    #[test]
    fn an_undone_delete_brings_the_session_back_and_an_old_one_is_purged() {
        std::env::set_var(
            "NYXS_PROJECTS_ROOT",
            std::env::temp_dir().join("nyxs-test-projects"),
        );
        let ws = format!(r"C:\nyxs-restore-{}\App", std::process::id());
        let id = "oops-session".to_string();
        let ids = || -> Vec<String> {
            nyxs_list_sessions(ws.clone())
                .unwrap()
                .into_iter()
                .map(|s| s.id)
                .collect()
        };
        nyxs_session_append(ws.clone(), id.clone(), "{\"n\":1}".into()).unwrap();
        nyxs_session_write_meta(ws.clone(), id.clone(), "{\"title\":\"t\"}".into(), None).unwrap();
        let before = fs::read(session_jsonl(&ws, &id).unwrap()).unwrap();
        nyxs_session_delete(ws.clone(), id.clone()).unwrap();
        assert!(ids().is_empty());
        assert!(nyxs_session_restore(ws.clone(), id.clone()).unwrap());
        assert_eq!(ids(), vec![id.clone()]);
        assert_eq!(fs::read(session_jsonl(&ws, &id).unwrap()).unwrap(), before);
        assert!(vfs::exists(&session_meta_path(&ws, &id).unwrap()));
        // It can be written again, and deleted again.
        nyxs_session_append(ws.clone(), id.clone(), "{\"n\":2}".into()).unwrap();
        assert!(fs::read(session_jsonl(&ws, &id).unwrap()).unwrap().len() > before.len());
        nyxs_session_delete(ws.clone(), id.clone()).unwrap();
        // A recent delete is kept; past its time it's gone for good, and still deleted.
        let dir = sessions_dir(&ws).unwrap();
        purge_trash(&dir, TRASH_KEEP);
        assert!(vfs::exists(&trash_pairs(&ws, &id).unwrap()[0].1));
        std::thread::sleep(Duration::from_millis(20));
        purge_trash(&dir, Duration::ZERO);
        assert!(!nyxs_session_restore(ws.clone(), id.clone()).unwrap());
        assert!(ids().is_empty() && session_is_deleted(&ws, &id));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_meta_changed_since_it_was_read_is_not_written_over() {
        std::env::set_var(
            "NYXS_PROJECTS_ROOT",
            std::env::temp_dir().join("nyxs-test-projects"),
        );
        let ws = format!(r"C:\nyxs-meta-{}\App", std::process::id());
        let id = "meta-session".to_string();
        let write = |json: &str, expected: &str| {
            nyxs_session_write_meta(ws.clone(), id.clone(), json.into(), Some(expected.into()))
        };
        let first = write("{\"title\":\"a\"}", "").unwrap();
        // Another window that read it before that.
        let stale = write("{\"title\":\"b\"}", "").unwrap();
        let path = session_meta_path(&ws, &id).unwrap();
        let kept = fs::read_to_string(&path).unwrap();
        let again = write("{\"title\":\"b\"}", &kept).unwrap();
        // One that can't be read (a folder in its place) is an error, not an empty one.
        fs::remove_file(&path).unwrap();
        fs::create_dir_all(&path).unwrap();
        let unreadable = write("{}", "");
        let _ = fs::remove_dir_all(sessions_dir(&ws).unwrap());
        assert_eq!((first, stale, again), (true, false, true));
        assert_eq!(kept, "{\"title\":\"a\"}");
        assert!(unreadable.is_err());
    }

    #[test]
    fn saves_and_a_delete_at_once_leave_the_session_deleted_and_its_lines_whole() {
        std::env::set_var(
            "NYXS_PROJECTS_ROOT",
            std::env::temp_dir().join("nyxs-test-projects"),
        );
        let ws = format!(r"C:\nyxs-together-{}\App", std::process::id());
        let id = "busy-session".to_string();
        let added: usize = std::thread::scope(|s| {
            let windows: Vec<_> = (0..4)
                .map(|w| {
                    let (ws, id) = (&ws, &id);
                    s.spawn(move || {
                        // Each adds its line to what's there, as a window that merges does.
                        (0..10).for_each(|n| loop {
                            let now = nyxs_session_read(ws.clone(), id.clone()).unwrap();
                            let seen = nyxs_session_read_meta(ws.clone(), id.clone(), Some(true))
                                .unwrap()
                                .stamp;
                            if seen.map_or(0, |s| s.len) != now.transcript.len() as u64 {
                                continue;
                            }
                            let next = format!("{}{{\"w\":{w},\"n\":{n}}}\n", now.transcript);
                            let save =
                                nyxs_session_write_transcript(ws.clone(), id.clone(), next, seen)
                                    .unwrap();
                            if !save.changed_elsewhere {
                                break;
                            }
                        });
                        10
                    })
                })
                .collect();
            windows.into_iter().map(|w| w.join().unwrap()).sum()
        });
        let lines = fs::read_to_string(session_jsonl(&ws, &id).unwrap()).unwrap();
        std::thread::scope(|s| {
            for _ in 0..4 {
                s.spawn(|| {
                    for _ in 0..10 {
                        let _ = nyxs_session_append(ws.clone(), id.clone(), "{}".into());
                    }
                });
            }
            s.spawn(|| nyxs_session_delete(ws.clone(), id.clone()).unwrap());
        });
        let back = vfs::exists(&session_jsonl(&ws, &id).unwrap());
        let _ = fs::remove_dir_all(sessions_dir(&ws).unwrap());
        assert_eq!(lines.lines().count(), added);
        assert!(lines
            .lines()
            .all(|l| serde_json::from_str::<serde_json::Value>(l).is_ok()));
        assert!(!back);
    }

    #[test]
    fn an_unchanged_file_is_not_read_again() {
        let dir = std::env::temp_dir().join(format!("nyxs-session-list-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("s.jsonl");
        fs::write(&file, "{}\n{}\n").unwrap();
        let p = file.to_string_lossy().to_string();
        let first = message_count(&p, 6, 1000);
        // Gone, but listed with the same size and time: the count is the one already known.
        fs::remove_file(&file).unwrap();
        let cached = message_count(&p, 6, 1000);
        let changed = message_count(&p, 9, 2000);
        let _ = fs::remove_dir_all(&dir);
        assert_eq!((first, cached, changed), (2, 2, 0));
    }

    #[test]
    fn reading_the_meta_leaves_the_transcript_out() {
        let dir = std::env::temp_dir().join(format!("nyxs-session-meta-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("bad.meta.json")).unwrap();
        fs::write(dir.join("s.meta.json"), "{\"title\":\"t\"}").unwrap();
        let p = |name: &str| dir.join(name).to_string_lossy().to_string();
        let ok = read_meta_data(p(""), &p("s.meta.json"));
        let missing = read_meta_data(p(""), &p("none.meta.json"));
        let bad = read_meta_data(p(""), &p("bad.meta.json"));
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(
            (ok.meta.as_str(), ok.transcript.as_str(), ok.error),
            ("{\"title\":\"t\"}", "", None)
        );
        assert_eq!((missing.meta.as_str(), missing.error), ("", None));
        assert!(bad.error.is_some());
        assert_eq!(bad.dir, Some(p("")));
    }
}

#[tauri::command(async)]
pub fn nyxs_session_delete(workspace: String, session_id: String) -> Result<(), String> {
    with_session(&workspace, &session_id, || {
        delete_session(&workspace, &session_id)
    })?;
    crate::room::session_deleted(&workspace);
    Ok(())
}

fn delete_session(workspace: &str, session_id: &str) -> Result<(), String> {
    // The mark first: if it can't be written the session isn't deleted, rather than deleted
    // until the next save brings it back.
    let mark = deleted_mark(workspace, session_id)?;
    ensure_dir_of(&mark)?;
    vfs::write(&mark, b"").map_err(|e| format!("Couldn't delete the session: {e}"))?;
    written().remove(&session_jsonl(workspace, session_id)?);
    for (file, kept) in trash_pairs(workspace, session_id)? {
        // A file that can't be moved (another process holds it) is removed as a listing would:
        // the session is deleted either way.
        if ensure_dir_of(&kept).is_err() || move_if_there(&file, &kept).is_err() {
            let _ = vfs::remove_file(&file);
        }
    }
    if let Ok(dir) = sessions_dir(workspace) {
        purge_trash(&dir, TRASH_KEEP);
    }
    Ok(())
}

/// Takes back a delete the user undid: the session's files return from the trash. False when
/// its transcript is no longer there.
#[tauri::command(async)]
pub fn nyxs_session_restore(workspace: String, session_id: String) -> Result<bool, String> {
    let back = with_session(&workspace, &session_id, || {
        restore_session(&workspace, &session_id)
    })?;
    if back {
        crate::room::session_restored(&workspace, &session_id);
    }
    Ok(back)
}

fn restore_session(workspace: &str, session_id: &str) -> Result<bool, String> {
    let pairs = trash_pairs(workspace, session_id)?;
    if !vfs::exists(&pairs[0].1) {
        return Ok(false);
    }
    // The mark goes first: a listing that still saw it would remove the files just brought back.
    let mark = deleted_mark(workspace, session_id)?;
    if let Err(e) = vfs::remove_file(&mark) {
        if e.kind() != std::io::ErrorKind::NotFound {
            return Err(format!("Couldn't restore the session: {e}"));
        }
    }
    written().remove(&pairs[0].0);
    // The transcript last: until it's back the session isn't listed, and if a move fails it's
    // still whole in the trash.
    for (file, kept) in pairs.iter().rev() {
        if let Err(e) = move_if_there(kept, file) {
            let _ = vfs::write(&mark, b"");
            return Err(format!("Couldn't restore the session: {e}"));
        }
    }
    Ok(true)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    id: String,
    meta: String,
    modified_at: f64,
    message_count: usize,
    git_branch: Option<String>,
}

fn git_branch_of(workspace: &str) -> Option<String> {
    let head = vfs::read_to_string(&vfs::join(&vfs::join(workspace, ".git"), "HEAD")).ok()?;
    let head = head.trim();
    head.strip_prefix("ref: refs/heads/").map(|s| s.to_string())
}

/// What a listing read of a file, by its path, with the size and modification time it had then.
/// The list is read again after every save: a file whose size and time haven't changed isn't
/// read again (a remote one is a trip over SSH, and transcripts grow large).
struct Seen<T> {
    len: u64,
    mtime: u64,
    value: T,
}

type SeenMap<T> = Mutex<HashMap<String, Seen<T>>>;

/// The value known for the file at this size and time, else `read`'s. A read that failed (`None`)
/// answers the default and isn't kept, so the next listing tries again: kept, a file locked for
/// a moment or a dropped SSH link listed the session untitled until the file changed.
fn seen<T: Clone + Default>(
    map: &'static OnceLock<SeenMap<T>>,
    path: &str,
    len: u64,
    mtime: u64,
    read: impl FnOnce() -> Option<T>,
) -> T {
    let cache = map.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some(s) = cache.lock().unwrap_or_else(|e| e.into_inner()).get(path) {
        if s.len == len && s.mtime == mtime {
            return s.value.clone();
        }
    }
    let Some(value) = read() else {
        return T::default();
    };
    remember(map, path, len, mtime, value.clone());
    value
}

fn remember<T>(map: &'static OnceLock<SeenMap<T>>, path: &str, len: u64, mtime: u64, value: T) {
    map.get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(path.to_string(), Seen { len, mtime, value });
}

/// Each transcript's message count, also filled by the save that wrote it.
static COUNTS: OnceLock<SeenMap<usize>> = OnceLock::new();

/// A transcript's message count: one per line.
fn message_count(path: &str, len: u64, mtime: u64) -> usize {
    seen(&COUNTS, path, len, mtime, || {
        vfs::read(path)
            .ok()
            .map(|b| b.iter().filter(|&&c| c == b'\n').count())
    })
}

fn listed_meta(path: &str, len: u64, mtime: u64) -> String {
    static METAS: OnceLock<SeenMap<String>> = OnceLock::new();
    seen(&METAS, path, len, mtime, || {
        vfs::read(path)
            .ok()
            .map(|b| String::from_utf8_lossy(&b).into_owned())
    })
}

#[tauri::command(async)]
pub fn nyxs_list_sessions(workspace: String) -> Result<Vec<SessionSummary>, String> {
    let dir = sessions_dir(&workspace)?;
    let mut out: Vec<SessionSummary> = Vec::new();
    let Ok(entries) = vfs::read_dir(&dir) else {
        return Ok(out);
    };
    let branch = git_branch_of(&workspace);
    let deleted: std::collections::HashSet<String> =
        vfs::read_dir(&vfs::join(&dir, DELETED_SESSIONS))
            .map(|marks| marks.into_iter().map(|m| m.name).collect())
            .unwrap_or_default();
    let metas: HashMap<&str, (u64, u64)> = entries
        .iter()
        .filter_map(|e| Some((e.name.strip_suffix(".meta.json")?, (e.len, e.mtime))))
        .collect();
    for entry in &entries {
        let Some(id) = entry.name.strip_suffix(".jsonl") else {
            continue;
        };
        let path = vfs::join(&dir, &entry.name);
        if deleted.contains(&safe_component(id)) {
            // Written after its delete (a save racing it): it goes again.
            let _ = vfs::remove_file(&path);
            let _ = vfs::remove_file(&session_meta_path(&workspace, id)?);
            continue;
        }
        let meta = match metas.get(id) {
            Some(&(len, mtime)) => listed_meta(&session_meta_path(&workspace, id)?, len, mtime),
            None => String::new(),
        };
        let message_count = message_count(&path, entry.len, entry.mtime);
        out.push(SessionSummary {
            id: id.to_string(),
            meta,
            modified_at: entry.mtime as f64,
            message_count,
            git_branch: branch.clone(),
        });
    }
    out.sort_by(|a, b| {
        b.modified_at
            .partial_cmp(&a.modified_at)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    Ok(out)
}

fn projects_root() -> Result<PathBuf, String> {
    match std::env::var("NYXS_PROJECTS_ROOT") {
        Ok(p) if !p.is_empty() => Ok(PathBuf::from(p)),
        _ => Ok(account_scoped(home_dir()?.join(".nyxs")).join("projects")),
    }
}

/// Whether a session belongs to a project (its coordinator or one of its threads): those stay
/// until the user deletes them or the project, however long they sit quiet, since a project's
/// conversation and its cloud threads' sessions can't be rebuilt from anything else.
fn is_project_session(meta_path: &Path) -> bool {
    fs::read_to_string(meta_path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| {
            v.get("projectId")
                .and_then(|p| p.as_str())
                .map(|p| !p.is_empty())
        })
        .unwrap_or(false)
}

fn newest_mtime(paths: &[PathBuf]) -> Option<SystemTime> {
    paths
        .iter()
        .filter_map(|p| fs::metadata(p).and_then(|m| m.modified()).ok())
        .max()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupReport {
    sessions_deleted: usize,
    projects_scanned: usize,
}

#[tauri::command(async)]
pub fn nyxs_cleanup_old_sessions(period_days: u64) -> Result<CleanupReport, String> {
    let mut report = CleanupReport {
        sessions_deleted: 0,
        projects_scanned: 0,
    };
    if let Some(projects) = projects_root().ok().and_then(|r| fs::read_dir(r).ok()) {
        for project in projects.flatten() {
            purge_trash(&project.path().to_string_lossy(), TRASH_KEEP);
        }
    }
    if period_days == 0 {
        return Ok(report);
    }
    let cutoff = match SystemTime::now().checked_sub(Duration::from_secs(period_days * 86_400)) {
        Some(t) => t,
        None => return Ok(report),
    };
    let root = projects_root()?;
    let Ok(projects) = fs::read_dir(&root) else {
        return Ok(report);
    };
    for project in projects.flatten() {
        let pdir = project.path();
        if !pdir.is_dir() {
            continue;
        }
        report.projects_scanned += 1;
        let Ok(entries) = fs::read_dir(&pdir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let Some(id) = name.strip_suffix(".jsonl") else {
                continue;
            };
            let meta_path = pdir.join(format!("{id}.meta.json"));
            let Some(mtime) = newest_mtime(&[path.clone(), meta_path.clone()]) else {
                continue;
            };
            if mtime >= cutoff || is_project_session(&meta_path) {
                continue;
            }

            let _ = fs::remove_file(&path);
            let _ = fs::remove_file(&meta_path);
            let _ = fs::remove_dir_all(pdir.join("file-history").join(id));
            report.sessions_deleted += 1;
        }
    }
    Ok(report)
}

#[cfg(test)]
mod dir_tests {
    use super::*;

    #[test]
    fn sessions_live_in_the_projects_data_folder_by_its_new_name() {
        std::env::set_var(
            "NYXS_PROJECTS_ROOT",
            std::env::temp_dir().join("nyxs-test-projects"),
        );
        let ws = format!(r"C:\nyxs-sessions-dir-{}\App", std::process::id());
        let dir = sessions_dir(&ws).unwrap();
        // Where the snapshots, the index and the rest go: one folder moved, not sessions left behind.
        assert_eq!(
            Some(dir.clone()),
            crate::project_paths::project_data_dir_str(&ws)
        );
        assert_eq!(sessions_dir(&ws.to_lowercase()).unwrap(), dir);
        assert!(!dir.ends_with(&crate::project_paths::encode_project_path(&ws)));
    }

    #[test]
    fn the_old_sessions_clean_up_keeps_project_sessions() {
        let dir = std::env::temp_dir().join(format!("nyxs-cleanup-meta-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let write = |name: &str, body: &str| {
            let p = dir.join(name);
            fs::write(&p, body).unwrap();
            p
        };
        let coordinator = write(
            "a.meta.json",
            r#"{"title":"x","projectId":"p1","projectRole":"coordinator"}"#,
        );
        let plain = write("b.meta.json", r#"{"title":"y"}"#);
        let empty = write("c.meta.json", r#"{"projectId":""}"#);
        assert!(is_project_session(&coordinator));
        assert!(!is_project_session(&plain));
        assert!(!is_project_session(&empty));
        assert!(!is_project_session(&dir.join("missing.meta.json")));
        let _ = fs::remove_dir_all(&dir);
    }
}
