//! Settings › Privacy › Export data: one zip with everything that is the user's own (their
//! sessions, artifacts, settings and personal memory) and nothing the machine can rebuild (search
//! index, file history, worktrees, caches, runtimes) or that unlocks an account (keys, tokens).
//!
//! Files are copied into the zip as they are read, line by line for text, so a long transcript
//! never sits whole in memory. Every text file goes through `redact_secrets` on the way, and JSON
//! settings through `scrub_json` too, so an API key pasted into a chat or a token in an MCP
//! server's headers doesn't end up in a file the user may hand to someone else.

use std::collections::HashSet;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;
use tauri::AppHandle;

type Zip = zip::ZipWriter<fs::File>;

const REDACTED: &str = "[redacted]";

/// Where the export reads from.
struct Sources {
    /// Every local project's data folder (`project_paths::projects_root`).
    projects: Option<PathBuf>,
    artifacts: Option<PathBuf>,
    /// Single files: (name in the zip, path on disk).
    config: Vec<(&'static str, PathBuf)>,
}

impl Sources {
    fn current() -> Self {
        let nyxs = crate::project_paths::nyxs_dir();
        let account = crate::project_paths::account_dir();
        let mut config = Vec::new();
        if let Some(n) = &nyxs {
            config.push(("config/settings.json", n.join("settings.json")));
            config.push(("config/NYXS.md", n.join("NYXS.md")));
        }
        if let Some(a) = &account {
            config.push(("config/nyxs.json", a.join("nyxs.json")));
        }
        Sources {
            projects: crate::project_paths::projects_root(),
            artifacts: crate::agent::artifacts_root().ok(),
            config,
        }
    }
}

#[derive(Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExportSummary {
    pub projects: usize,
    pub sessions: usize,
    pub artifacts: usize,
    pub config_files: usize,
}

fn secret_patterns() -> &'static [regex::Regex] {
    static P: OnceLock<Vec<regex::Regex>> = OnceLock::new();
    P.get_or_init(|| {
        [
            // OpenAI, Anthropic (sk-ant-), DeepSeek, OpenRouter (sk-or-) and other `sk-` keys.
            r"\bsk-[A-Za-z0-9_-]{20,}",
            r"\bxai-[A-Za-z0-9]{20,}",
            r"\bAIza[0-9A-Za-z_-]{35}",
            r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}",
            r"\bgithub_pat_[A-Za-z0-9_]{20,}",
            r"\bglpat-[A-Za-z0-9_-]{20,}",
            r"\bxox[abprs]-[A-Za-z0-9-]{10,}",
            r"\bhf_[A-Za-z0-9]{30,}",
            r"\bAKIA[0-9A-Z]{16}\b",
            r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}",
            r"(?i)\bbearer\s+[A-Za-z0-9._~+/-]{16,}=*",
        ]
        .iter()
        .map(|p| regex::Regex::new(p).expect("valid regex"))
        .collect()
    })
}

/// `text` with anything shaped like an API key or token replaced. A match needs a letter and a
/// digit, so a long slug such as `sk-learn-notes-for-the-course` stays.
fn redact_secrets(text: &str) -> String {
    let mut out = text.to_string();
    for re in secret_patterns() {
        if !re.is_match(&out) {
            continue;
        }
        out = re
            .replace_all(&out, |c: &regex::Captures| {
                let m = &c[0];
                let digit = m.bytes().any(|b| b.is_ascii_digit());
                let letter = m.bytes().any(|b| b.is_ascii_alphabetic());
                if digit && letter {
                    REDACTED.to_string()
                } else {
                    m.to_string()
                }
            })
            .into_owned();
    }
    out
}

fn is_secret_key(key: &str) -> bool {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    RE.get_or_init(|| {
        regex::Regex::new(
            r"(?i)(api[_-]?key|apikey|token|secret|passw(or)?d|authorization|cookie|credential|private[_-]?key)",
        )
        .expect("valid regex")
    })
    .is_match(key)
}

/// A settings JSON with its secrets taken out: string values under a key named like one
/// (`apiKey`, `accessToken`, `password`…) and every value of `env` and `headers` objects, where
/// MCP servers and custom endpoints keep their tokens. Numbers and switches stay
/// (`maxOutputTokens`).
fn scrub_json(value: &mut serde_json::Value) {
    match value {
        serde_json::Value::Object(map) => {
            for (key, v) in map.iter_mut() {
                let lower = key.to_ascii_lowercase();
                if lower == "env" || lower == "headers" {
                    if let serde_json::Value::Object(inner) = v {
                        for iv in inner.values_mut() {
                            if !iv.is_null() {
                                *iv = serde_json::Value::String(REDACTED.into());
                            }
                        }
                        continue;
                    }
                }
                if is_secret_key(key) && matches!(v, serde_json::Value::String(s) if !s.is_empty())
                {
                    *v = serde_json::Value::String(REDACTED.into());
                    continue;
                }
                scrub_json(v);
            }
        }
        serde_json::Value::Array(items) => items.iter_mut().for_each(scrub_json),
        _ => {}
    }
}

