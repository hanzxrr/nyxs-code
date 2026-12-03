//! The local voice: Kokoro-82M (Apache-2.0) run by ONNX Runtime's WebAssembly build (MIT) inside the
//! runtime's `nyxs/voice.mjs`. Nothing is installed: these files are downloaded once into
//! `~/.nyxs/voice-engine/<version>/`, each checked against its SHA-256.

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use sha2::{Digest, Sha256};

/// Bump it when a file below changes: it's the folder's name, and part of every line's cache key.
pub const VERSION: &str = "kokoro-1.0-q8-1";

const MODEL: &str = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/dd4401a9add81ac692d20e240d22ec9dda82cc29";
const WORDS: &str = "https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data";
const ORT: &str = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist";
const ORT_COMMON: &str =
    "https://registry.npmjs.org/onnxruntime-common/-/onnxruntime-common-1.31.1.tgz";

struct File {
    path: &'static str,
    base: &'static str,
    name: &'static str,
    sha256: &'static str,
    size: u64,
}

const FILES: &[File] = &[
    File {
        path: "model.onnx",
        base: MODEL,
        name: "onnx/model_quantized.onnx",
        sha256: "c0c02b3299fd97c34ea92a98e6d41eaa1a739c8f77bf685aac34bd7b34c1132c",
        size: 92_361_055,
    },
    File {
        path: "tokenizer.json",
        base: MODEL,
        name: "tokenizer.json",
        sha256: "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34",
        size: 3_497,
    },
    File {
        path: "us_gold.json",
        base: WORDS,
        name: "us_gold.json",
        sha256: "dc414872a49a28ae6c141463d502fd945f3b2fde040484fdc47d00cc4612686f",
        size: 3_000_469,
    },
    File {
        path: "us_silver.json",
        base: WORDS,
        name: "us_silver.json",
        sha256: "de8f67be911bb6c659187b4a65fd966b6a30e56350e0f790d763210b053ac475",
        size: 3_099_517,
    },
    File {
        path: "ort/ort.node.min.mjs",
        base: ORT,
        name: "ort.node.min.mjs",
        sha256: "9bdb8aaab1d0deabe6f38572ad4d6f8b793bad8a5e184f8aa4fcc0d8cace7810",
        size: 29_181,
    },
    File {
        path: "ort/ort-wasm-simd-threaded.mjs",
        base: ORT,
        name: "ort-wasm-simd-threaded.mjs",
        sha256: "30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3",
        size: 24_738,
    },
    File {
        path: "ort/ort-wasm-simd-threaded.wasm",
        base: ORT,
        name: "ort-wasm-simd-threaded.wasm",
        sha256: "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d",
        size: 14_848_852,
    },
];

/// The British word lists, downloaded with the first British voice.
const BRITISH: &[File] = &[
    File {
        path: "gb_gold.json",
        base: WORDS,
        name: "gb_gold.json",
        sha256: "29e62f4b60261c88f7f3c2c7811ca3825978948090b72d2b27d565b729282f71",
        size: 2_838_552,
    },
    File {
        path: "gb_silver.json",
        base: WORDS,
        name: "gb_silver.json",
        sha256: "48131e2d92ccc41655f4543e87e0f938e71463eb5a54be7f0693bb712ebb6bce",
        size: 3_663_898,
    },
];

const COMMON_SHA256: &str = "967acac0c2a22122461e526aeda07305da7289d94f276920d8a6919483f07bfc";
const COMMON_SIZE: u64 = 72_322;
const VOICE_SIZE: u64 = 522_240;

/// A voice of the local engine, measured on the same 20 seconds of English for all of them.
pub struct LocalVoice {
    pub id: &'static str,
    /// The model authors' own (VOICES.md).
    grade: &'static str,
    /// Median pitch in Hz, and how far it moves in semitones.
    hz: u32,
    range: f64,
    /// What to multiply a speed by for it to go at the pace of the default voice.
    pub tempo: f64,
    sha256: &'static str,
}

