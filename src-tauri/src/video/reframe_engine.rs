//! The face detector behind the 9:16 reframe: YuNet (MIT, Shiqi Yu; 232,589 bytes) run by the
//! ONNX Runtime WebAssembly build. Nothing is installed with the app: the model is downloaded once
//! into `~/.nyxs/reframe/<version>/` and checked against its SHA-256. Onnx Runtime is not
//! downloaded again when the local voice already has it: that same copy is used.

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use sha2::{Digest, Sha256};

/// Bump it when a file below changes: it's the folder's name.
pub const VERSION: &str = "yunet-2023mar-1";

const MODEL: &str = "https://github.com/opencv/opencv_zoo/raw/f12e12798e8314f7c074a6656816c048dcc95b7a/models/face_detection_yunet/face_detection_yunet_2023mar.onnx";
const MODEL_NAME: &str = "face_detection_yunet_2023mar.onnx";
const MODEL_SHA256: &str = "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4";
const MODEL_SIZE: u64 = 232_589;

const ORT: &str = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist";
/// `ort.node.min.mjs` imports this package; the voice unpacks it beside the engine for the same reason.
const ORT_COMMON: &str =
    "https://registry.npmjs.org/onnxruntime-common/-/onnxruntime-common-1.31.1.tgz";
const ORT_COMMON_SHA256: &str = "967acac0c2a22122461e526aeda07305da7289d94f276920d8a6919483f07bfc";
const ORT_COMMON_SIZE: u64 = 72_322;

/// Onnx Runtime's Node build, as the local voice downloads it (`voice_engine.rs`).
const ORT_FILES: &[(&str, &str, u64)] = &[
    (
        "ort.node.min.mjs",
        "9bdb8aaab1d0deabe6f38572ad4d6f8b793bad8a5e184f8aa4fcc0d8cace7810",
        29_181,
    ),
    (
        "ort-wasm-simd-threaded.mjs",
        "30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3",
        24_738,
    ),
    (
        "ort-wasm-simd-threaded.wasm",
        "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d",
        14_848_852,
    ),
];

/// The model here and the Onnx Runtime files, wherever they are.
pub struct Paths {
    pub model: PathBuf,
    pub ort: PathBuf,
}

pub fn root() -> Result<PathBuf, String> {
    if let Some(p) = std::env::var_os("NYXS_REFRAME_ROOT").filter(|p| !p.is_empty()) {
        return Ok(PathBuf::from(p));
    }
    crate::project_paths::home_dir()
        .map(|h| h.join(".nyxs").join("reframe"))
        .ok_or_else(|| "Couldn't find the home folder for the face detector.".to_string())
}

fn is_there(path: &Path, size: u64) -> bool {
    fs::metadata(path).is_ok_and(|m| m.is_file() && m.len() == size)
}

/// The Onnx Runtime copy the local voice already downloaded, if there is one: the same version
/// and files, so nothing is fetched twice.
fn reused_ort() -> Option<PathBuf> {
    let voice = crate::project_paths::home_dir()?
        .join(".nyxs")
        .join("voice-engine");
    for entry in fs::read_dir(voice).ok()? {
        let ort = entry.ok()?.path().join("ort");
        if ORT_FILES
            .iter()
            .all(|(name, _, size)| is_there(&ort.join(name), *size))
        {
            return Some(ort);
        }
    }
    None
}

/// One file to fetch, and a package to unpack beside it instead of keeping.
struct Fetch {
    url: String,
    to: PathBuf,
    sha256: &'static str,
    size: u64,
    unpack: Option<PathBuf>,
}

fn missing_ort(dir: &Path) -> Vec<Fetch> {
    let mut out: Vec<Fetch> = ORT_FILES
        .iter()
        .filter(|(name, _, size)| !is_there(&dir.join(name), *size))
        .map(|(name, sha, size)| Fetch {
            url: format!("{ORT}/{name}"),
            to: dir.join(name),
            sha256: sha,
            size: *size,
            unpack: None,
        })
        .collect();
    let common = dir
        .parent()
        .unwrap_or(dir)
        .join("node_modules")
        .join("onnxruntime-common");
    if !common.join("package.json").is_file() {
        out.push(Fetch {
            url: ORT_COMMON.into(),
            to: dir.parent().unwrap_or(dir).join("onnxruntime-common.tgz"),
            sha256: ORT_COMMON_SHA256,
            size: ORT_COMMON_SIZE,
            unpack: Some(common),
        });
    }
    out
}

/// One download at a time: a second caller waits and then finds the files.
fn lock() -> &'static Mutex<()> {
    static L: OnceLock<Mutex<()>> = OnceLock::new();
    L.get_or_init(|| Mutex::new(()))
}