fn opts(size: u64) -> zip::write::SimpleFileOptions {
    zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .large_file(size >= u64::from(u32::MAX))
}

/// Copies a text file into the zip a line at a time, each line redacted.
fn add_text(zip: &mut Zip, name: &str, path: &Path) -> Result<bool, String> {
    let file = match fs::File::open(path) {
        Ok(f) => f,
        // Deleted while the export ran: left out.
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(format!("Couldn't read {}: {e}", path.display())),
    };
    let size = file.metadata().map(|m| m.len()).unwrap_or(0);
    zip.start_file(name, opts(size))
        .map_err(|e| e.to_string())?;
    let mut reader = BufReader::new(file);
    let mut line = Vec::new();
    loop {
        line.clear();
        let n = reader
            .read_until(b'\n', &mut line)
            .map_err(|e| format!("Couldn't read {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        let text = String::from_utf8_lossy(&line);
        zip.write_all(redact_secrets(&text).as_bytes())
            .map_err(|e| e.to_string())?;
    }
    Ok(true)
}

/// Copies a binary file (a thumbnail) into the zip as it is, in chunks.
fn add_binary(zip: &mut Zip, name: &str, path: &Path) -> Result<bool, String> {
    let mut file = match fs::File::open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(format!("Couldn't read {}: {e}", path.display())),
    };
    let size = file.metadata().map(|m| m.len()).unwrap_or(0);
    zip.start_file(name, opts(size))
        .map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Couldn't read {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        zip.write_all(&buf[..n]).map_err(|e| e.to_string())?;
    }
    Ok(true)
}

/// A settings JSON, scrubbed. One that doesn't parse goes in as text, still redacted.
fn add_json(zip: &mut Zip, name: &str, path: &Path) -> Result<bool, String> {
    let text = match fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(format!("Couldn't read {}: {e}", path.display())),
    };
    let out = match serde_json::from_str::<serde_json::Value>(&text) {
        Ok(mut v) => {
            scrub_json(&mut v);
            serde_json::to_string_pretty(&v).map_err(|e| e.to_string())? + "\n"
        }
        Err(_) => text,
    };
    zip.start_file(name, opts(out.len() as u64))
        .map_err(|e| e.to_string())?;
    zip.write_all(redact_secrets(&out).as_bytes())
        .map_err(|e| e.to_string())?;
    Ok(true)
}

fn is_text(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .as_deref(),
        Some("json" | "jsonl" | "html" | "htm" | "md" | "txt" | "css" | "js" | "svg" | "csv")
    )
}

fn add_any(zip: &mut Zip, name: &str, path: &Path) -> Result<bool, String> {
    if is_text(path) {
        add_text(zip, name, path)
    } else {
        add_binary(zip, name, path)
    }
}

fn sorted_entries(dir: &Path) -> Vec<fs::DirEntry> {
    let mut entries: Vec<_> = fs::read_dir(dir)
        .map(|r| r.flatten().collect())
        .unwrap_or_default();
    entries.sort_by_key(|e| e.file_name());
    entries
}

/// A project's sessions: each `<id>.jsonl` transcript and its `<id>.meta.json`, leaving out
/// sessions the user deleted (`.deleted-sessions/<id>`). Returns how many sessions went in.
fn add_project_sessions(zip: &mut Zip, dir: &Path, prefix: &str) -> Result<usize, String> {
    let deleted = dir.join(".deleted-sessions");
    let mut count = 0;
    for entry in sorted_entries(dir) {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some(id) = name
            .strip_suffix(".meta.json")
            .or_else(|| name.strip_suffix(".jsonl"))
        else {
            continue;
        };
        if !entry.file_type().is_ok_and(|t| t.is_file()) || deleted.join(id).exists() {
            continue;
        }
        let added = add_text(zip, &format!("{prefix}/{name}"), &entry.path())?;
        if added && name.ends_with(".jsonl") {
            count += 1;
        }
    }
    Ok(count)
}

