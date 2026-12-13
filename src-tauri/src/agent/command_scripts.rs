//! What a command runs that isn't written in it: the scripts it starts. `./deploy.sh` or
//! `npm run deploy` says nothing of the commands inside, so a rule against one of them is also
//! compared with what those files hold.
//!
//! Shell scripts and package.json's are read as command lines. Of a program's source (Python,
//! Node…) only the text given to a call that starts processes counts: a word in a comment or a
//! message is no command.

use std::sync::LazyLock;

use regex::Regex;

use super::command_safety::{command_name, words_run};
use super::vfs;

/// Longer files aren't what someone writes to run a few commands.
const MAX_SCRIPT: u64 = 512 * 1024;

const SHELL_FILES: &[&str] = &[".sh", ".bash", ".zsh", ".ps1", ".bat", ".cmd"];
const SHELLS: &[&str] = &[
    "bash", "sh", "zsh", "dash", "ksh", "ash", "fish", "source", ".",
];
const INTERPRETERS: &[&str] = &[
    "python", "python3", "py", "node", "deno", "bun", "tsx", "ts-node", "ruby", "perl", "php",
];
const PACKAGE_MANAGERS: &[&str] = &["npm", "pnpm", "yarn", "bun"];

/// A script a command runs: its name, for who is told about it, and the command lines in it.
#[derive(Debug, PartialEq)]
pub(super) struct Script {
    pub name: String,
    pub commands: String,
}

/// The scripts started by a command's segments, run in order from `cwd`.
pub(super) fn scripts_of(segments: &[String], cwd: &str) -> Vec<Script> {
    // `cd tools && ./x.sh`: a later path may be relative to that folder.
    let mut folders = vec![cwd.to_string()];
    let mut out: Vec<Script> = Vec::new();
    for segment in segments {
        let words = words_run(segment);
        let Some(first) = words.first() else { continue };
        let name = command_name(first);
        if matches!(name.as_str(), "cd" | "pushd" | "set-location") {
            if let Some(dir) = words[1..]
                .iter()
                .find(|w| !w.starts_with('-') && !w.eq_ignore_ascii_case("/d"))
            {
                let base = folders.last().cloned().unwrap_or_default();
                folders.push(resolve(&base, dir));
            }
            continue;
        }
        for folder in &folders {
            let found =
                package_script(&name, &words, folder).or_else(|| file(&name, &words, folder));
            if let Some(script) = found.filter(|s| !out.contains(s)) {
                out.push(script);
            }
        }
    }
    out
}

fn resolve(base: &str, path: &str) -> String {
    let path = path.replace('\\', "/");
    let absolute = path.starts_with('/') || path.as_bytes().get(1) == Some(&b':');
    if absolute && !crate::remote::is_remote(base) {
        return path;
    }
    vfs::join(base, path.strip_prefix("./").unwrap_or(&path))
}

fn read(path: &str) -> Option<String> {
    let meta = vfs::metadata(path).ok()?;
    if !meta.is_file || meta.len > MAX_SCRIPT {
        return None;
    }
    vfs::read_to_string(path).ok()
}

fn is_shell_file(path: &str) -> bool {
    let path = path.to_lowercase();
    SHELL_FILES.iter().any(|ext| path.ends_with(ext))
}

/// The file a command runs: `bash x.sh`, `./x.sh`, `python x.py`, `powershell -File x.ps1`.
fn file(name: &str, words: &[String], folder: &str) -> Option<Script> {
    if INTERPRETERS.contains(&name) {
        let code = words[1..]
            .iter()
            .position(|w| matches!(w.as_str(), "-e" | "-c" | "-p" | "-r" | "--eval" | "--print"));
        if let Some(code) = code.and_then(|at| words.get(at + 2)) {
            return Some(Script {
                name: format!("the code given to {name}"),
                commands: started_by(code),
            });
        }
    }
    let mut arguments = words[1..].iter().filter(|w| !w.starts_with('-'));
    let first = &words[0];
    let (path, shell) = if is_shell_file(first) {
        (first, true)
    } else if matches!(name, "powershell" | "pwsh") {
        (words[1..].iter().find(|w| is_shell_file(w))?, true)
    } else if SHELLS.contains(&name) {
        (arguments.next()?, true)
    } else if INTERPRETERS.contains(&name) {
        (arguments.find(|w| *w != "run")?, false)
    } else if first.contains('/') {
        // A script run by its path says in its first line what runs it.
        (first, true)
    } else {
        return None;
    };
    let text = read(&resolve(folder, path))?;
    let shell = match text.lines().next().filter(|l| l.starts_with("#!")) {
        Some(line) => SHELLS.iter().any(|s| line.trim_end().ends_with(s)),
        None => shell && (is_shell_file(path) || SHELLS.contains(&name)),
    };
    Some(Script {
        name: path.clone(),
        commands: if shell {
            without_comments(&text)
        } else {
            started_by(&text)
        },
    })
}

