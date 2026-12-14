//! The chats' own copies (`<app data>/chats/<id>.json`) left behind by sessions deleted long ago.
//! Deleting a session moves its files to the trash, which empties after 7 days, but never touched this
//! copy: on 2026-12-13 it held 319 MB of deleted conversations.
//!
//! Once per start they go, after the trash is emptied. Deleting one can't be undone, so each needs
//! proof that nothing still uses it, is looked at again right before it goes, and anything that can't
//! be read stops it all until the next start.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use tauri::{AppHandle, Manager};

use super::account::{chat_files_lock, sanitize_chat_id};
use super::{current_account, FileLock};

/// Where to look. The marks count only from the signed-in account's projects; a session alive, in the
/// trash or in an index anywhere keeps its copy.
struct Places {
    chats: PathBuf,
    projects: PathBuf,
    /// Every account's, and those from before there were accounts.
    all_chats: Vec<PathBuf>,
    all_projects: Vec<PathBuf>,
}

impl Places {
    fn of(app: &AppHandle) -> Result<Self, String> {
        let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
        let home = crate::project_paths::nyxs_dir().ok_or("no home folder")?;
        let projects = crate::project_paths::projects_root().ok_or("no home folder")?;
        let each = |base: &Path, what: &str| -> Result<Vec<PathBuf>, String> {
            let accounts = entries(&base.join("accounts"))?;
            Ok([base.join(what)]
                .into_iter()
                .chain(accounts.into_iter().map(|(_, a)| a.join(what)))
                .collect())
        };
        Ok(Places {
            chats: super::account_scoped(data.clone()).join("chats"),
            projects,
            all_chats: each(&data, "chats")?,
            all_projects: each(&home, "projects")?,
        })
    }
}

/// Why a copy stays.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
enum Stays {
    /// A link, a folder or a name no chat has.
    NotAChat,
    /// No session with its id was deleted: a chat without a folder, one of an `ssh://` project (its
    /// marks are on that machine), or one whose origin isn't known.
    NotDeleted,
    DeletedLately,
    InIndex,
    /// A project's folder has a session with its id.
    Alive,
    InTrash,
    /// Written after the delete: something went on using that id.
    Newer,
}

/// A copy that may go, as it was when the list was made.
#[derive(Debug)]
struct Leftover {
    id: String,
    path: PathBuf,
    written: SystemTime,
    size: u64,
    /// Its session's marks, with their dates.
    marks: Vec<(PathBuf, SystemTime)>,
}

#[derive(Debug, Default)]
struct Leftovers {
    files: Vec<Leftover>,
    stay: HashMap<Stays, usize>,
}

/// A copy written this long after its session's mark still counts as from before it: the last save of
/// a turn the delete stopped.
const LAST_SAVE: Duration = Duration::from_secs(60);

/// A folder's entries by name, none when it isn't there. Any other failure is an error.
fn entries(dir: &Path) -> Result<Vec<(String, PathBuf)>, String> {
    let fail = |e: std::io::Error| format!("Couldn't read {}: {e}", dir.display());
    let read = match fs::read_dir(dir) {
        Ok(r) => r,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(fail(e)),
    };
    read.map(|e| {
        let e = e.map_err(fail)?;
        let name = e.file_name().into_string();
        let name = name.map_err(|_| format!("A name in {} can't be read", dir.display()))?;
        Ok((name, e.path()))
    })
    .collect()
}

/// What went wrong with a file, without its name: these end in the log, and the name is a session's.
fn unread(path: &Path, e: std::io::Error) -> String {
    let dir = path.parent().unwrap_or(path);
    format!("Couldn't read a file in {}: {e}", dir.display())
}

/// A file's date and size, `None` when it isn't there or isn't a file itself (a link, a folder).
fn plain_file(path: &Path) -> Result<Option<(SystemTime, u64)>, String> {
    match fs::symlink_metadata(path) {
        Ok(m) if !m.is_file() => Ok(None),
        Ok(m) => Ok(Some((m.modified().map_err(|e| unread(path, e))?, m.len()))),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(unread(path, e)),
    }
}

fn session_file(name: &str) -> Option<&str> {
    name.strip_suffix(".meta.json")
        .or_else(|| name.strip_suffix(".jsonl"))
}

