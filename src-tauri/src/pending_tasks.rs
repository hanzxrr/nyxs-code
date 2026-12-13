//! Tasks an agent proposed instead of starting them (ProposeTask): the chat shows each as a card
//! with "New session" and "Do it here", and the ones the user doesn't take wait in the sidebar's
//! list for the folder. They are the app's state, so they live in the project's data folder
//! (`pending-tasks/tasks.json`), never in the project, and go after 30 days.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

/// How long a proposal is kept, handled or not.
const KEEP_MS: f64 = 30.0 * 24.0 * 3600.0 * 1000.0;
/// The most kept per folder: the oldest go first.
const MAX_TASKS: usize = 200;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PendingTask {
    id: String,
    title: String,
    /// What the session that takes it is told: everything it needs.
    message: String,
    /// The session that proposed it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    from_session: Option<String>,
    /// Milliseconds since the epoch.
    created_at: f64,
    /// "pending"; how the user handled it: "started" (a new session), "here" (sent to the open
    /// session, `taken_by`) or "dismissed"; or "done", when an agent found it solved.
    status: String,
    /// The session it was sent to, or the one that marked it done.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    taken_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    handled_at: Option<f64>,
}

const STATUSES: [&str; 5] = ["pending", "started", "here", "dismissed", "done"];

/// Read-modify-writes of the lists run one at a time, so two proposals arriving together both stay.
fn lock() -> std::sync::MutexGuard<'static, ()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

fn tasks_path(workspace: &str) -> Result<PathBuf, String> {
    crate::project_paths::project_feature_dir(workspace, "pending-tasks")
        .map(|d| d.join("tasks.json"))
        .ok_or_else(|| format!("No data folder for {workspace}"))
}

fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

/// The folder's list. Only a missing file reads as empty; one that doesn't parse is moved aside
/// (`tasks.json.corrupt`) and the list starts over, since proposals can be made again.
fn read(path: &Path) -> Result<Vec<PendingTask>, String> {
    let text = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Couldn't read {}: {e}", path.display())),
    };
    match serde_json::from_str::<Vec<PendingTask>>(&text) {
        Ok(list) => Ok(list),
        Err(e) => {
            let aside = path.with_extension("json.corrupt");
            let _ = std::fs::rename(path, &aside);
            eprintln!(
                "[pending-tasks] {} didn't parse ({e}); moved to {}",
                path.display(),
                aside.display()
            );
            Ok(Vec::new())
        }
    }
}

fn write(path: &Path, list: &[PendingTask]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    }
    let json = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    crate::agent::text_io::write_atomic(path, json.as_bytes())
        .map_err(|e| format!("Couldn't save {}: {e}", path.display()))
}

/// Drops the ones older than 30 days, and the oldest past the cap. True when any went.
fn prune(list: &mut Vec<PendingTask>, now: f64) -> bool {
    let before = list.len();
    list.retain(|t| now - t.created_at <= KEEP_MS);
    if list.len() > MAX_TASKS {
        list.sort_by(|a, b| b.created_at.total_cmp(&a.created_at));
        list.truncate(MAX_TASKS);
    }
    list.len() != before
}

/// The folder's proposals, newest first, without the expired ones.
#[tauri::command(async)]
pub fn pending_tasks_list(workspace: String) -> Result<Vec<PendingTask>, String> {
    let _guard = lock();
    let path = tasks_path(&workspace)?;
    let mut list = read(&path)?;
    if prune(&mut list, now_ms()) {
        write(&path, &list)?;
    }
    list.sort_by(|a, b| b.created_at.total_cmp(&a.created_at));
    Ok(list)
}

/// Adds a proposal (or replaces the one with its id), pending.
#[tauri::command(async)]
pub fn pending_tasks_add(workspace: String, mut task: PendingTask) -> Result<(), String> {
    if task.id.trim().is_empty() || task.title.trim().is_empty() {
        return Err("A task needs an id and a title".into());
    }
    task.status = "pending".into();
    task.handled_at = None;
    task.taken_by = None;
    let _guard = lock();
    let path = tasks_path(&workspace)?;
    let mut list = read(&path)?;
    list.retain(|t| t.id != task.id);
    list.push(task);
    prune(&mut list, now_ms());
    write(&path, &list)
}

