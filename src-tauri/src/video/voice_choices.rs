//! What the user decided about each voice after hearing it: the ones they approved, the ones they
//! don't want, and why. It's their taste, so it's the same in every project and lives with the engine.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};

use super::voice_engine;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Approved,
    Vetoed,
    #[default]
    Unheard,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Choice {
    pub status: Status,
    /// What for, in the user's words: "narrator", "characters only".
    pub note: String,
}

pub type Choices = BTreeMap<String, Choice>;

pub fn id_of(engine: &str, voice: &str) -> String {
    if engine == "local" {
        voice.to_string()
    } else {
        format!("{engine}:{voice}")
    }
}

fn file() -> Result<PathBuf, String> {
    Ok(voice_engine::root()?.join("choices.json"))
}

pub fn load() -> Result<Choices, String> {
    let file = file()?;
    match std::fs::read(&file) {
        Ok(b) => {
            serde_json::from_slice(&b).map_err(|e| format!("Couldn't read {}: {e}", file.display()))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Choices::new()),
        Err(e) => Err(format!("Couldn't read {}: {e}", file.display())),
    }
}

/// Keeps the user's word on a voice; `Unheard` forgets it.
pub fn mark(engine: &str, voice: &str, status: Status, note: &str) -> Result<(), String> {
    static ONE: OnceLock<Mutex<()>> = OnceLock::new();
    let _one = ONE
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let voice = match engine {
        "local" => voice_engine::find_voice(voice)?.id.to_string(),
        _ => voice.trim().to_string(),
    };
    if voice.is_empty() {
        return Err("Say which voice.".into());
    }
    let mut all = load()?;
    let id = id_of(engine, &voice);
    match status {
        Status::Unheard => {
            all.remove(&id);
        }
        _ => {
            all.insert(
                id,
                Choice {
                    status,
                    note: note.trim().to_string(),
                },
            );
        }
    }
    let file = file()?;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    }
    super::project::write_json(&file, &serde_json::json!(all))
}

pub fn refuse_vetoed(all: &Choices, engine: &str, voice: &str) -> Result<(), String> {
    match all.get(&id_of(engine, voice)) {
        Some(c) if c.status == Status::Vetoed => Err(format!(
            "The user doesn't want the voice {voice:?}: use another one (the voices tool lists them)."
        )),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_vetoed_voice_is_refused() {
        let mut all = Choices::new();
        all.insert(
            "am_eric".into(),
            Choice {
                status: Status::Vetoed,
                note: String::new(),
            },
        );
        assert!(refuse_vetoed(&all, "local", "am_eric").is_err());
        assert!(refuse_vetoed(&all, "cartesia", "am_eric").is_ok());
        assert!(refuse_vetoed(&all, "local", "am_fenrir").is_ok());
        let json = serde_json::to_string(&all).unwrap();
        assert!(json.contains("\"vetoed\""), "{json}");
    }
}