/// Ids are told apart without their case: on Windows two that differ only in it are one file.
fn key(id: &str) -> String {
    id.to_ascii_lowercase()
}

/// The ids of a chat list. A list set aside as corrupt, or one that isn't as expected, says nothing
/// about which chats are open: that's an error.
fn indexed(dir: &Path, into: &mut HashSet<String>) -> Result<(), String> {
    let files = entries(dir)?;
    if files
        .iter()
        .any(|(n, _)| n.starts_with("index.json.corrupt"))
    {
        return Err(format!(
            "{} has a chat list set aside as corrupt",
            dir.display()
        ));
    }
    let Some((_, path)) = files.iter().find(|(n, _)| n == "index.json") else {
        return match files.is_empty() {
            true => Ok(()),
            false => Err(format!("{} has no chat list", dir.display())),
        };
    };
    let bad = |e: String| format!("{}: {e}", path.display());
    let text = fs::read_to_string(path).map_err(|e| bad(e.to_string()))?;
    let index: serde_json::Value = serde_json::from_str(&text).map_err(|e| bad(e.to_string()))?;
    let chats = index["chats"].as_array();
    for chat in chats.ok_or_else(|| bad("no list of chats".into()))? {
        let id = chat["id"].as_str();
        into.insert(key(id.ok_or_else(|| bad("a chat without an id".into()))?));
    }
    Ok(())
}

/// The copies of sessions deleted more than `keep` ago that nothing uses any more. Reads only names,
/// dates and the chat lists; writes and deletes nothing.
fn leftovers(places: &Places, now: SystemTime, keep: Duration) -> Result<Leftovers, String> {
    // A chats folder that is a link leads to files that may not be Nyxs'.
    if fs::symlink_metadata(&places.chats).is_ok_and(|m| !m.is_dir()) {
        return Err(format!("{} is a link", places.chats.display()));
    }
    let open = open_chats(places)?;
    let mut alive = HashSet::new();
    let mut trashed = HashSet::new();
    // Each deleted session's marks: several, if more than one project deleted one by that name.
    let mut deleted: HashMap<String, Vec<(PathBuf, SystemTime)>> = HashMap::new();
    for root in places.all_projects.iter().chain([&places.projects]) {
        for (_, project) in entries(root)? {
            if !fs::metadata(&project)
                .map_err(|e| unread(&project, e))?
                .is_dir()
            {
                continue;
            }
            let ids = |dir: &Path| -> Result<Vec<String>, String> {
                let files = entries(dir)?;
                Ok(files
                    .iter()
                    .filter_map(|(n, _)| session_file(n).map(key))
                    .collect())
            };
            alive.extend(ids(&project)?);
            trashed.extend(ids(&project.join(".trash"))?);
            if root != &places.projects {
                continue;
            }
            for (id, mark) in entries(&project.join(".deleted-sessions"))? {
                // Gone since its folder was listed: the session was just restored.
                if let Some((at, _)) = plain_file(&mark)? {
                    deleted.entry(id).or_default().push((mark, at));
                }
            }
        }
    }
    let mut out = Leftovers::default();
    let mut copies = entries(&places.chats)?;
    copies.sort();
    for (name, path) in copies {
        let Some(id) = name.strip_suffix(".json").filter(|id| *id != "index") else {
            continue;
        };
        let file = plain_file(&path)?.filter(|_| sanitize_chat_id(id) == id && !id.is_empty());
        let marks = deleted.get(id);
        let last = marks.and_then(|m| m.iter().map(|(_, at)| *at).max());
        let stays = match (file, last) {
            (None, _) => Some(Stays::NotAChat),
            (_, None) => Some(Stays::NotDeleted),
            // A date ahead of the clock doesn't count as long ago.
            (_, Some(at)) if !now.duration_since(at).is_ok_and(|ago| ago > keep) => {
                Some(Stays::DeletedLately)
            }
            _ if open.contains(&key(id)) => Some(Stays::InIndex),
            _ if alive.contains(&key(id)) => Some(Stays::Alive),
            _ if trashed.contains(&key(id)) => Some(Stays::InTrash),
            (Some((written, _)), Some(at)) if written > at + LAST_SAVE => Some(Stays::Newer),
            _ => None,
        };
        match (stays, file, marks) {
            (None, Some((written, size)), Some(marks)) => out.files.push(Leftover {
                id: id.to_string(),
                path,
                written,
                size,
                marks: marks.clone(),
            }),
            (why, ..) => *out.stay.entry(why.unwrap_or(Stays::NotAChat)).or_default() += 1,
        }
    }
    Ok(out)
}