fn add_dir_recursive(
    zip: &mut Zip,
    dir: &Path,
    prefix: &str,
    count: &mut usize,
) -> Result<(), String> {
    for entry in sorted_entries(dir) {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let name = entry.file_name().to_string_lossy().into_owned();
        let zname = format!("{prefix}/{name}");
        if kind.is_dir() {
            add_dir_recursive(zip, &entry.path(), &zname, count)?;
        } else if kind.is_file() && add_any(zip, &zname, &entry.path())? {
            *count += 1;
        }
    }
    Ok(())
}

fn utc_date(secs: u64) -> String {
    // Howard Hinnant's days-to-civil.
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02} {:02}:{:02} UTC",
        rem / 3600,
        (rem % 3600) / 60
    )
}

fn readme(version: &str, secs: u64, s: &ExportSummary) -> String {
    format!(
        "Nyxs data export\r\n\
         ================\r\n\
         \r\n\
         Exported: {date}\r\n\
         Nyxs version: {version}\r\n\
         \r\n\
         sessions/   Your chats, one folder per project ({projects} projects, {sessions} sessions).\r\n\
         \x20           <id>.jsonl is the full transcript, one message or event per line;\r\n\
         \x20           <id>.meta.json holds its title, model, dates and token usage.\r\n\
         artifacts/  Your artifacts ({artifacts}): artifact.json (name and type), index.html (the\r\n\
         \x20           current page), versions/ (every earlier version), thumb.png, and\r\n\
         \x20           folders.json (how they are sorted into folders).\r\n\
         config/     settings.json (your settings), nyxs.json (app configuration and projects)\r\n\
         \x20           and NYXS.md (your personal memory for the agent).\r\n\
         \r\n\
         Not included: the semantic search index, file history backups, worktrees, caches,\r\n\
         the video runtime, sessions of projects on remote (SSH) machines, and every API key,\r\n\
         token and password. Anything shaped like a key or token inside these files was\r\n\
         replaced with {REDACTED}.\r\n",
        date = utc_date(secs),
        projects = s.projects,
        sessions = s.sessions,
        artifacts = s.artifacts,
    )
}

fn write_export(
    dest: &Path,
    src: &Sources,
    version: &str,
    now: u64,
) -> Result<ExportSummary, String> {
    let file =
        fs::File::create(dest).map_err(|e| format!("Couldn't create {}: {e}", dest.display()))?;
    let mut zip = zip::ZipWriter::new(file);
    let mut summary = ExportSummary::default();

    if let Some(root) = src.projects.as_deref() {
        let mut used = HashSet::new();
        for entry in sorted_entries(root) {
            let dir = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            if !entry.file_type().is_ok_and(|t| t.is_dir())
                || name.starts_with('.')
                || name.ends_with(".migrating")
                || crate::project_paths::is_moved_data_dir(&dir)
            {
                continue;
            }
            let readable = crate::project_paths::readable_data_dir_name(&name);
            // Folder names that only differ in case collide when unzipped on Windows or macOS.
            let folder = if used.insert(readable.to_lowercase()) {
                readable.to_string()
            } else {
                used.insert(name.to_lowercase());
                name.clone()
            };
            let n = add_project_sessions(&mut zip, &dir, &format!("sessions/{folder}"))?;
            if n > 0 {
                summary.projects += 1;
                summary.sessions += n;
            }
        }
    }

    if let Some(root) = src.artifacts.as_deref().filter(|r| r.is_dir()) {
        for entry in sorted_entries(root) {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() {
                let mut files = 0;
                add_dir_recursive(
                    &mut zip,
                    &entry.path(),
                    &format!("artifacts/{name}"),
                    &mut files,
                )?;
                if files > 0 {
                    summary.artifacts += 1;
                }
            } else if kind.is_file() && name == "folders.json" {
                add_text(&mut zip, "artifacts/folders.json", &entry.path())?;
            }
        }
    }

    for (name, path) in &src.config {
        let added = if name.ends_with(".json") {
            add_json(&mut zip, name, path)?
        } else {
            add_text(&mut zip, name, path)?
        };
        if added {
            summary.config_files += 1;
        }
    }

    let note = readme(version, now, &summary);
    zip.start_file("README.txt", opts(note.len() as u64))
        .map_err(|e| e.to_string())?;
    zip.write_all(note.as_bytes()).map_err(|e| e.to_string())?;
    zip.finish().map_err(|e| e.to_string())?;
    Ok(summary)
}