impl LocalVoice {
    pub fn gender(&self) -> &'static str {
        match self.id.as_bytes()[1] {
            b'f' => "female",
            _ => "male",
        }
    }

    pub fn british(&self) -> bool {
        self.id.starts_with('b')
    }

    /// What can be measured; how it sounds is for a person to say.
    pub fn about(&self) -> String {
        format!(
            "quality {} by its authors, {} Hz, pitch moves {} semitones, raw speed x{}",
            self.grade, self.hz, self.range, self.tempo
        )
    }
}

const fn voice(
    id: &'static str,
    grade: &'static str,
    hz: u32,
    range: f64,
    tempo: f64,
    sha256: &'static str,
) -> LocalVoice {
    LocalVoice {
        id,
        grade,
        hz,
        range,
        tempo,
        sha256,
    }
}

#[rustfmt::skip]
pub const VOICES: &[LocalVoice] = &[
    voice("am_fenrir", "C+", 134, 15.2, 1.0, "c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43"),
    voice("am_puck", "C+", 115, 11.9, 0.97, "fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0"),
    voice("am_michael", "C+", 113, 10.6, 1.06, "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1"),
    voice("am_echo", "D", 103, 14.3, 1.06, "3968b92c3c4cd1c4416dbded36c13eaa388a90d5788d02a13e4d781f5f8cf3c3"),
    voice("am_eric", "D", 158, 13.4, 1.01, "e8b5be17edd1e3636901ce7598baafe2dc8dd8ff707a0c23bf9e461add7e2832"),
    voice("am_liam", "D", 120, 16.0, 1.04, "52403be32fd047c6a44517cb0bcd6b134f2a18baa73e70ef41651e0eab921ade"),
    voice("am_onyx", "D", 86, 10.8, 1.12, "da5d135b424164916d75a68ffb4c2abce3d7d5ccc82dd1ee6cf447ce286145e6"),
    voice("bm_george", "C", 143, 14.1, 1.2, "c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc"),
    voice("bm_fable", "C", 114, 14.5, 1.28, "f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1"),
    voice("bm_lewis", "D+", 90, 12.7, 1.06, "b8f671cef828c30e66fdf0b0756a76bba58f6bb3398cbbf27058642acbcedb97"),
    voice("bm_daniel", "D", 125, 10.9, 1.05, "6b3194bbceffb746733cbc22c8f593dd44e401a71d53895a2dca891bc595a1e8"),
    voice("af_heart", "A", 194, 10.2, 1.05, "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b"),
    voice("af_bella", "A-", 190, 8.3, 1.04, "f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b"),
    voice("af_kore", "C+", 153, 14.2, 1.02, "9be5221b6a941c04b561959b8ff0b06e809444dcc4ab7e75a7b23606f691819e"),
    voice("af_aoede", "C+", 182, 9.7, 0.97, "4a004c33430762e2461eedb2013fad808ef4ab3121f5300f554476caf58d8361"),
    voice("af_sarah", "C+", 188, 11.7, 1.03, "4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a"),
    voice("bf_emma", "B-", 177, 6.6, 1.04, "669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73"),
    voice("bf_isabella", "C", 204, 7.0, 1.05, "3754352c4aaa46d17f27654ab7518d65b62ad6163a0f55a5f4330c2da2c4e94f"),
    voice("bf_lily", "D", 182, 12.2, 1.06, "5e0ee32ebe64a467124976b14e69590746f1c4ce41a12b587a50c862edfea335"),
    voice("bf_alice", "D", 220, 14.9, 1.06, "08afa6ba24da61ea5e8efa139e5aadc938d83f0a6da5a900adaf763ac1da5573"),
];

pub const DEFAULT_VOICE: &str = "am_fenrir";

/// A voice by its id, or by its name without the prefix ("Puck").
pub fn find_voice(wanted: &str) -> Result<&'static LocalVoice, String> {
    let w = wanted.trim().to_ascii_lowercase();
    VOICES
        .iter()
        .find(|v| v.id == w || v.id.split('_').nth(1) == Some(w.as_str()))
        .ok_or_else(|| {
            format!(
                "The local voice has no {wanted:?}. Voices: {}.",
                VOICES.iter().map(|v| v.id).collect::<Vec<_>>().join(", ")
            )
        })
}