/// Every chat in some account's list.
fn open_chats(places: &Places) -> Result<HashSet<String>, String> {
    let mut open = HashSet::new();
    for dir in places.all_chats.iter().chain([&places.chats]) {
        indexed(dir, &mut open)?;
    }
    Ok(open)
}

/// Whether the copy can still go now that it's about to: its session wasn't restored, its chat isn't
/// in a list and nobody wrote the file since.
fn still_left(places: &Places, l: &Leftover) -> Result<bool, String> {
    for (mark, at) in &l.marks {
        if plain_file(mark)?.is_none_or(|(now, _)| now != *at) {
            return Ok(false);
        }
        let project = mark.parent().and_then(Path::parent).unwrap_or(mark);
        for dir in [project.to_path_buf(), project.join(".trash")] {
            for file in [format!("{}.jsonl", l.id), format!("{}.meta.json", l.id)] {
                let file = dir.join(file);
                if file.try_exists().map_err(|e| unread(&file, e))? {
                    return Ok(false);
                }
            }
        }
    }
    Ok(!open_chats(places)?.contains(&key(&l.id))
        && plain_file(&l.path)? == Some((l.written, l.size)))
}

#[derive(Debug, Default, PartialEq)]
struct Deleted {
    files: usize,
    bytes: u64,
    /// Held by another program: tried again on the next start.
    held: usize,
    /// Why it ended before the last one, if it did.
    stopped: Option<String>,
}

/// Deletes the copies of `list`, each looked at again with the chats' lock held, so no save of this
/// Nyxs comes between the look and the delete. Stops when `go_on` says no (another account signed in)
/// or something can't be read.
fn delete(places: &Places, list: &[Leftover], go_on: impl Fn() -> bool) -> Deleted {
    let mut out = Deleted::default();
    for l in list {
        let _lock = chat_files_lock();
        if !go_on() {
            out.stopped = Some("another account signed in".into());
            break;
        }
        match still_left(places, l) {
            Ok(true) => {}
            Ok(false) => continue,
            Err(e) => {
                out.stopped = Some(e);
                break;
            }
        }
        match fs::remove_file(&l.path) {
            Ok(()) => {
                out.files += 1;
                out.bytes += l.size;
            }
            Err(e) if e.kind() == ErrorKind::NotFound => {}
            Err(_) => out.held += 1,
        }
    }
    out
}

/// Lists and deletes. One Nyxs at a time, whatever process it runs in: `None` when another one is at it.
fn clean(
    places: &Places,
    now: SystemTime,
    keep: Duration,
    go_on: impl Fn() -> bool,
) -> Option<Result<(Leftovers, Deleted), String>> {
    // Not made for an account that has no chats yet.
    if !places.chats.is_dir() {
        return None;
    }
    let _one = FileLock::acquire(&places.chats.join(".leftovers.lock"), Duration::ZERO)?;
    Some(leftovers(places, now, keep).map(|list| {
        let deleted = delete(places, &list.files, go_on);
        (list, deleted)
    }))
}

/// How long after the app asks: its start has more urgent things to read.
const AFTER_START: Duration = Duration::from_secs(30);