/// `npm run x`, `yarn x`, `npm test`: the line package.json has for it, and the ones npm runs
/// before and after.
fn package_script(manager: &str, words: &[String], folder: &str) -> Option<Script> {
    if !PACKAGE_MANAGERS.contains(&manager) {
        return None;
    }
    let mut arguments = words[1..].iter().filter(|w| !w.starts_with('-'));
    let mut script = arguments.next()?;
    if matches!(script.as_str(), "run" | "run-script") {
        script = arguments.next()?;
    }
    let package = read(&vfs::join(folder, "package.json"))?;
    let package: serde_json::Value = serde_json::from_str(&package).ok()?;
    let lines: Vec<&str> = ["pre", "", "post"]
        .iter()
        .filter_map(|when| package["scripts"][format!("{when}{script}")].as_str())
        .collect();
    (!lines.is_empty()).then(|| Script {
        name: format!("package.json \"{script}\""),
        commands: lines.join("\n"),
    })
}

/// A shell script without its comment lines, and with the lines it breaks in two joined.
fn without_comments(text: &str) -> String {
    text.replace("\\\r\n", " ")
        .replace("\\\n", " ")
        .lines()
        .filter(|line| {
            let line = line.trim_start();
            !(line.starts_with('#')
                || line.starts_with("::")
                || line
                    .get(..4)
                    .is_some_and(|w| w.eq_ignore_ascii_case("rem ")))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

static STARTS_PROCESS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"(?:\b(?i:spawn|exec|execfile|fork|system|popen|run|call|check_output|check_call|shell_exec|passthru)\w*\s*\(|\$)\s*\[?\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`([^`]*)`)((?:\s*,\s*\[?\s*(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'))*)"#,
    )
    .expect("a valid pattern")
});
static TEXT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#""((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'"#).expect("a valid pattern")
});

/// The command lines a program's source starts: `subprocess.run(["curl", url])`,
/// `execSync("curl x")`, `` $`curl x` ``. One a line.
fn started_by(source: &str) -> String {
    let text = |m: &regex::Captures, groups: std::ops::RangeInclusive<usize>| {
        groups
            .filter_map(|i| m.get(i))
            .map(|g| g.as_str().to_string())
            .next()
            .unwrap_or_default()
    };
    STARTS_PROCESS
        .captures_iter(source)
        .map(|call| {
            let mut line = text(&call, 1..=3);
            for argument in TEXT.captures_iter(call.get(4).map_or("", |g| g.as_str())) {
                line.push(' ');
                line.push_str(&text(&argument, 1..=2));
            }
            line
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_processes_a_program_starts_and_no_other_text() {
        let python = "# curl is nice\nprint('curl x')\nsubprocess.run([\"curl\", \"-s\", url])\nos.system('git push origin')\n";
        assert_eq!(started_by(python), "curl -s\ngit push origin");
        let node = "const s = \"curl\";\nexecSync(\"curl x\"); spawn('git', ['push', 'origin']);\nawait $`curl y`;";
        assert_eq!(started_by(node), "curl x\ngit push origin\ncurl y");
    }

    #[test]
    fn a_shell_script_is_its_lines_without_comments() {
        let script = "#!/bin/sh\n# curl x\necho a \\\n  b\nREM curl\n:: curl\ncurl y\n";
        assert_eq!(without_comments(script), "echo a    b\ncurl y");
    }
}
