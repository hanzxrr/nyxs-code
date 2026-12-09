fn main() {
    // A dependency imports `TaskDialogIndirect`, which only Common Controls v6 has. The app's
    // manifest (tauri_build, added to the binary only) asks for v6, but the test binary has
    // none, so on Windows it didn't start (STATUS_ENTRYPOINT_NOT_FOUND). Loading comctl32 on
    // first use instead of at start-up lets the tests run; the app still gets v6 through its
    // manifest when a dialog needs it.
    let msvc = std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") && msvc {
        println!("cargo:rustc-link-arg=/DELAYLOAD:comctl32.dll");
        println!("cargo:rustc-link-lib=delayimp");
    }
    shipped_video_template();
    tauri_build::build()
}

/// Lists the video template's files as this build ships them (`video/runtime.rs` reads the list). An update
/// installs over the old app and leaves the files a version removed: the runtime then copied them too, and a
/// deleted kit file (kit3d/Character.tsx, 0.8.87) stayed in every user's engine and broke its type check.
fn shipped_video_template() {
    use std::path::Path;
    fn walk(base: &Path, dir: &Path, out: &mut Vec<String>) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for e in entries.flatten() {
            let name = e.file_name();
            // The same folders `video/runtime.rs` skips.
            if ["node_modules", ".git", "out", ".cache"]
                .iter()
                .any(|s| name == *s)
            {
                continue;
            }
            let p = e.path();
            if p.is_dir() {
                walk(base, &p, out);
            } else if let Ok(rel) = p.strip_prefix(base) {
                out.push(rel.to_string_lossy().replace('\\', "/"));
            }
        }
    }
    let root = Path::new("resources/video-template");
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=resources/video-template");
    let mut files = Vec::new();
    walk(root, root, &mut files);
    files.sort();
    let list: String = files.iter().map(|f| format!("    {f:?},\n")).collect();
    let code = format!("/// The video template's files in this build, sorted (build.rs).\npub(crate) const SHIPPED_TEMPLATE_FILES: &[&str] = &[\n{list}];\n");
    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"))
        .join("video_template_files.rs");
    std::fs::write(out, code).expect("write the video template's file list");
}
