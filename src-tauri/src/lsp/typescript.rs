//! Which server a project's TypeScript needs. Up to version 6, typescript-language-server runs the
//! project's own `tsserver.js`; version 7 is a native program without it, which is a language
//! server itself (`tsc --lsp`).

use serde_json::Value;

use crate::agent::vfs;

/// The first version that is its own language server.
const NATIVE_SINCE: u64 = 7;

/// The languages TypeScript's servers are for.
pub fn speaks(language: &str) -> bool {
    matches!(language, "typescript" | "javascript")
}

/// Node's arguments to start the server of the TypeScript whose `bin/tsc` is `entry`.
pub fn args(entry: String) -> Vec<String> {
    vec![entry, "--lsp".into(), "--stdio".into()]
}

/// The `bin/tsc` of the TypeScript 7 (or later) that `workspace` uses, looked for as Node does:
/// in its `node_modules`, then in those of the folders above (a monorepo's root). `None` when the
/// closest TypeScript is an earlier one, or there is none. For a local folder or an `ssh://` one.
pub fn native_entry(workspace: &str) -> Option<String> {
    let mut dir = (!workspace.is_empty()).then(|| workspace.to_string());
    while let Some(d) = dir {
        let modules = vfs::join(&d, "node_modules");
        let typescript = vfs::join(&modules, "typescript");
        if vfs::is_file(&vfs::join(&typescript, "lib/tsserver.js")) {
            return None;
        }
        // A project that keeps version 6 for its tools has 7 under this name instead, as
        // TypeScript's own guide says.
        for package in [typescript, vfs::join(&modules, "@typescript/native")] {
            let entry = vfs::join(&package, "bin/tsc");
            if major(&package).is_some_and(|v| v >= NATIVE_SINCE) && vfs::is_file(&entry) {
                return Some(entry);
            }
        }
        dir = vfs::parent(&d).filter(|up| *up != d);
    }
    None
}

/// The major version of the package in `dir`.
fn major(dir: &str) -> Option<u64> {
    let json = vfs::read_to_string(&vfs::join(dir, "package.json")).ok()?;
    let package: Value = serde_json::from_str(&json).ok()?;
    package["version"].as_str()?.split('.').next()?.parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::{Path, PathBuf};

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nyxs-lsp-ts-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn install(root: &Path, name: &str, version: &str, files: &[&str]) {
        let dir = root.join("node_modules").join(name);
        for f in files {
            let file = dir.join(f);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, "").unwrap();
        }
        fs::write(
            dir.join("package.json"),
            format!(r#"{{"version":"{version}"}}"#),
        )
        .unwrap();
    }

    fn found(workspace: &Path) -> Option<PathBuf> {
        native_entry(&workspace.to_string_lossy()).map(PathBuf::from)
    }

    #[test]
    fn version_7_is_its_own_server_and_version_6_isnt() {
        let root = temp_dir("versions");
        let seven = root.join("seven");
        install(&seven, "typescript", "7.0.2", &["bin/tsc"]);
        let six = root.join("six");
        install(&six, "typescript", "6.0.3", &["bin/tsc", "lib/tsserver.js"]);
        let both = root.join("both");
        install(&both, "typescript", "6.0.2", &["bin/tsc6"]);
        install(&both, "@typescript/native", "7.1.0", &["bin/tsc"]);
        let none = root.join("none");
        fs::create_dir_all(&none).unwrap();
        let got = [&seven, &six, &both, &none].map(|d| found(d));
        let _ = fs::remove_dir_all(&root);
        let tsc = |d: &Path, name: &str| Some(d.join("node_modules").join(name).join("bin/tsc"));
        assert_eq!(
            got,
            [
                tsc(&seven, "typescript"),
                None,
                tsc(&both, "@typescript/native"),
                None
            ]
        );
    }

    #[test]
    fn a_package_of_a_monorepo_uses_the_closest_one() {
        let root = temp_dir("monorepo");
        install(&root, "typescript", "7.0.2", &["bin/tsc"]);
        let app = root.join("packages").join("app");
        fs::create_dir_all(&app).unwrap();
        let old = root.join("packages").join("old");
        install(&old, "typescript", "5.9.3", &["bin/tsc", "lib/tsserver.js"]);
        let got = (found(&app), found(&old));
        let _ = fs::remove_dir_all(&root);
        let entry = root.join("node_modules").join("typescript").join("bin/tsc");
        assert_eq!(got, (Some(entry), None));
    }

    #[test]
    fn only_typescript_and_javascript_use_it() {
        assert!(speaks("typescript") && speaks("javascript"));
        assert!(!speaks("python"));
    }
}
