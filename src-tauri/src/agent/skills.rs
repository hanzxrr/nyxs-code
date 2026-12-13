use super::*;

#[derive(Serialize)]
pub struct SkillInfo {
    name: String,
    dir: String,
    content: String,
    source: String,
}

fn scan_skills_dir(root: &str, source: &str, out: &mut Vec<SkillInfo>) {
    let entries = match super::vfs::read_dir(root) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries {
        if !entry.is_dir || entry.name.starts_with('.') {
            continue;
        }
        let dir = super::vfs::join(root, &entry.name);
        let content = match super::vfs::read_to_string(&super::vfs::join(&dir, "SKILL.md")) {
            Ok(c) => c,
            Err(_) => continue,
        };
        out.push(SkillInfo {
            name: entry.name,
            dir,
            content,
            source: source.to_string(),
        });
    }
}

const SKILL_BASE_DIRS: &[&str] = &[".nyxs", ".claude"];

#[tauri::command(async)]
pub fn agent_list_skills(workspace: Option<String>) -> Result<Vec<SkillInfo>, String> {
    let mut skills: Vec<SkillInfo> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();

    let mut add_from = |dir: &str, source: &str| {
        let mut found = Vec::new();
        scan_skills_dir(dir, source, &mut found);
        for s in found {
            if seen.insert(s.name.clone()) {
                skills.push(s);
            }
        }
    };

    if let Some(ws) = &workspace {
        if !ws.is_empty() {
            for base in SKILL_BASE_DIRS {
                add_from(
                    &super::vfs::join(&super::vfs::join(ws, base), "skills"),
                    "project",
                );
            }
        }
    }

    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .ok();
    if let Some(home) = home {
        for base in SKILL_BASE_DIRS {
            add_from(
                &Path::new(&home).join(base).join("skills").to_string_lossy(),
                "user",
            );
        }
    }

    Ok(skills)
}

#[tauri::command(async)]
pub fn agent_read_memory(workspace: String) -> Result<String, String> {
    if workspace.is_empty() {
        return Ok(String::new());
    }
    let candidates = [
        super::vfs::join(&workspace, "NYXS.md"),
        super::vfs::join(&super::vfs::join(&workspace, ".nyxs"), "NYXS.md"),
        super::vfs::join(&workspace, "AGENTS.md"),
        super::vfs::join(&workspace, "CLAUDE.md"),
    ];
    for path in candidates {
        if let Ok(content) = super::vfs::read_to_string(&path) {
            if !content.trim().is_empty() {
                return Ok(content);
            }
        }
    }
    Ok(String::new())
}

/// The memory Claude Code keeps for a project (auto-memory): its folder and the `MEMORY.md` index.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeMemory {
    dir: String,
    index: String,
    /// Notes about the project that nobody has checked for long (memories.rs).
    due: Vec<super::memories::DueNote>,
}

/// Claude Code names a project's folder after its path with every non-alphanumeric character
/// turned into `-` (`D:\optimicer` → `D--optimicer`).
fn claude_project_slug(workspace: &str) -> String {
    workspace
        .trim_end_matches(['\\', '/'])
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

fn claude_config_dir() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|d| !d.is_empty()) {
        return Some(PathBuf::from(dir));
    }
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(|h| PathBuf::from(h).join(".claude"))
}

fn claude_memory_dir(projects: &Path, workspace: &str) -> Option<PathBuf> {
    let slug = claude_project_slug(workspace);
    let exact = projects.join(&slug).join("memory");
    if exact.is_dir() {
        return Some(exact);
    }
    // Long paths are cut to 200 characters plus a hash suffix: match on the cut prefix.
    if slug.len() <= 200 {
        return None;
    }
    let prefix = &slug[..200];
    fs::read_dir(projects)
        .ok()?
        .filter_map(|e| e.ok())
        .find(|e| e.file_name().to_string_lossy().starts_with(prefix))
        .map(|e| e.path().join("memory"))
        .filter(|p| p.is_dir())
}

/// The main checkout of the repository `workspace` is in, also from one of its worktrees, whose
/// `.git` is a file that points into the main checkout's. None outside a repository.
pub(super) fn main_checkout(workspace: &Path) -> Option<PathBuf> {
    // A relative path (or an ssh:// one) would end up looking in the app's own folder.
    if !workspace.is_absolute() {
        return None;
    }
    let root = workspace.ancestors().find(|d| d.join(".git").exists())?;
    let main = fs::read_to_string(root.join(".git")).ok().and_then(|text| {
        let git_dir = root.join(text.trim().strip_prefix("gitdir:")?.trim());
        let worktrees = git_dir.parent()?;
        let common = worktrees.parent()?;
        (worktrees.ends_with("worktrees") && common.ends_with(".git"))
            .then(|| common.parent().map(Path::to_path_buf))?
    });
    Some(main.unwrap_or_else(|| root.to_path_buf()))
}

/// The folder of Claude Code's memory for this project, if it has one. Claude Code keeps one per
/// repository, under its main checkout: a worktree or a folder inside it has none of its own.
pub(crate) fn claude_memory_dir_for(workspace: &str) -> Option<PathBuf> {
    claude_memory_in(&claude_config_dir()?.join("projects"), workspace)
}

/// The project whose notes `workspace` shares (its repository's main checkout, else itself) and
/// their folder, which may not be there yet.
pub(super) fn claude_memory_home(workspace: &str) -> Result<(String, PathBuf), String> {
    let projects = claude_config_dir()
        .ok_or("Couldn't find the user's folder.")?
        .join("projects");
    let home = main_checkout(Path::new(workspace)).map_or_else(
        || workspace.to_string(),
        |p| p.to_string_lossy().to_string(),
    );
    if let Some(dir) = claude_memory_in(&projects, workspace) {
        return Ok((home, dir));
    }
    let slug = claude_project_slug(&home);
    // Claude Code ends a longer name with a hash of its own: a folder made here under another
    // name would be one it never reads.
    if slug.len() > 200 {
        return Err("This project's path is too long to keep notes about it.".into());
    }
    Ok((home, projects.join(slug).join("memory")))
}