/// Marks how a proposal was handled, and by which session when it was one (`by`). False when it
/// isn't in the list (expired).
#[tauri::command(async)]
pub fn pending_tasks_set_status(
    workspace: String,
    id: String,
    status: String,
    by: Option<String>,
) -> Result<bool, String> {
    if !STATUSES.contains(&status.as_str()) {
        return Err(format!("Unknown task status: {status}"));
    }
    let _guard = lock();
    let path = tasks_path(&workspace)?;
    let mut list = read(&path)?;
    let Some(task) = list.iter_mut().find(|t| t.id == id) else {
        return Ok(false);
    };
    task.handled_at = (status != "pending").then(now_ms);
    task.taken_by = by.filter(|_| status != "pending");
    task.status = status;
    write(&path, &list)?;
    Ok(true)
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
                    .join(format!("nyxs-pending-test-{name}"))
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

    fn task(id: &str, created_at: f64) -> PendingTask {
        PendingTask {
            id: id.into(),
            title: format!("Task {id}"),
            message: "Do it".into(),
            from_session: Some("s1".into()),
            created_at,
            status: "started".into(),
            taken_by: None,
            handled_at: Some(1.0),
        }
    }

    #[test]
    fn keeps_proposals_outside_the_project_and_marks_them() {
        let ws = TestProject::new("keep");
        let now = now_ms();
        pending_tasks_add(ws.0.clone(), task("a", now - 1000.0)).unwrap();
        pending_tasks_add(ws.0.clone(), task("b", now)).unwrap();
        let list = pending_tasks_list(ws.0.clone()).unwrap();
        assert_eq!(
            list.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
            ["b", "a"]
        );
        // Added as pending, whatever the caller said.
        assert!(list
            .iter()
            .all(|t| t.status == "pending" && t.handled_at.is_none()));
        let set = |id: &str, status: &str, by: Option<&str>| {
            pending_tasks_set_status(ws.0.clone(), id.into(), status.into(), by.map(Into::into))
        };
        assert!(set("a", "done", Some("s2")).unwrap());
        assert!(!set("zz", "here", None).unwrap());
        assert!(set("a", "nope", None).is_err());
        let a = pending_tasks_list(ws.0.clone())
            .unwrap()
            .into_iter()
            .find(|t| t.id == "a")
            .unwrap();
        assert_eq!(
            (a.status.as_str(), a.taken_by.as_deref()),
            ("done", Some("s2"))
        );
        assert!(set("a", "pending", Some("s2")).unwrap());
        let a = pending_tasks_list(ws.0.clone()).unwrap().remove(1);
        assert_eq!((a.handled_at, a.taken_by), (None, None));
        let path = tasks_path(&ws.0).unwrap();
        assert!(!path.starts_with(&ws.0), "{}", path.display());
    }

    #[test]
    fn proposals_go_after_30_days() {
        let ws = TestProject::new("expire");
        let now = now_ms();
        let path = tasks_path(&ws.0).unwrap();
        write(&path, &[task("old", now - KEEP_MS - 1.0), task("new", now)]).unwrap();
        let list = pending_tasks_list(ws.0.clone()).unwrap();
        assert_eq!(
            list.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
            ["new"]
        );
        assert_eq!(read(&path).unwrap().len(), 1);
    }

    #[test]
    fn a_list_that_doesnt_parse_is_set_aside() {
        let ws = TestProject::new("corrupt");
        let path = tasks_path(&ws.0).unwrap();
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, "{not json").unwrap();
        assert!(pending_tasks_list(ws.0.clone()).unwrap().is_empty());
        assert!(path.with_extension("json.corrupt").exists());
    }
}
