//! The chats' own copies (`<app data>/chats/<id>.json`) left behind by sessions deleted long ago.
//! Deleting a session moves its files to the trash, which empties after 7 days, but never touched this
//! copy: on 2026-12-13 it held 319 MB of deleted conversations.
//!
//! This only says which ones may go. Deleting one can't be undone, so each needs proof that nothing
//! still uses it, and anything that can't be read stops the whole list.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Where to look. The marks count only from the signed-in account's projects; a session alive, in the
/// trash or in an index anywhere keeps its copy.
pub(super) struct Places {
    pub chats: PathBuf,
    pub projects: PathBuf,
    /// Every account's, and those from before there were accounts.
    pub all_chats: Vec<PathBuf>,
    pub all_projects: Vec<PathBuf>,
}

/// Why a copy stays.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub(super) enum Stays {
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

#[derive(Debug, Default)]
pub(super) struct Leftovers {
    /// The copies that may go, and their size.
    pub files: Vec<(PathBuf, u64)>,
    pub stay: HashMap<Stays, usize>,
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
        let name = name.map_err(|n| format!("{n:?} in {} has no readable name", dir.display()))?;
        Ok((name, e.path()))
    })
    .collect()
}

fn modified(path: &Path) -> Result<(SystemTime, u64), String> {
    fs::metadata(path)
        .and_then(|m| Ok((m.modified()?, m.len())))
        .map_err(|e| format!("Couldn't read {}: {e}", path.display()))
}

fn session_file(name: &str) -> Option<&str> {
    name.strip_suffix(".meta.json")
        .or_else(|| name.strip_suffix(".jsonl"))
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
        into.insert(
            id.ok_or_else(|| bad("a chat without an id".into()))?
                .to_string(),
        );
    }
    Ok(())
}

/// The copies of sessions deleted more than `keep` ago that nothing uses any more. Reads only names,
/// dates and the chat lists; writes and deletes nothing.
pub(super) fn leftovers(
    places: &Places,
    now: SystemTime,
    keep: Duration,
) -> Result<Leftovers, String> {
    let mut open = HashSet::new();
    for dir in places.all_chats.iter().chain([&places.chats]) {
        indexed(dir, &mut open)?;
    }
    let mut alive = HashSet::new();
    let mut trashed = HashSet::new();
    // When each session was deleted: the latest, if several projects deleted one by that name.
    let mut deleted: HashMap<String, SystemTime> = HashMap::new();
    for root in places.all_projects.iter().chain([&places.projects]) {
        for (_, project) in entries(root)? {
            if !fs::metadata(&project)
                .map_err(|e| format!("Couldn't read {}: {e}", project.display()))?
                .is_dir()
            {
                continue;
            }
            let ids = |dir: &Path| -> Result<Vec<String>, String> {
                let files = entries(dir)?;
                Ok(files
                    .iter()
                    .filter_map(|(n, _)| session_file(n).map(str::to_string))
                    .collect())
            };
            alive.extend(ids(&project)?);
            trashed.extend(ids(&project.join(".trash"))?);
            if root != &places.projects {
                continue;
            }
            for (id, mark) in entries(&project.join(".deleted-sessions"))? {
                let (at, _) = modified(&mark)?;
                let last = deleted.entry(id).or_insert(at);
                *last = at.max(*last);
            }
        }
    }
    let mut out = Leftovers::default();
    for (name, path) in entries(&places.chats)? {
        let Some(id) = name.strip_suffix(".json").filter(|id| *id != "index") else {
            continue;
        };
        let (written, size) = modified(&path)?;
        let stays = match deleted.get(id) {
            None => Some(Stays::NotDeleted),
            // A date ahead of the clock doesn't count as long ago.
            Some(at) if !now.duration_since(*at).is_ok_and(|ago| ago > keep) => {
                Some(Stays::DeletedLately)
            }
            Some(_) if open.contains(id) => Some(Stays::InIndex),
            Some(_) if alive.contains(id) => Some(Stays::Alive),
            Some(_) if trashed.contains(id) => Some(Stays::InTrash),
            Some(at) if written > *at + LAST_SAVE => Some(Stays::Newer),
            Some(_) => None,
        };
        match stays {
            Some(why) => *out.stay.entry(why).or_default() += 1,
            None => out.files.push((path, size)),
        }
    }
    out.files.sort();
    Ok(out)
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
            let root =
                std::env::temp_dir().join(format!("nyxs-leftovers-{name}-{}", std::process::id()));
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
            let name = |p: &PathBuf| p.file_stem().unwrap().to_string_lossy().into_owned();
            list.files.iter().map(|(p, _)| name(p)).collect()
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
}