/// Writes the export zip at `dest` and says what went in.
#[tauri::command(async)]
pub fn nyxs_export_data(app: AppHandle, dest: String) -> Result<ExportSummary, String> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let version = app.package_info().version.to_string();
    let dest = PathBuf::from(dest);
    let result = write_export(&dest, &Sources::current(), &version, now);
    if result.is_err() {
        // A half-written zip isn't an export.
        let _ = fs::remove_file(&dest);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Tmp(PathBuf);

    impl Tmp {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir()
                .join(format!("nyxs-data-export-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Tmp(dir)
        }
        fn write(&self, rel: &str, content: &str) -> PathBuf {
            let p = self.0.join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(&p, content).unwrap();
            p
        }
    }

    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn unzip(path: &Path) -> std::collections::BTreeMap<String, String> {
        let mut archive = zip::ZipArchive::new(fs::File::open(path).unwrap()).unwrap();
        let mut out = std::collections::BTreeMap::new();
        for i in 0..archive.len() {
            let mut f = archive.by_index(i).unwrap();
            let mut bytes = Vec::new();
            f.read_to_end(&mut bytes).unwrap();
            out.insert(
                f.name().to_string(),
                String::from_utf8_lossy(&bytes).into_owned(),
            );
        }
        out
    }

    const OPENAI: &str = "sk-proj-Abc123def456GHI789jkl012";
    const ANTHROPIC: &str = "sk-ant-api03-Zyx987wvu654TSR321qpo";
    const GOOGLE: &str = "AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q";
    const GITHUB: &str = "ghp_1234567890abcdefghijABCDEFGHIJ123456";

    #[test]
    fn the_zip_holds_the_users_data_and_nothing_the_machine_rebuilds() {
        let t = Tmp::new("all");
        let projects = t.0.join("projects");
        // A project's data folder by its current name (readable part + hash).
        let app = "projects/e--work-app-0123456789";
        t.write(
            &format!("{app}/s1.jsonl"),
            &format!(
                "{{\"role\":\"user\",\"text\":\"my key is {OPENAI}\"}}\n{{\"role\":\"assistant\",\"text\":\"hola\"}}\n"
            ),
        );
        t.write(&format!("{app}/s1.meta.json"), "{\"title\":\"First chat\"}");
        t.write(&format!("{app}/gone.jsonl"), "{}\n");
        t.write(&format!("{app}/gone.meta.json"), "{}");
        t.write(&format!("{app}/.deleted-sessions/gone"), "");
        t.write(&format!("{app}/rag/index.json"), "{\"chunks\":[]}");
        t.write(&format!("{app}/file-history/abc@v1"), "old file");
        t.write(&format!("{app}/snapshots/HEAD"), "ref");
        t.write(&format!("{app}/worktrees/w1/x.txt"), "tree");
        // An old folder already copied to its new name, and one still in use.
        t.write("projects/E--work-app/s1.jsonl", "{\"dup\":true}\n");
        t.write(
            "projects/E--work-app/.nyxs-moved-to",
            "e--work-app-0123456789",
        );
        t.write("projects/C--old-proj/s9.jsonl", "{\"old\":true}\n");
        t.write("projects/e--work-app-0123456789.migrating/s1.jsonl", "{}\n");

        let artifacts = t.0.join("artifacts");
        t.write("artifacts/a1/artifact.json", "{\"name\":\"Plan\"}");
        t.write("artifacts/a1/index.html", &format!("<p>{ANTHROPIC}</p>\n"));
        t.write("artifacts/a1/versions/1.html", "<p>v1</p>");
        fs::write(
            artifacts.join("a1").join("thumb.png"),
            [0x89, b'P', b'N', b'G', 0, 1, 2],
        )
        .unwrap();
        t.write("artifacts/folders.json", "[]");

        let settings = t.write(
            "nyxs/settings.json",
            &format!(
                r#"{{"theme":"dark","generation":{{"maxOutputTokens":8000}},
                   "customEndpoint":{{"url":"https://api.example.com","apiKey":"plain-key-value"}},
                   "mcpServers":{{"gh":{{"command":"gh-mcp","env":{{"GITHUB_TOKEN":"{GITHUB}"}},
                   "headers":{{"Authorization":"Bearer abc"}}}}}}}}"#
            ),
        );
        let global = t.write(
            "nyxs/accounts/7/nyxs.json",
            "{\"version\":2,\"projects\":[]}",
        );
        let memory = t.write(
            "nyxs/NYXS.md",
            &format!("- Prefer tabs\n- Google key {GOOGLE}\n"),
        );
        // Next to the config but never exported.
        t.write("nyxs/mcp-bridge-token", "tok");
        t.write("nyxs/video-runtime/node.exe", "bin");

        let src = Sources {
            projects: Some(projects),
            artifacts: Some(artifacts),
            config: vec![
                ("config/settings.json", settings),
                ("config/NYXS.md", memory),
                ("config/nyxs.json", global),
                ("config/missing.json", t.0.join("nyxs/none.json")),
            ],
        };
        let dest = t.0.join("out.zip");
        let summary = write_export(&dest, &src, "0.8.94", 1_796_860_800).unwrap();
        assert_eq!(
            summary,
            ExportSummary {
                projects: 2,
                sessions: 2,
                artifacts: 1,
                config_files: 3
            }
        );

        let files = unzip(&dest);
        let names: Vec<&str> = files.keys().map(String::as_str).collect();
        assert_eq!(
            names,
            [
                "README.txt",
                "artifacts/a1/artifact.json",
                "artifacts/a1/index.html",
                "artifacts/a1/thumb.png",
                "artifacts/a1/versions/1.html",
                "artifacts/folders.json",
                "config/NYXS.md",
                "config/nyxs.json",
                "config/settings.json",
                "sessions/C--old-proj/s9.jsonl",
                "sessions/e--work-app/s1.jsonl",
                "sessions/e--work-app/s1.meta.json",
            ]
        );

        assert!(files["sessions/e--work-app/s1.jsonl"].contains("\"hola\""));
        assert!(files["sessions/e--work-app/s1.jsonl"].lines().count() == 2);
        assert!(files["config/NYXS.md"].contains("Prefer tabs"));
        let s: serde_json::Value = serde_json::from_str(&files["config/settings.json"]).unwrap();
        assert_eq!(s["theme"], "dark");
        assert_eq!(s["generation"]["maxOutputTokens"], 8000);
        assert_eq!(s["customEndpoint"]["url"], "https://api.example.com");
        assert_eq!(s["customEndpoint"]["apiKey"], REDACTED);
        assert_eq!(s["mcpServers"]["gh"]["command"], "gh-mcp");
        assert_eq!(s["mcpServers"]["gh"]["env"]["GITHUB_TOKEN"], REDACTED);
        assert_eq!(s["mcpServers"]["gh"]["headers"]["Authorization"], REDACTED);

        let readme = &files["README.txt"];
        assert!(readme.contains("2026-12-10"), "{readme}");
        assert!(readme.contains("0.8.94"));
        assert!(readme.contains("2 sessions"));

        for (name, content) in &files {
            for secret in [
                OPENAI,
                ANTHROPIC,
                GOOGLE,
                GITHUB,
                "plain-key-value",
                "Bearer abc",
            ] {
                assert!(!content.contains(secret), "{secret} left in {name}");
            }
        }
    }

    #[test]
    fn redaction_keeps_ordinary_text() {
        let text = format!(
            "use sk-learn-notes-for-the-course and {OPENAI}; Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N\n"
        );
        let out = redact_secrets(&text);
        assert!(out.contains("sk-learn-notes-for-the-course"), "{out}");
        assert!(!out.contains(OPENAI), "{out}");
        assert!(!out.contains("eyJhbGci"), "{out}");
        assert_eq!(
            redact_secrets("task-1234567890abcdefghijk"),
            "task-1234567890abcdefghijk"
        );
    }

    #[test]
    fn data_folder_names_lose_their_hash_only() {
        use crate::project_paths::readable_data_dir_name as r;
        assert_eq!(r("e--optimicer-5deef1c07b"), "e--optimicer");
        assert_eq!(r("C--Users-me-Downloads"), "C--Users-me-Downloads");
        assert_eq!(r("my-app-notahash00"), "my-app-notahash00");
        assert_eq!(r("-0123456789"), "-0123456789");
    }

    #[test]
    fn sources_follow_the_test_projects_root() {
        let root = std::env::temp_dir().join("nyxs-test-projects");
        std::env::set_var("NYXS_PROJECTS_ROOT", &root);
        let src = Sources::current();
        assert_eq!(src.projects.as_deref(), Some(root.as_path()));
        assert_eq!(src.artifacts, Some(root.join(".artifacts")));
        assert!(src.config.iter().any(|(n, _)| *n == "config/nyxs.json"));
    }

    #[test]
    fn utc_dates() {
        assert_eq!(utc_date(0), "1970-01-01 00:00 UTC");
        assert_eq!(utc_date(951_782_400), "2000-02-29 00:00 UTC");
        assert_eq!(utc_date(1_796_860_800 + 3_661), "2026-12-10 01:01 UTC");
    }
}