pub fn root() -> Result<PathBuf, String> {
    if let Some(p) = std::env::var_os("NYXS_VOICE_ROOT").filter(|p| !p.is_empty()) {
        return Ok(PathBuf::from(p));
    }
    crate::project_paths::home_dir()
        .map(|h| h.join(".nyxs").join("voice-engine"))
        .ok_or_else(|| "Couldn't find the home folder for the voice.".to_string())
}

fn is_there(path: &Path, size: u64) -> bool {
    fs::metadata(path).is_ok_and(|m| m.is_file() && m.len() == size)
}

/// Where a download comes from and what it must be.
struct Download {
    url: String,
    to: PathBuf,
    sha256: &'static str,
    size: u64,
    /// A package to unpack here instead of keeping.
    unpack: Option<PathBuf>,
}

fn missing(dir: &Path, voice: &LocalVoice) -> Vec<Download> {
    let british = if voice.british() { BRITISH } else { &[] };
    let mut out: Vec<Download> = FILES
        .iter()
        .chain(british)
        .filter(|f| !is_there(&dir.join(f.path), f.size))
        .map(|f| Download {
            url: format!("{}/{}", f.base, f.name),
            to: dir.join(f.path),
            sha256: f.sha256,
            size: f.size,
            unpack: None,
        })
        .collect();
    let common = dir.join("node_modules").join("onnxruntime-common");
    if !common.join("package.json").is_file() {
        out.push(Download {
            url: ORT_COMMON.into(),
            to: dir.join("onnxruntime-common.tgz"),
            sha256: COMMON_SHA256,
            size: COMMON_SIZE,
            unpack: Some(common),
        });
    }
    let file = dir.join("voices").join(format!("{}.bin", voice.id));
    if !is_there(&file, VOICE_SIZE) {
        out.push(Download {
            url: format!("{MODEL}/voices/{}.bin", voice.id),
            to: file,
            sha256: voice.sha256,
            size: VOICE_SIZE,
            unpack: None,
        });
    }
    out
}

/// One download at a time: a second caller waits and then finds the files.
fn lock() -> &'static Mutex<()> {
    static L: OnceLock<Mutex<()>> = OnceLock::new();
    L.get_or_init(|| Mutex::new(()))
}

/// The engine's folder with everything `voice` needs, downloading what's missing.
pub fn ensure(
    voice: &LocalVoice,
    cancelled: &AtomicBool,
    report: &dyn Fn(&str, f64),
) -> Result<PathBuf, String> {
    let dir = root()?.join(VERSION);
    let _one = lock().lock().unwrap_or_else(|e| e.into_inner());
    let todo = missing(&dir, voice);
    if todo.is_empty() {
        return Ok(dir);
    }
    let total: u64 = todo.iter().map(|d| d.size).sum();
    let stage = format!("Downloading the voice ({} MB)", (total / 1_000_000).max(1));
    let client = reqwest::blocking::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(20 * 60))
        .build()
        .map_err(|e| format!("Couldn't start the download: {e}"))?;
    let mut before = 0u64;
    for d in &todo {
        download(&client, d, cancelled, &|done| {
            report(&stage, (before + done) as f64 / total as f64)
        })?;
        if let Some(to) = &d.unpack {
            let unpacked = unpack(&d.to, to);
            let _ = fs::remove_file(&d.to);
            unpacked?;
        }
        before += d.size;
    }
    Ok(dir)
}

