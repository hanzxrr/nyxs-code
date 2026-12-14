//! A project's room: the group chat where its sessions (and the user) write to each other. It is
//! the app's state, so it lives in the project's data folder (`room/messages.json`), never in the
//! project. The frontend (`src/lib/room/`) decides who gets each message; this only keeps them.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

/// The most messages kept per project: the oldest go first. Agreements in force always stay.
const MAX_MESSAGES: usize = 600;

/// The senders and recipients that aren't sessions: the user and the app itself.
const NOT_SESSIONS: [&str; 2] = ["user", "nyxs"];

/// How long the messages that went with a deleted session wait for the user to take the delete
/// back: as long as the session's own files.
const KEEP_DELETED: Duration = Duration::from_secs(7 * 86_400);

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RoomMessage {
    id: String,
    /// A session's id, "user" or "nyxs" (the app itself).
    from: String,
    /// The sender's name when it wrote, for a session deleted since.
    from_title: String,
    text: String,
    /// Who it is for: session ids, or "user". Empty for a message nobody is told about.
    #[serde(default)]
    to: Vec<String>,
    /// Whoever it is for has to answer: an idle session is started for it.
    #[serde(default)]
    needs_reply: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    reply_to: Option<String>,
    /// Something the team agreed on: true while in force, false once dropped.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    agreement: Option<bool>,
    /// The sessions whose agent has read it.
    #[serde(default)]
    read_by: Vec<String>,
    /// The sessions that read an agreement dropped since, and haven't been told.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    untold: Vec<String>,
    /// Milliseconds since the epoch.
    created_at: f64,
}

/// Read-modify-writes run one at a time, so two messages arriving together both stay.
fn lock() -> std::sync::MutexGuard<'static, ()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

fn room_path(workspace: &str) -> Result<PathBuf, String> {
    crate::project_paths::project_feature_dir(workspace, "room")
        .map(|d| d.join("messages.json"))
        .ok_or_else(|| format!("No data folder for {workspace}"))
}

/// The room's messages, oldest first. Only a missing file reads as empty; one that doesn't parse
/// is moved aside (`messages.json.corrupt`) and the room starts over.
fn read(path: &Path) -> Result<Vec<RoomMessage>, String> {
    let text = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Couldn't read {}: {e}", path.display())),
    };
    match serde_json::from_str::<Vec<RoomMessage>>(&text) {
        Ok(list) => Ok(list),
        Err(e) => {
            let aside = path.with_extension("json.corrupt");
            std::fs::rename(path, &aside)
                .map_err(|e| format!("Couldn't set {} aside: {e}", path.display()))?;
            log::warn!(
                "room: {} didn't parse ({e}); moved to {}",
                path.display(),
                aside.display()
            );
            Ok(Vec::new())
        }
    }
}

fn write(path: &Path, list: &[RoomMessage]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    }
    let json = serde_json::to_string(list).map_err(|e| e.to_string())?;
    crate::agent::text_io::write_atomic(path, json.as_bytes())
        .map_err(|e| format!("Couldn't save {}: {e}", path.display()))
}

/// Drops the oldest messages past the cap, leaving the agreements in force.
fn prune(list: &mut Vec<RoomMessage>) {
    let mut extra = list.len().saturating_sub(MAX_MESSAGES);
    list.retain(|m| {
        if extra == 0 || m.agreement == Some(true) {
            return true;
        }
        extra -= 1;
        false
    });
}

/// Changes the room under the lock; nothing is written when `change` says nothing did.
fn update(
    workspace: &str,
    change: impl FnOnce(&mut Vec<RoomMessage>) -> bool,
) -> Result<(), String> {
    let _guard = lock();
    let path = room_path(workspace)?;
    let mut list = read(&path)?;
    if change(&mut list) {
        write(&path, &list)?;
    }
    Ok(())
}

