//! Compiles one scene on demand, before it is written or after it was edited by hand, so a
//! broken scene never replaces one that works. The work is the player's own `serve.mjs`
//! (`--check-scene`): the same esbuild options, plugins and package resolution as the real build,
//! in memory, so the answer says exactly what the player would say.

use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::{env, project, runtime};

const TIMEOUT: Duration = Duration::from_secs(60);
const MARKER: &str = "NYXS_SCENE_CHECK=";

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SceneCheckError {
    /// Relative to the project, like `scenes/Title.tsx`.
    pub file: Option<String>,
    pub line: Option<u32>,
    pub column: Option<u32>,
    pub text: String,
    pub line_text: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneCheck {
    pub ok: bool,
    pub errors: Vec<SceneCheckError>,
}

fn safe_file(file: &str) -> Result<String, String> {
    let name = Path::new(file)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("");
    // A backslash is no separator on Linux or macOS: refuse both slashes on every system.
    if name.is_empty() || name != file || name.contains(['/', '\\']) || !name.ends_with(".tsx") {
        return Err(format!(
            "A scene's file is a plain .tsx name inside scenes/, like \"Title.tsx\"; got {file:?}."
        ));
    }
    Ok(name.to_string())
}

/// Checks `code` (or the file already in `scenes/` when there is none). It writes nothing.
pub fn check(
    app: &AppHandle,
    workspace: &str,
    slug: &str,
    file: &str,
    code: Option<&str>,
) -> Result<SceneCheck, String> {
    check_with(&runtime::ready_dir(app)?, workspace, slug, file, code)
}

/// `check` with the runtime to use.
pub(super) fn check_with(
    runtime: &Path,
    workspace: &str,
    slug: &str,
    file: &str,
    code: Option<&str>,
) -> Result<SceneCheck, String> {
    let dir = project::project_dir(workspace, slug)?;
    let serve = runtime.join("nyxs").join("serve.mjs");
    if !serve.is_file() {
        return Err(format!("The player server is missing: {}", serve.display()));
    }
    let file = safe_file(file)?;
    let source = match code {
        Some(c) if !c.trim().is_empty() => c.to_string(),
        _ => {
            let path = dir.join("scenes").join(&file);
            std::fs::read_to_string(&path)
                .map_err(|e| format!("Couldn't read {}: {e}", path.display()))?
        }
    };
    let dir_arg = dir.to_string_lossy().into_owned();
    let cmd = env::toolchain().node_script(
        runtime,
        &serve,
        &["--project", &dir_arg, "--check-scene", &file],
    )?;
    let out = env::run_capture_with_input(cmd, source.as_bytes(), TIMEOUT)?;
    if !out.ok() {
        return Err(format!(
            "Couldn't check the scene: {}",
            env::tail_lines(&out.stderr, 12)
        ));
    }
    parse_output(&out.stdout)
}

/// The last marker line of the check's stdout: serve.mjs's own logging may come before it.
fn parse_output(stdout: &[u8]) -> Result<SceneCheck, String> {
    let answer = String::from_utf8_lossy(stdout)
        .lines()
        .rev()
        .find_map(|line| line.strip_prefix(MARKER).map(str::to_string))
        .ok_or_else(|| "The scene check printed no result.".to_string())?;
    serde_json::from_str(&answer)
        .map_err(|e| format!("The scene check's result was unreadable: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_scene_file_is_a_plain_tsx_name() {
        assert_eq!(safe_file("Title.tsx").unwrap(), "Title.tsx");
        for bad in [
            "",
            "scenes/Title.tsx",
            "../Title.tsx",
            "Title.jsx",
            "Title",
            "\\Title.tsx",
        ] {
            assert!(safe_file(bad).is_err(), "{bad:?} must be refused");
        }
    }

    #[test]
    fn reads_the_last_result_the_checker_printed() {
        let out = b"bundling...\nNYXS_SCENE_CHECK={\"ok\":false,\"errors\":[]}\nNYXS_SCENE_CHECK={\"ok\":true,\"errors\":[]}\n";
        assert!(parse_output(out).unwrap().ok);
        let failed = b"NYXS_SCENE_CHECK={\"ok\":false,\"errors\":[{\"file\":\"scenes/A.tsx\",\"line\":2,\"column\":3,\"text\":\"Expected )\",\"lineText\":\"const a = (\"}]}";
        let r = parse_output(failed).unwrap();
        assert!(!r.ok);
        assert_eq!(r.errors[0].line, Some(2));
        assert!(parse_output(b"nothing here").is_err());
    }
}