fn download(
    client: &reqwest::blocking::Client,
    d: &Download,
    cancelled: &AtomicBool,
    progress: &dyn Fn(u64),
) -> Result<(), String> {
    let name =
        d.to.file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
    let offline = |e: &dyn std::fmt::Display| {
        format!("Couldn't download the local voice ({name}): {e}. Check the internet connection and try again: it's only needed the first time.")
    };
    if let Some(parent) = d.to.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Couldn't create {}: {e}", parent.display()))?;
    }
    let mut res = client
        .get(&d.url)
        .header("User-Agent", "Nyxs")
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|e| offline(&e.without_url()))?;
    let partial = d.to.with_extension("partial");
    let result = (|| {
        let mut out = fs::File::create(&partial)
            .map_err(|e| format!("Couldn't write {}: {e}", partial.display()))?;
        let mut hash = Sha256::new();
        let mut buf = vec![0u8; 256 * 1024];
        let mut done = 0u64;
        loop {
            if cancelled.load(Ordering::SeqCst) {
                return Err("Cancelled.".to_string());
            }
            let n = res.read(&mut buf).map_err(|e| offline(&e))?;
            if n == 0 {
                break;
            }
            done += n as u64;
            if done > d.size {
                break;
            }
            hash.update(&buf[..n]);
            out.write_all(&buf[..n])
                .map_err(|e| format!("Couldn't write {}: {e}", partial.display()))?;
            progress(done);
        }
        let got: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if done != d.size || got != d.sha256 {
            return Err(format!(
                "The local voice's {name} isn't the file Nyxs expects, so it wasn't used. Try again."
            ));
        }
        Ok(())
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(&partial);
        return Err(e);
    }
    fs::rename(&partial, &d.to).map_err(|e| format!("Couldn't write {}: {e}", d.to.display()))
}

/// Unpacks an npm package into `to`, whole or not at all.
fn unpack(tgz: &Path, to: &Path) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("Couldn't unpack {}: {e}", tgz.display());
    let staged = to.with_extension("partial");
    let _ = fs::remove_dir_all(&staged);
    fs::create_dir_all(&staged).map_err(fail)?;
    let file = fs::File::open(tgz).map_err(fail)?;
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(file));
    for entry in tar.entries().map_err(fail)? {
        let mut entry = entry.map_err(fail)?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let path = entry.path().map_err(fail)?.into_owned();
        let Ok(rel) = path.strip_prefix("package") else {
            continue;
        };
        if rel
            .components()
            .any(|c| !matches!(c, std::path::Component::Normal(_)))
        {
            continue;
        }
        let target = staged.join(rel);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(fail)?;
        }
        entry.unpack(&target).map_err(fail)?;
    }
    let _ = fs::remove_dir_all(to);
    fs::rename(&staged, to).map_err(fail)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_a_voice_by_id_or_name() {
        assert_eq!(find_voice("am_fenrir").unwrap().id, "am_fenrir");
        assert_eq!(find_voice(" Puck ").unwrap().id, "am_puck");
        assert!(find_voice("Rick").err().unwrap().contains("am_puck"));
        assert!(VOICES.iter().any(|v| v.id == DEFAULT_VOICE));
    }

    #[test]
    fn asks_only_for_what_is_missing() {
        let dir = std::env::temp_dir().join(format!("nyxs-voice-missing-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let v = find_voice("am_puck").unwrap();
        assert_eq!(missing(&dir, v).len(), FILES.len() + 2);
        fs::create_dir_all(dir.join("voices")).unwrap();
        let file = fs::File::create(dir.join("voices").join("am_puck.bin")).unwrap();
        file.set_len(VOICE_SIZE).unwrap();
        assert_eq!(missing(&dir, v).len(), FILES.len() + 1);
        // Another voice only needs its own file, and a British one its word lists.
        assert_eq!(
            missing(&dir, find_voice("george").unwrap()).len(),
            FILES.len() + 4
        );
        assert_eq!(
            missing(&dir, find_voice("heart").unwrap()).len(),
            FILES.len() + 2
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn every_hash_is_a_sha256() {
        let all = FILES
            .iter()
            .map(|f| f.sha256)
            .chain(BRITISH.iter().map(|f| f.sha256))
            .chain(VOICES.iter().map(|v| v.sha256))
            .chain([COMMON_SHA256]);
        for h in all {
            assert!(h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()));
        }
    }
}