/// Takes away the copies of sessions deleted more than `keep` ago, in the background and once per
/// start and account (the app asks again when its page reloads).
pub(super) fn clean_once(app: &AppHandle, keep: Duration) {
    static ASKED: Mutex<Vec<Option<String>>> = Mutex::new(Vec::new());
    let account = current_account();
    {
        let mut asked = ASKED.lock().unwrap_or_else(|e| e.into_inner());
        if asked.contains(&account) {
            return;
        }
        asked.push(account.clone());
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(AFTER_START);
        // The places are this account's only while it's the one signed in.
        let same = || current_account() == account;
        let places = Places::of(&app);
        if !same() {
            return;
        }
        match places.and_then(|p| clean(&p, SystemTime::now(), keep, same).transpose()) {
            Ok(None) => {}
            Ok(Some((list, d))) => log::info!(
                "[chats] deleted {} copies of sessions deleted long ago ({:.1} MB), {} in use, kept {:?}{}",
                d.files,
                d.bytes as f64 / 1e6,
                d.held,
                list.stay,
                d.stopped.map(|why| format!("; stopped: {why}")).unwrap_or_default()
            ),
            Err(e) => log::warn!("[chats] the copies of deleted sessions stay for now: {e}"),
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: Duration = Duration::from_secs(86_400);
    const WEEK: Duration = Duration::from_secs(7 * 86_400);

    struct Data {
        root: PathBuf,
        now: SystemTime,
    }

    impl Data {
        fn new(name: &str) -> Self {
            // Several at once, some by the same name.
            static N: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
            let n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let own = format!("nyxs-leftovers-{name}-{}-{n}", std::process::id());
            let root = std::env::temp_dir().join(own);
            let _ = fs::remove_dir_all(&root);
            let d = Data {
                root,
                now: SystemTime::now(),
            };
            d.write("me/chats/index.json", r#"{"version":2,"chats":[]}"#, 0);
            fs::create_dir_all(d.root.join("me/projects")).unwrap();
            d
        }

        fn write(&self, rel: &str, text: &str, days_ago: u32) {
            let path = self.root.join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, text).unwrap();
            let file = fs::File::options().write(true).open(&path).unwrap();
            file.set_modified(self.now - DAY * days_ago).unwrap();
        }

        /// A session deleted in a project, with its copy as it was on its last save.
        fn deleted(&self, id: &str, days_ago: u32) {
            self.write(&format!("me/chats/{id}.json"), "{}", days_ago + 1);
            self.write(
                &format!("me/projects/app/.deleted-sessions/{id}"),
                "",
                days_ago,
            );
        }

        fn places(&self) -> Places {
            let all = |what: &str| {
                ["me", "other", "before"]
                    .map(|a| self.root.join(a).join(what))
                    .to_vec()
            };
            Places {
                chats: self.root.join("me/chats"),
                projects: self.root.join("me/projects"),
                all_chats: all("chats"),
                all_projects: all("projects"),
            }
        }

        fn list(&self) -> Result<Leftovers, String> {
            leftovers(&self.places(), self.now, WEEK)
        }

        fn ids(&self) -> Vec<String> {
            let list = self.list().unwrap();
            list.files.into_iter().map(|l| l.id).collect()
        }

        fn clean(&self) -> Deleted {
            let done = clean(&self.places(), self.now, WEEK, || true);
            done.expect("nobody else at it").unwrap().1
        }

        /// The copies left, by name.
        fn copies(&self) -> Vec<String> {
            let mut left: Vec<String> = entries(&self.root.join("me/chats"))
                .unwrap()
                .into_iter()
                .filter_map(|(n, _)| Some(n.strip_suffix(".json")?.to_string()))
                .filter(|n| n != "index")
                .collect();
            left.sort();
            left
        }

        /// Three old copies, listed, and what becomes of them when `change` comes before the delete.
        fn changed(&self, change: impl FnOnce(&Self)) -> Deleted {
            for id in ["a1", "b2", "c3"] {
                self.deleted(id, 30);
            }
            let places = self.places();
            let list = self.list().unwrap();
            assert_eq!(list.files.len(), 3);
            change(self);
            delete(&places, &list.files, || true)
        }

        /// What keeps `gone`, the session deleted 30 days ago every test starts from.
        fn kept_by(&self, why: Stays) {
            let list = self.list().unwrap();
            assert_eq!((list.files.len(), list.stay.get(&why)), (0, Some(&1)));
        }
    }

    impl Drop for Data {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    fn with_gone(name: &str) -> Data {
        let d = Data::new(name);
        d.deleted("gone", 30);
        assert_eq!(d.ids(), ["gone"]);
        d
    }

    #[test]
    fn only_copies_of_sessions_deleted_over_a_week_ago_may_go() {
        let d = with_gone("age");
        d.deleted("eight", 8);
        d.deleted("six", 6);
        d.deleted("today", 0);
        // A chat without a folder, one of an `ssh://` project, one nobody knows the origin of.
        d.write("me/chats/plain.json", "{}", 400);
        d.write("me/chats/gone.json.corrupt", "{}", 400);
        let list = d.list().unwrap();
        assert_eq!(d.ids(), ["eight", "gone"]);
        assert_eq!(list.stay[&Stays::DeletedLately], 2);
        assert_eq!(list.stay[&Stays::NotDeleted], 1);
        // Nothing was touched.
        assert_eq!(fs::read_dir(d.root.join("me/chats")).unwrap().count(), 7);
    }

    #[test]
    fn a_mark_dated_ahead_of_the_clock_isnt_old() {
        let d = with_gone("clock");
        let mark = d.root.join("me/projects/app/.deleted-sessions/gone");
        let file = fs::File::options().write(true).open(mark).unwrap();
        file.set_modified(d.now + DAY).unwrap();
        d.kept_by(Stays::DeletedLately);
    }

    #[test]
    fn a_session_alive_anywhere_keeps_its_copy() {
        // Moved to another project under its id, back in its own, in another account, in the old
        // folder of a project, or with only its meta there.
        for place in [
            "me/projects/other/gone.jsonl",
            "me/projects/app/gone.jsonl",
            "other/projects/x/gone.jsonl",
            "before/projects/E--app/gone.jsonl",
            "me/projects/other/gone.meta.json",
        ] {
            let d = with_gone("alive");
            d.write(place, "", 40);
            d.kept_by(Stays::Alive);
        }
    }

    #[test]
    fn one_deleted_again_lately_or_still_in_the_trash_keeps_its_copy() {
        let d = with_gone("again");
        d.write("me/projects/other/.deleted-sessions/gone", "", 2);
        d.kept_by(Stays::DeletedLately);
        for file in ["gone.jsonl", "gone.meta.json"] {
            let d = with_gone("trash");
            d.write(&format!("before/projects/app/.trash/{file}"), "", 30);
            d.kept_by(Stays::InTrash);
        }
    }

    #[test]
    fn a_chat_in_a_list_or_written_after_the_delete_keeps_its_copy() {
        for account in ["me", "other"] {
            let d = with_gone("index");
            d.write(
                &format!("{account}/chats/index.json"),
                r#"{"chats":[{"id":"gone"}]}"#,
                0,
            );
            d.kept_by(Stays::InIndex);
        }
        let d = with_gone("newer");
        d.write("me/chats/gone.json", "{}", 20);
        d.kept_by(Stays::Newer);
    }

    #[test]
    fn another_accounts_delete_says_nothing_about_this_ones_copy() {
        let d = Data::new("account");
        d.write("me/chats/gone.json", "{}", 40);
        d.write("other/projects/app/.deleted-sessions/gone", "", 30);
        d.kept_by(Stays::NotDeleted);
    }

    #[test]
    fn anything_that_cant_be_read_stops_the_whole_list() {
        for (name, rel, text) in [
            ("broken", "me/chats/index.json", "{\"chats\":["),
            ("shape", "me/chats/index.json", r#"{"chats":{}}"#),
            (
                "no-id",
                "other/chats/index.json",
                r#"{"chats":[{"title":"x"}]}"#,
            ),
            ("aside", "me/chats/index.json.corrupt-1", "{"),
            // A file where a folder should be: it's there, but can't be listed.
            ("marks", "me/projects/b/.deleted-sessions", ""),
            ("trash", "other/projects/b/.trash", ""),
            ("projects", "before/projects", ""),
        ] {
            let d = with_gone(name);
            d.write(rel, text, 0);
            assert!(d.list().is_err(), "{name}");
        }
        let d = with_gone("no-list");
        fs::remove_file(d.root.join("me/chats/index.json")).unwrap();
        assert!(d.list().is_err());
    }

    #[test]
    fn the_old_copies_go_and_every_other_stays() {
        let d = with_gone("clean");
        d.deleted("recent", 3);
        d.write("me/chats/plain.json", "{}", 400);
        d.write("other/chats/index.json", r#"{"chats":[]}"#, 0);
        d.write("other/chats/gone.json", "{}", 400);
        // An `ssh://` project's: its mark is on that machine. One in the list, one not.
        d.write("me/chats/far.json", "{}", 400);
        d.write("me/chats/near.json", "{}", 400);
        let open = r#"{"chats":[{"id":"near","workspace":"ssh://box/app"}]}"#;
        d.write("me/chats/index.json", open, 0);
        let done = d.clean();
        assert_eq!((done.files, done.bytes, done.held), (1, 2, 0));
        assert_eq!(done.stopped, None);
        assert_eq!(d.copies(), ["far", "near", "plain", "recent"]);
        // Another account's copy by that name isn't this one's to take.
        assert!(d.root.join("other/chats/gone.json").exists());
        assert!(d
            .root
            .join("me/projects/app/.deleted-sessions/gone")
            .exists());
        assert_eq!(d.clean(), Deleted::default());
    }

    #[test]
    fn a_session_restored_after_the_list_keeps_its_copy() {
        let d = Data::new("restored");
        let done = d.changed(|d| {
            fs::remove_file(d.root.join("me/projects/app/.deleted-sessions/b2")).unwrap();
        });
        assert_eq!((done.files, done.stopped), (2, None));
        assert_eq!(d.copies(), ["b2"]);
        // Its files already back, the mark not gone yet; deleted again; in a list again.
        for (name, file, text) in [
            ("back", "me/projects/app/b2.jsonl", ""),
            ("back-meta", "me/projects/app/b2.meta.json", ""),
            ("back-trash", "me/projects/app/.trash/b2.jsonl", ""),
            ("again", "me/projects/app/.deleted-sessions/b2", ""),
            (
                "listed",
                "me/chats/index.json",
                r#"{"chats":[{"id":"b2"}]}"#,
            ),
        ] {
            let d = Data::new(name);
            assert_eq!(d.changed(|d| d.write(file, text, 0)).files, 2, "{name}");
            assert_eq!(d.copies(), ["b2"], "{name}");
        }
    }

    #[test]
    fn a_copy_written_after_the_list_stays() {
        let d = Data::new("written");
        // The same size, a newer date; then the same date, another size.
        d.changed(|d| d.write("me/chats/b2.json", "[]", 0));
        assert_eq!(d.copies(), ["b2"]);
        let d = Data::new("resized");
        d.changed(|d| d.write("me/chats/b2.json", "[1]", 31));
        assert_eq!(d.copies(), ["b2"]);
        let d = Data::new("vanished");
        let done = d.changed(|d| fs::remove_file(d.root.join("me/chats/b2.json")).unwrap());
        assert_eq!((done.files, done.held), (2, 0));
    }

    #[test]
    fn a_damaged_list_stops_it_before_anything_goes() {
        let d = with_gone("damaged");
        d.write("me/chats/index.json", "{\"chats\":[", 0);
        assert!(clean(&d.places(), d.now, WEEK, || true).unwrap().is_err());
        assert_eq!(d.copies(), ["gone"]);
        // Damaged once the copies were listed.
        let d = Data::new("damaged-later");
        let done = d.changed(|d| d.write("me/chats/index.json", "", 0));
        assert_eq!((done.files, done.stopped.is_some()), (0, true));
        assert_eq!(d.copies(), ["a1", "b2", "c3"]);
    }

    #[test]
    fn it_ends_at_the_first_thing_it_cant_read() {
        let d = Data::new("first-error");
        for id in ["a1", "b2", "c3"] {
            d.deleted(id, 30);
        }
        let turn = std::cell::Cell::new(0);
        // The list can't be read for the second copy only.
        let go_on = || {
            turn.set(turn.get() + 1);
            let text = if turn.get() == 2 {
                "{"
            } else {
                r#"{"chats":[]}"#
            };
            d.write("me/chats/index.json", text, 0);
            true
        };
        let done = delete(&d.places(), &d.list().unwrap().files, go_on);
        assert_eq!((done.files, done.stopped.is_some()), (1, true));
        assert_eq!(d.copies(), ["b2", "c3"]);
    }

    #[test]
    fn what_goes_to_the_log_names_no_session() {
        let d = Data::new("log");
        let done = d.changed(|d| d.write("me/chats/index.json", "", 0));
        assert!(!done.stopped.unwrap().contains("a1"));
        let e = std::io::Error::from(ErrorKind::PermissionDenied);
        assert!(!unread(&d.root.join("me/chats/secret-name.json"), e).contains("secret-name"));
    }

    #[cfg(windows)]
    #[test]
    fn a_copy_another_program_holds_stays_until_the_next_start() {
        use std::os::windows::fs::OpenOptionsExt;
        let d = Data::new("held");
        let mut held = None;
        let done = d.changed(|d| {
            let file = d.root.join("me/chats/b2.json");
            held = Some(
                fs::File::options()
                    .read(true)
                    .share_mode(1)
                    .open(file)
                    .unwrap(),
            );
        });
        assert_eq!((done.files, done.held, done.stopped), (2, 1, None));
        assert_eq!(d.copies(), ["b2"]);
        drop(held);
        assert_eq!(d.clean().files, 1);
    }

    #[test]
    fn another_account_signing_in_stops_it() {
        let d = Data::new("switch");
        for id in ["a1", "b2", "c3"] {
            d.deleted(id, 30);
        }
        let asked = std::cell::Cell::new(0);
        let go_on = || {
            asked.set(asked.get() + 1);
            asked.get() < 2
        };
        let (_, done) = clean(&d.places(), d.now, WEEK, go_on).unwrap().unwrap();
        assert_eq!((done.files, done.stopped.is_some()), (1, true));
        assert_eq!(d.copies(), ["b2", "c3"]);
    }

    #[test]
    fn two_nyxs_at_once_delete_each_copy_once() {
        let d = Data::new("two");
        for n in 0..40 {
            d.deleted(&format!("s{n}"), 30);
        }
        d.deleted("recent", 1);
        // While one is at it the other leaves it alone.
        let lock = FileLock::acquire(&d.root.join("me/chats/.leftovers.lock"), WEEK).unwrap();
        assert!(clean(&d.places(), d.now, WEEK, || true).is_none());
        drop(lock);
        // And two that got past that, with the same list, as with no lock at all.
        let places = d.places();
        let list = d.list().unwrap();
        let files: usize = std::thread::scope(|s| {
            let both = [0, 1].map(|_| s.spawn(|| delete(&places, &list.files, || true)));
            let done = both.map(|t| t.join().unwrap());
            assert!(done.iter().all(|d| d.held == 0 && d.stopped.is_none()));
            done.iter().map(|d| d.files).sum()
        });
        assert_eq!(files, 40);
        assert_eq!(d.copies(), ["recent"]);
    }

    #[test]
    fn links_and_odd_names_are_left_alone() {
        let d = with_gone("odd");
        d.write("me/projects/app/.deleted-sessions/we ird", "", 30);
        d.write("me/chats/we ird.json", "{}", 40);
        // A folder named as a copy.
        d.write("me/projects/app/.deleted-sessions/dir", "", 30);
        d.write("me/chats/dir.json/inside.json", "{}", 40);
        assert_eq!(d.list().unwrap().stay[&Stays::NotAChat], 2);
        assert_eq!(d.clean().files, 1);
        assert!(d.root.join("me/chats/dir.json/inside.json").exists());
        assert!(d.root.join("me/chats/we ird.json").exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_copy_is_left_alone() {
        let d = with_gone("link");
        d.write("elsewhere.json", "{}", 40);
        let copy = d.root.join("me/chats/gone.json");
        fs::remove_file(&copy).unwrap();
        std::os::unix::fs::symlink(d.root.join("elsewhere.json"), &copy).unwrap();
        d.kept_by(Stays::NotAChat);
        assert_eq!(d.clean().files, 0);
        assert!(d.root.join("elsewhere.json").exists());
    }

    #[test]
    fn a_chats_folder_that_is_a_link_stops_it() {
        let d = with_gone("folder-link");
        let (chats, real) = (d.root.join("me/chats"), d.root.join("real"));
        fs::rename(&chats, &real).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&real, &chats).unwrap();
        // A junction: unlike a symbolic link, it needs no permission.
        #[cfg(windows)]
        assert!(std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            .args([&chats, &real].map(|p| p.to_string_lossy().replace('/', "\\")))
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap()
            .success());
        assert!(chats.join("gone.json").exists());
        assert!(clean(&d.places(), d.now, WEEK, || true).unwrap().is_err());
        assert!(real.join("gone.json").exists());
        #[cfg(windows)]
        fs::remove_dir(&chats).unwrap();
    }
}