/// Takes out what no longer says anything to anyone once sessions are deleted (`gone`): what they
/// wrote, what was only for them and, with one session left at most, the rest of the talk. The
/// agreements in force stay. Each message comes with the deleted session it goes with.
fn take_orphans(
    list: &mut Vec<RoomMessage>,
    gone: impl Fn(&str) -> bool,
) -> Vec<(String, RoomMessage)> {
    let in_force = |m: &RoomMessage| m.agreement == Some(true);
    let sessions: BTreeSet<String> = list
        .iter()
        .filter(|m| !in_force(m))
        .flat_map(|m| std::iter::once(&m.from).chain(&m.to))
        .filter(|id| !NOT_SESSIONS.contains(&id.as_str()))
        .cloned()
        .collect();
    let (left, here): (BTreeSet<String>, BTreeSet<String>) =
        sessions.into_iter().partition(|id| gone(id));
    let Some(any) = left.first() else {
        return Vec::new();
    };
    let mut out = Vec::new();
    list.retain(|m| {
        let goes_with = if in_force(m) {
            None
        } else if left.contains(&m.from) {
            Some(&m.from)
        } else if !m.to.is_empty() && m.to.iter().all(|id| left.contains(id)) {
            m.to.first()
        } else if here.len() <= 1 {
            Some(any)
        } else {
            None
        };
        if let Some(id) = goes_with {
            out.push((id.clone(), m.clone()));
        }
        goes_with.is_none()
    });
    out
}

/// Where the messages that went with a deleted session wait.
fn kept_path(room: &Path, session: &str) -> PathBuf {
    let name: String = session
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    room.with_file_name("deleted").join(format!("{name}.json"))
}

fn keep(room: &Path, orphans: Vec<(String, RoomMessage)>) -> Result<(), String> {
    let mut by_session = BTreeMap::<String, Vec<RoomMessage>>::new();
    for (session, message) in orphans {
        by_session.entry(session).or_default().push(message);
    }
    for (session, messages) in by_session {
        let path = kept_path(room, &session);
        let mut all = read(&path)?;
        all.extend(messages);
        write(&path, &all)?;
    }
    let Ok(files) = std::fs::read_dir(room.with_file_name("deleted")) else {
        return Ok(());
    };
    for file in files.flatten() {
        let age = file.metadata().and_then(|m| m.modified()).ok();
        if age
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|a| a > KEEP_DELETED)
        {
            let _ = std::fs::remove_file(file.path());
        }
    }
    Ok(())
}

/// The room without what went with the sessions deleted (`take_orphans`).
fn swept(workspace: &str, gone: impl Fn(&str) -> bool) -> Result<Vec<RoomMessage>, String> {
    let _guard = lock();
    let path = room_path(workspace)?;
    let mut list = read(&path)?;
    let orphans = take_orphans(&mut list, gone);
    if !orphans.is_empty() {
        keep(&path, orphans)?;
        write(&path, &list)?;
    }
    Ok(list)
}

/// A session of the project was deleted: what it leaves in the room goes with it.
pub fn session_deleted(workspace: &str) {
    if let Err(e) = swept(workspace, |id| {
        crate::agent::session_is_deleted(workspace, id)
    }) {
        log::warn!("room: couldn't clear a deleted session's messages: {e}");
    }
}

/// The user took a session's delete back: its messages return to the room.
pub fn session_restored(workspace: &str, session: &str) {
    let back = || -> Result<(), String> {
        let kept = kept_path(&room_path(workspace)?, session);
        let messages = {
            let _guard = lock();
            read(&kept)?
        };
        if messages.is_empty() {
            return Ok(());
        }
        update(workspace, |list| {
            for m in messages {
                if !list.iter().any(|x| x.id == m.id) {
                    list.push(m);
                }
            }
            list.sort_by(|a, b| a.created_at.total_cmp(&b.created_at));
            prune(list);
            true
        })?;
        std::fs::remove_file(&kept).map_err(|e| e.to_string())
    };
    if let Err(e) = back() {
        log::warn!("room: couldn't bring a restored session's messages back: {e}");
    }
}

