use super::vfs;
use serde::Serialize;

/// A project's file that an agent's CLI loads by itself and that can run commands.
#[derive(Serialize, Debug, PartialEq)]
pub struct CliConfigFile {
    /// Relative to the opened folder, `../` when it's in one above.
    path: String,
    text: String,
}

/// The files each CLI without a folder trust of its own takes from a project. Grok, Codex and
/// Antigravity ask for trust themselves and skip theirs until it's given.
fn files_of(cli: &str) -> (&'static [&'static str], &'static [&'static str]) {
    match cli {
        "cursor" => (
            &[
                ".cursor/hooks.json",
                ".cursor/mcp.json",
                ".cursor/cli.json",
                ".cursor/sandbox.json",
            ],
            &[],
        ),
        "opencode" => (
            &[
                "opencode.json",
                "opencode.jsonc",
                ".opencode/opencode.json",
                ".opencode/opencode.jsonc",
            ],
            // Every script in these runs when OpenCode starts.
            &[
                ".opencode/plugin",
                ".opencode/plugins",
                ".opencode/tool",
                ".opencode/tools",
            ],
        ),
        _ => (&[], &[]),
    }
}

fn join_all(dir: &str, rel: &str) -> String {
    rel.split('/')
        .fold(dir.to_string(), |at, part| vfs::join(&at, part))
}

/// What of `workspace` the CLI would load, from that folder up to its repository's root (they
/// look there too). Without a repository only the folder itself counts. A file that's there but
/// can't be read is an error: it can't be shown to the user, so it can't be trusted either.
#[tauri::command(async)]
pub fn agent_cli_project_config(
    workspace: String,
    cli: String,
) -> Result<Vec<CliConfigFile>, String> {
    let (files, dirs) = files_of(&cli);
    if files.is_empty() {
        return Ok(Vec::new());
    }
    let mut folders = vec![workspace.clone()];
    let mut in_repo = vfs::exists(&vfs::join(&workspace, ".git"));
    while !in_repo {
        let Some(up) = folders.last().and_then(|f| vfs::parent(f)) else {
            break;
        };
        in_repo = vfs::exists(&vfs::join(&up, ".git"));
        folders.push(up);
    }
    if !in_repo {
        folders.truncate(1);
    }
    let mut out = Vec::new();
    for (depth, folder) in folders.iter().enumerate() {
        let mut rels: Vec<String> = files.iter().map(|f| f.to_string()).collect();
        for dir in dirs {
            let mut names: Vec<String> = vfs::read_dir(&join_all(folder, dir))
                .map(|entries| {
                    entries
                        .into_iter()
                        .filter(|e| !e.is_dir)
                        .map(|e| e.name)
                        .collect()
                })
                .unwrap_or_default();
            names.sort();
            rels.extend(names.into_iter().map(|n| format!("{dir}/{n}")));
        }
        for rel in rels {
            let path = join_all(folder, &rel);
            let text = match vfs::read(&path) {
                Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                Err(e) => return Err(format!("Couldn't read {path}: {e}")),
            };
            out.push(CliConfigFile {
                path: format!("{}{rel}", "../".repeat(depth)),
                text,
            });
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn finds_what_a_cli_would_run_up_to_the_repository_root() {
        let root = std::env::temp_dir().join(format!("nyxs-cli-config-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let app = root.join("repo/packages/app");
        for dir in [
            "repo/.git",
            "repo/.opencode/plugin",
            "repo/.cursor",
            "repo/packages/app",
        ] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        // Above the repository: not the project's.
        fs::write(root.join("opencode.json"), "{}").unwrap();
        fs::write(root.join("repo/.opencode/plugin/b.js"), "b").unwrap();
        fs::write(root.join("repo/.opencode/plugin/a.js"), "a").unwrap();
        fs::write(root.join("repo/.cursor/hooks.json"), "{}").unwrap();
        fs::write(app.join("opencode.json"), "{\"mcp\":{}}").unwrap();
        let of = |cli: &str| -> Vec<String> {
            agent_cli_project_config(app.to_string_lossy().into(), cli.into())
                .unwrap()
                .into_iter()
                .map(|f| f.path)
                .collect()
        };
        let (opencode, cursor, grok) = (of("opencode"), of("cursor"), of("grok"));
        let _ = fs::remove_dir_all(&root);
        assert_eq!(
            opencode,
            [
                "opencode.json",
                "../../.opencode/plugin/a.js",
                "../../.opencode/plugin/b.js"
            ]
        );
        assert_eq!(cursor, ["../../.cursor/hooks.json"]);
        assert!(grok.is_empty());
    }
}
