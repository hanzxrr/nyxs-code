//! Claude Code's own sandbox for its commands (`claude sandbox …`, Windows): what the CLI says
//! about it, installing it, and the `--settings` a run gets when the user turned it on in Nyxs.
//! Nyxs never writes the user's `~/.claude/settings.json` for it.

use std::process::Stdio;

use serde_json::{json, Value};

use super::install::{base_command, locate_claude};

/// The last JSON object a `claude sandbox …` command printed.
fn last_json(out: &str) -> Option<Value> {
    out.lines()
        .rev()
        .map(str::trim)
        .filter(|l| l.starts_with('{'))
        .find_map(|l| serde_json::from_str::<Value>(l).ok())
}

fn run_sandbox(args: &[&str]) -> Result<(String, String, bool), String> {
    let bin = locate_claude().ok_or("Claude Code isn't installed.")?;
    let mut cmd = base_command(&bin);
    cmd.arg("sandbox")
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let out = cmd
        .output()
        .map_err(|e| format!("Couldn't run Claude Code: {e}"))?;
    Ok((
        String::from_utf8_lossy(&out.stdout).to_string(),
        String::from_utf8_lossy(&out.stderr).to_string(),
        out.status.success(),
    ))
}

/// `claude sandbox status`: whether this CLI has the sandbox (`supported`), whether it's set up
/// on this PC (`installed`) and why not (`reasons`). A CLI without the command answers
/// `{ supported: false, missing: true }`.
#[tauri::command(async)]
pub fn claude_code_sandbox_status() -> Result<Value, String> {
    let (out, err, _) = run_sandbox(&["status"])?;
    Ok(last_json(&out).unwrap_or_else(|| {
        json!({
            "supported": false,
            "installed": false,
            "missing": true,
            "reasons": [err.lines().next().unwrap_or("").trim()],
        })
    }))
}

/// `claude sandbox install`: sets up the sandbox's Windows account and network filters. It asks
/// for administrator approval itself (one UAC prompt) and answers `{ status, message }`.
#[tauri::command(async)]
pub fn claude_code_sandbox_install() -> Result<Value, String> {
    let (out, err, ok) = run_sandbox(&["install"])?;
    match last_json(&out) {
        Some(v) => Ok(v),
        None if ok => Ok(json!({ "status": "ok", "message": "" })),
        None => Err(err.trim().to_string()),
    }
}

/// The `--settings` JSON: the sandbox mode Nyxs' setting names (`on` turns it on, `strict` also
/// forbids commands from running outside it; anything else leaves the user's own settings),
/// Ultracode when the session has it on, and the context size `model` compacts at.
pub(super) fn settings_arg(
    mode: Option<&str>,
    ultracode: bool,
    compact_window: Option<&Value>,
    model: Option<&str>,
) -> Option<String> {
    let mut settings = serde_json::Map::new();
    match mode {
        Some("on") => {
            settings.insert("sandbox".into(), json!({ "enabled": true }));
        }
        Some("strict") => {
            settings.insert(
                "sandbox".into(),
                json!({ "enabled": true, "allowUnsandboxedCommands": false }),
            );
        }
        _ => {}
    }
    if ultracode {
        settings.insert("ultracode".into(), json!(true));
    }
    match (compact_window, model) {
        // Over the user's own size for the model, and capped by the CLI at the model's window.
        (Some(Value::Number(tokens)), _) if tokens.is_u64() => {
            settings.insert("autoCompactWindow".into(), json!(tokens));
        }
        // The CLI takes "auto" only as a model's own setting; it resolves an alias ("opus").
        (Some(Value::String(auto)), Some(model)) if auto == "auto" => {
            settings.insert(
                "modelSettings".into(),
                json!({ model: { "autoCompactWindow": "auto" } }),
            );
        }
        _ => {}
    }
    (!settings.is_empty()).then(|| Value::Object(settings).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_status_line_after_any_notice() {
        let out = "Checking…\n{\"statusVersion\":3,\"supported\":false,\"installed\":false}\n";
        assert_eq!(last_json(out).unwrap()["statusVersion"], 3);
        assert!(last_json("error: unknown command 'sandbox'").is_none());
    }

    #[test]
    fn the_mode_becomes_the_cli_settings() {
        assert_eq!(
            settings_arg(Some("on"), false, None, None).unwrap(),
            r#"{"sandbox":{"enabled":true}}"#
        );
        let strict: Value =
            serde_json::from_str(&settings_arg(Some("strict"), false, None, None).unwrap())
                .unwrap();
        assert_eq!(strict["sandbox"]["allowUnsandboxedCommands"], false);
        assert_eq!(settings_arg(Some("off"), false, None, None), None);
        assert_eq!(settings_arg(None, false, None, None), None);
        assert_eq!(
            settings_arg(None, false, Some(&json!(1_000_000)), None).unwrap(),
            r#"{"autoCompactWindow":1000000}"#
        );
        let both: Value =
            serde_json::from_str(&settings_arg(Some("on"), true, None, None).unwrap()).unwrap();
        assert_eq!(both["ultracode"], true);
        assert_eq!(both["sandbox"]["enabled"], true);
    }
}