/// Also clears what sessions deleted by another Nyxs, or an older one, left. Not for a remote
/// project, where asking about each one is a trip over SSH: there only a delete does it.
#[tauri::command(async)]
pub fn room_list(workspace: String) -> Result<Vec<RoomMessage>, String> {
    let remote = crate::remote::is_remote(&workspace);
    swept(&workspace, |id| {
        !remote && crate::agent::session_is_deleted(&workspace, id)
    })
}

#[tauri::command(async)]
pub fn room_add(workspace: String, message: RoomMessage) -> Result<(), String> {
    if message.id.trim().is_empty() || message.text.trim().is_empty() {
        return Err("A room message needs an id and a text".into());
    }
    update(&workspace, |list| {
        if list.iter().any(|m| m.id == message.id) {
            return false;
        }
        list.push(message);
        prune(list);
        true
    })
}

/// A session's agent read these messages (or was told that those agreements were dropped).
#[tauri::command(async)]
pub fn room_mark_read(workspace: String, ids: Vec<String>, session: String) -> Result<(), String> {
    update(&workspace, |list| {
        let mut changed = false;
        for m in list.iter_mut().filter(|m| ids.contains(&m.id)) {
            let untold = m.untold.len();
            m.untold.retain(|s| *s != session);
            changed |= m.untold.len() != untold;
            if !m.read_by.contains(&session) {
                m.read_by.push(session.clone());
                changed = true;
            }
        }
        changed
    })
}