/// The model, downloaded the first time, and an Onnx Runtime copy to run it with.
pub fn ensure(cancelled: &AtomicBool, report: &dyn Fn(&str, f64)) -> Result<Paths, String> {
    let dir = root()?.join(VERSION);
    let _one = lock().lock().unwrap_or_else(|e| e.into_inner());
    let model = dir.join(MODEL_NAME);
    let reused = reused_ort();
    let ort = reused.clone().unwrap_or_else(|| dir.join("ort"));
    let mut downloads: Vec<Fetch> = Vec::new();
    if !is_there(&model, MODEL_SIZE) {
        downloads.push(Fetch {
            url: MODEL.into(),
            to: model.clone(),
            sha256: MODEL_SHA256,
            size: MODEL_SIZE,
            unpack: None,
        });
    }
    if reused.is_none() {
        downloads.extend(missing_ort(&ort));
    }
    if downloads.is_empty() {
        return Ok(Paths { model, ort });
    }
    let total: u64 = downloads.iter().map(|d| d.size).sum();
    let stage = format!(
        "Downloading the face detector ({} MB)",
        (total / 1_000_000).max(1)
    );
    let client = reqwest::blocking::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(20 * 60))
        .build()
        .map_err(|e| format!("Couldn't start the download: {e}"))?;
    let mut before = 0u64;
    for d in &downloads {
        download(
            &client,
            &d.url,
            &d.to,
            d.sha256,
            d.size,
            cancelled,
            &|done| report(&stage, (before + done) as f64 / total as f64),
        )?;
        if let Some(to) = &d.unpack {
            let unpacked = unpack(&d.to, to);
            let _ = fs::remove_file(&d.to);
            unpacked?;
        }
        before += d.size;
    }
    Ok(Paths { model, ort })
}

/// The npm package's tarball into its folder: `package/...` becomes `to/...`.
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

fn download(
    client: &reqwest::blocking::Client,
    url: &str,
    to: &Path,
    sha256: &str,
    size: u64,
    cancelled: &AtomicBool,
    progress: &dyn Fn(u64),
) -> Result<(), String> {
    let name = to
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let offline = |e: &dyn std::fmt::Display| {
        format!("Couldn't download the face detector ({name}): {e}. Check the internet connection and try again: it's only needed the first time.")
    };
    let mut res = client.get(url).send().map_err(|e| offline(&e))?;
    if !res.status().is_success() {
        return Err(offline(&format!("HTTP {}", res.status())));
    }
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Couldn't create {}: {e}", parent.display()))?;
    }
    let part = to.with_extension("part");
    let mut file =
        fs::File::create(&part).map_err(|e| format!("Couldn't create {}: {e}", part.display()))?;
    let mut hasher = Sha256::new();
    let mut done = 0u64;
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        if cancelled.load(Ordering::SeqCst) {
            let _ = fs::remove_file(&part);
            return Err("Cancelled.".into());
        }
        let n = res.read(&mut buf).map_err(|e| offline(&e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        file.write_all(&buf[..n])
            .map_err(|e| format!("Couldn't write {name}: {e}"))?;
        done += n as u64;
        progress(done.min(size));
    }
    file.flush().ok();
    drop(file);
    let got = format!("{:x}", hasher.finalize());
    if done != size || got != sha256 {
        let _ = fs::remove_file(&part);
        return Err(format!(
            "The face detector downloaded is not the expected one ({done} bytes, sha256 {got}). Check the internet connection and try again."
        ));
    }
    fs::rename(&part, to).map_err(|e| format!("Couldn't keep {name}: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_looks_for_the_voice_copy_of_onnx_runtime_first() {
        // No voice was ever downloaded under this root: it has its own copy to fetch.
        let root = std::env::temp_dir().join(format!("nyxs-reframe-ort-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let dir = root.join("v").join("ort");
        // The three Onnx Runtime files, and the package its Node build imports.
        assert_eq!(missing_ort(&dir).len(), ORT_FILES.len() + 1);
        fs::create_dir_all(&dir).unwrap();
        for (name, _, size) in ORT_FILES {
            fs::write(dir.join(name), vec![0u8; *size as usize]).unwrap();
        }
        let common = root
            .join("v")
            .join("node_modules")
            .join("onnxruntime-common");
        fs::create_dir_all(&common).unwrap();
        fs::write(common.join("package.json"), b"{}").unwrap();
        assert!(missing_ort(&dir).is_empty());
        let _ = fs::remove_dir_all(&root);
    }
}