fn claude_memory_in(projects: &Path, workspace: &str) -> Option<PathBuf> {
    claude_memory_dir(projects, workspace).or_else(|| {
        let main = main_checkout(Path::new(workspace))?;
        // Git writes its paths with forward slashes; the folder's name is the same either way.
        claude_memory_dir(projects, &main.to_string_lossy())
    })
}

/// Claude Code's memory for this project, so other providers' models can follow it too.
#[tauri::command(async)]
pub fn agent_read_claude_memory(workspace: String) -> Result<Option<ClaudeMemory>, String> {
    if workspace.is_empty() {
        return Ok(None);
    }
    let Some(dir) = claude_memory_dir_for(&workspace) else {
        return Ok(None);
    };
    let index = fs::read_to_string(dir.join("MEMORY.md")).unwrap_or_default();
    if index.trim().is_empty() {
        return Ok(None);
    }
    // The index only carries one line per memory: the model has to open each file with Read,
    // and the folder sits outside the workspace. Readable, never writable: these are Claude
    // Code's notes, not the other models' to edit.
    super::scope::add_read_only_root(dir.clone());
    Ok(Some(ClaudeMemory {
        due: super::memories::due_notes(&dir),
        dir: dir.to_string_lossy().to_string(),
        index,
    }))
}

#[tauri::command(async)]
pub fn nyxs_read_text(path: String) -> Result<String, String> {
    confine(&path, None)?;
    Ok(agent_read_text(path, None, None)
        .ok()
        .flatten()
        .map(ReadText::into_text)
        .unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_project_slug_matches_claude_code() {
        assert_eq!(claude_project_slug(r"D:\optimicer"), "D--optimicer");
        assert_eq!(
            claude_project_slug(r"C:\Users\alice\.nyxs\x\"),
            "C--Users-alice--nyxs-x"
        );
        assert_eq!(claude_project_slug("/home/me/my_app"), "-home-me-my-app");
    }

    #[test]
    fn a_worktree_and_a_subfolder_use_the_main_checkouts_memory() {
        let base = std::env::temp_dir().join(format!("nyxs-claude-mem-wt-{}", std::process::id()));
        let repo = base.join("repo");
        let wt = base.join("trees").join("session-a");
        let projects = base.join("projects");
        fs::create_dir_all(repo.join(".git/worktrees/session-a")).unwrap();
        fs::create_dir_all(repo.join("packages/app")).unwrap();
        fs::create_dir_all(&wt).unwrap();
        let git_dir = repo.join(".git/worktrees/session-a");
        let git_dir = git_dir.to_string_lossy().replace('\\', "/");
        fs::write(wt.join(".git"), format!("gitdir: {git_dir}\n")).unwrap();
        // A submodule's `.git` is a file too, but it is a repository of its own.
        let module = repo.join("vendor/lib");
        fs::create_dir_all(&module).unwrap();
        fs::write(module.join(".git"), "gitdir: ../../.git/modules/lib\n").unwrap();
        let memory = projects
            .join(claude_project_slug(&repo.to_string_lossy()))
            .join("memory");
        fs::create_dir_all(&memory).unwrap();

        let found = |ws: &Path| claude_memory_in(&projects, &ws.to_string_lossy());
        assert_eq!(found(&repo), Some(memory.clone()));
        assert_eq!(found(&wt), Some(memory.clone()));
        assert_eq!(found(&repo.join("packages/app")), Some(memory));
        assert_eq!(found(&module), None);
        assert_eq!(claude_memory_in(&projects, "ssh://host/repo"), None);
        let _ = fs::remove_dir_all(&base);
    }

    /// Other providers' models get the index in their prompt and must then open each memory
    /// with Read: the folder is outside the workspace, so finding it has to open it for reading
    /// (and only for reading).
    #[test]
    fn claude_memory_folder_becomes_readable_but_not_writable() {
        let base = std::env::temp_dir().join(format!("nyxs-claude-mem-{}", std::process::id()));
        let ws = base.join("ws");
        let config = base.join("claude");
        let mem = config
            .join("projects")
            .join(claude_project_slug(&ws.to_string_lossy()))
            .join("memory");
        fs::create_dir_all(&ws).unwrap();
        fs::create_dir_all(&mem).unwrap();
        fs::write(
            mem.join("MEMORY.md"),
            "- [Lang](lang.md) — reply in Spanish",
        )
        .unwrap();
        fs::write(mem.join("lang.md"), "Reply in Spanish.").unwrap();
        let note = mem.join("lang.md").to_string_lossy().to_string();

        agent_set_path_scope(
            "scope-claude-mem".into(),
            vec![ws.to_string_lossy().to_string()],
        );
        assert!(super::super::scope::confine(&note, Some("scope-claude-mem")).is_err());

        std::env::set_var("CLAUDE_CONFIG_DIR", &config);
        let found = agent_read_claude_memory(ws.to_string_lossy().to_string()).unwrap();
        std::env::remove_var("CLAUDE_CONFIG_DIR");
        assert!(found.is_some_and(|m| m.index.contains("lang.md")));

        assert!(super::super::scope::confine(&note, Some("scope-claude-mem")).is_ok());
        assert!(
            super::super::scope::confine_write(&note, Some("scope-claude-mem"), false).is_err()
        );
        let _ = fs::remove_dir_all(&base);
    }
}