/// Makes a message an agreement in force, or drops it: the sessions that had read it are then to
/// be told.
#[tauri::command(async)]
pub fn room_set_agreement(workspace: String, id: String, on: bool) -> Result<(), String> {
    update(&workspace, |list| {
        let Some(m) = list.iter_mut().find(|m| m.id == id) else {
            return false;
        };
        if m.agreement.unwrap_or(false) == on {
            return false;
        }
        m.agreement = Some(on);
        m.untold = if on { Vec::new() } else { m.read_by.clone() };
        true
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A project of its own under the tests' projects root, removed even when a test fails.
    struct TestProject(String);

    impl TestProject {
        fn new(name: &str) -> Self {
            std::env::set_var(
                "NYXS_PROJECTS_ROOT",
                std::env::temp_dir().join("nyxs-test-projects"),
            );
            TestProject(
                std::env::temp_dir()
                    .join(format!("nyxs-room-test-{name}"))
                    .to_string_lossy()
                    .into_owned(),
            )
        }
    }

    impl Drop for TestProject {
        fn drop(&mut self) {
            if let Some(dir) = crate::project_paths::project_data_dir(&self.0) {
                let _ = std::fs::remove_dir_all(dir);
            }
        }
    }

    fn message(id: &str) -> RoomMessage {
        RoomMessage {
            id: id.into(),
            from: "s1".into(),
            from_title: "One".into(),
            text: format!("Message {id}"),
            to: vec!["s2".into()],
            needs_reply: true,
            reply_to: None,
            agreement: None,
            read_by: Vec::new(),
            untold: Vec::new(),
            created_at: 1.0,
        }
    }

    #[test]
    fn keeps_the_messages_outside_the_project_and_who_read_them() {
        let ws = TestProject::new("keep");
        room_add(ws.0.clone(), message("a")).unwrap();
        room_add(ws.0.clone(), message("b")).unwrap();
        room_add(ws.0.clone(), message("b")).unwrap();
        room_mark_read(ws.0.clone(), vec!["a".into()], "s2".into()).unwrap();
        room_mark_read(ws.0.clone(), vec!["a".into()], "s2".into()).unwrap();
        let list = room_list(ws.0.clone()).unwrap();
        assert_eq!(
            list.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
            ["a", "b"]
        );
        assert_eq!(list[0].read_by, ["s2"]);
        assert!(list[1].read_by.is_empty());
        assert!(!room_path(&ws.0).unwrap().starts_with(&ws.0));
        assert!(room_add(
            ws.0.clone(),
            RoomMessage {
                text: " ".into(),
                ..message("c")
            }
        )
        .is_err());
    }

    #[test]
    fn a_dropped_agreement_is_to_be_told_to_whoever_read_it() {
        let ws = TestProject::new("agreement");
        room_add(ws.0.clone(), message("a")).unwrap();
        room_set_agreement(ws.0.clone(), "a".into(), true).unwrap();
        room_mark_read(ws.0.clone(), vec!["a".into()], "s2".into()).unwrap();
        room_set_agreement(ws.0.clone(), "a".into(), false).unwrap();
        let m = room_list(ws.0.clone()).unwrap().remove(0);
        assert_eq!((m.agreement, m.untold), (Some(false), vec!["s2".into()]));
        room_mark_read(ws.0.clone(), vec!["a".into()], "s2".into()).unwrap();
        assert!(room_list(ws.0.clone()).unwrap()[0].untold.is_empty());
    }

    fn between(id: &str, from: &str, to: &[&str]) -> RoomMessage {
        RoomMessage {
            from: from.into(),
            to: to.iter().map(|s| s.to_string()).collect(),
            ..message(id)
        }
    }

    fn ids(list: &[RoomMessage]) -> Vec<&str> {
        list.iter().map(|m| m.id.as_str()).collect()
    }

    #[test]
    fn a_deleted_sessions_messages_go_and_return_with_it() {
        let ws = TestProject::new("deleted");
        for (at, m) in [
            between("its-own", "gone", &["a"]),
            between("for-it", "a", &["gone"]),
            between("for-both", "a", &["gone", "b"]),
            between("others", "b", &["a"]),
            between("user-to-it", "user", &["gone"]),
        ]
        .into_iter()
        .enumerate()
        {
            let created_at = at as f64;
            room_add(ws.0.clone(), RoomMessage { created_at, ..m }).unwrap();
        }
        let left = swept(&ws.0, |id| id == "gone").unwrap();
        assert_eq!(ids(&left), ["for-both", "others"]);
        session_restored(&ws.0, "gone");
        let back = swept(&ws.0, |_| false).unwrap();
        assert_eq!(
            ids(&back),
            ["its-own", "for-it", "for-both", "others", "user-to-it"]
        );
    }

    #[test]
    fn with_one_session_left_only_the_agreements_in_force_stay() {
        let mut list = vec![
            between("news", "a", &[]),
            between("to-user", "a", &["user"]),
            RoomMessage {
                agreement: Some(true),
                ..between("agreed", "gone", &[])
            },
            RoomMessage {
                agreement: Some(false),
                ..between("dropped", "gone", &[])
            },
        ];
        assert_eq!(take_orphans(&mut list, |id| id == "gone").len(), 3);
        assert_eq!(ids(&list), ["agreed"]);
        // What the one left writes afterwards stays, with the agreement of the deleted one there.
        list.push(between("later", "a", &[]));
        assert!(take_orphans(&mut list, |id| id == "gone").is_empty());
        // Nobody was deleted: a session alone in its room keeps what it wrote.
        let mut alone = vec![between("news", "a", &[])];
        assert!(take_orphans(&mut alone, |_| false).is_empty());
    }

    #[test]
    fn the_oldest_go_past_the_cap_but_not_the_agreements() {
        let mut list: Vec<RoomMessage> = (0..MAX_MESSAGES + 2)
            .map(|i| message(&i.to_string()))
            .collect();
        list[0].agreement = Some(true);
        prune(&mut list);
        assert_eq!(list.len(), MAX_MESSAGES);
        assert_eq!((list[0].id.as_str(), list[1].id.as_str()), ("0", "3"));
    }

    #[test]
    fn a_room_that_doesnt_parse_is_set_aside() {
        let ws = TestProject::new("corrupt");
        let path = room_path(&ws.0).unwrap();
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, "{not json").unwrap();
        assert!(room_list(ws.0.clone()).unwrap().is_empty());
        assert!(path.with_extension("json.corrupt").exists());
    }
}
