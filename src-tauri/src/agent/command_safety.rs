//! What a shell command can do, judged before the agent runs it: whether it destroys something,
//! runs code or reaches the network, or only reads.
//!
//! The same judgement as `src/lib/bashSafety.ts`, which the interface asks by. Both are held to
//! one list of cases (`src/lib/__tests__/fixtures/commandSafety.json`): change one and its twin's
//! test fails until it follows.

use std::sync::LazyLock;

use regex::Regex;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Risk {
    Safe,
    /// Runs code, uses the network or leaves the project.
    Dangerous,
    /// Deletes, overwrites or can't be undone.
    Destructive,
}

impl Risk {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Risk::Safe => "safe",
            Risk::Dangerous => "dangerous",
            Risk::Destructive => "destructive",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Judgement {
    pub risk: Risk,
    pub reason: Option<String>,
}

const DANGEROUS_BASES: &[&str] = &[
    "python",
    "python3",
    "node",
    "deno",
    "tsx",
    "ts-node",
    "ruby",
    "perl",
    "php",
    "lua",
    "rscript",
    "npx",
    "bunx",
    "pnpx",
    "bash",
    "sh",
    "zsh",
    "fish",
    "pwsh",
    "powershell",
    "cmd",
    "ssh",
    "scp",
    "telnet",
    "nc",
    "ncat",
    "eval",
    "exec",
    "source",
    ".",
    "sudo",
    "doas",
    "runas",
    "curl",
    "wget",
    "iwr",
    "invoke-webrequest",
    "invoke-expression",
    "iex",
    "start-process",
    "saps",
    "invoke-command",
    "icm",
    "git",
    "kubectl",
    "helm",
    "aws",
    "gcloud",
    "az",
    "docker",
    "rm",
    "del",
    "erase",
    "format",
];

/// Word limits are ASCII ones (`(?-u:\b)`), as JavaScript's are.
const DESTRUCTIVE_PATTERNS: &[(&str, &str)] = &[
    (
        r"(?i)(?-u:\b)rm(?-u:\b)[^|;&\n]*\s-{1,2}[a-z-]*r",
        "recursive delete (rm -r)",
    ),
    (
        r"(?i)(?-u:\b)rm(?-u:\b)[^|;&\n]*--recursive",
        "recursive delete (rm --recursive)",
    ),
    (
        r"(?i)(?-u:\b)rm(?-u:\b)[^|;&\n]*\s-{1,2}[a-z-]*f[a-z-]*\s+[~*/]",
        "forced delete of home/root/glob (rm -f ~ | / | *)",
    ),
    (
        r"(?i)(?-u:\b)(remove-item|ri|rmdir|rd)(?-u:\b)[^|;&\n]*-(recurse|force|fo|r|f)(?-u:\b)",
        "recursive/forced delete (Remove-Item)",
    ),
    (
        r"(?i)(?-u:\b)(del|erase)(?-u:\b)[^|;&\n]*/(s|q|f)(?-u:\b)",
        "forced delete (del /s /q /f)",
    ),
    (
        r"(?i)(?-u:\b)rmdir(?-u:\b)[^|;&\n]*/s(?-u:\b)",
        "recursive rmdir (/s)",
    ),
    (
        r"(?i)(?-u:\b)(shred|wipefs|sgdisk|blkdiscard)(?-u:\b)",
        "secure-erase / wipe utility",
    ),
    (
        r"(?i)(?-u:\b)truncate(?-u:\b)[^|;&\n]*\s-s\s*0(?-u:\b)",
        "truncate file to zero bytes",
    ),
    (
        r"(?im)(^|[;&|\r\n(]|(?-u:\b)(sudo|doas|runas)\s+|(?-u:\b)cmd(\.exe)?\s+/[ck]\s+)\s*(format(\.com|\.exe)?\s+[a-z]:|mkfs(\.(?-u:\w)+)?(\s|$))",
        "filesystem format",
    ),
    (
        r"(?i)(?-u:\b)(format-volume|clear-disk|initialize-disk)(?-u:\b)",
        "disk/volume wipe",
    ),
    (
        r"(?i)(?-u:\b)clear-content(?-u:\b)",
        "empties a file (Clear-Content)",
    ),
    (
        r"(?i)(?-u:\b)dd(?-u:\b)[^|;&\n]*(?-u:\b)(if|of)=",
        "raw disk write (dd)",
    ),
    (
        r"(?i)>\s*/dev/(sd|nvme|disk|hd)",
        "write to raw disk device",
    ),
    (
        r"(?i)(?-u:\b)git\s+reset\s+--hard",
        "git reset --hard (discards changes)",
    ),
    (
        r"(?i)(?-u:\b)git\s+clean\s+-[a-z]*f",
        "git clean -f (deletes untracked files)",
    ),
    (
        r"(?i)(?-u:\b)git\s+push(?-u:\b)[^|;&\n]*(--force|\s-f(?-u:\b))",
        "git push --force (rewrites remote history)",
    ),
    (
        r"(?i)(?-u:\b)terraform\s+destroy",
        "terraform destroy (tears down infrastructure)",
    ),
    (
        r"(?i)(?-u:\b)kubectl\s+delete",
        "kubectl delete (removes cluster resources)",
    ),
    (
        r"(?i)(?-u:\b)docker\s+(system\s+prune|volume\s+rm|rmi)(?-u:\b)",
        "docker prune/remove (deletes images/volumes)",
    ),
    (
        r"(?i)(?-u:\b)(drop\s+(table|database|schema)|truncate\s+table)(?-u:\b)",
        "destructive SQL (DROP/TRUNCATE)",
    ),
    (
        r"(?i)(?-u:\b)(shutdown|reboot|halt|poweroff|stop-computer|restart-computer)(?-u:\b)",
        "system power state change",
    ),
    (
        r"(?i)(?-u:\b)reg\s+delete(?-u:\b)",
        "registry delete (reg delete)",
    ),
    (
        r"(?i)(?-u:\b)remove-item(?-u:\b)[^|;&\n]*(?-u:\b)hk(lm|cu|cr|u):",
        "registry delete (Remove-Item HKLM:/HKCU:)",
    ),
    (r":\s*\(\s*\)\s*\{[^}]*\|[^}]*&\s*\}", "fork bomb"),
    (
        r"(?i)(?-u:\b)chmod\s+-[a-z]*r[a-z]*\s+[0-9]{3,4}\s+/(\s|$)",
        "recursive chmod on /",
    ),
    (
        r"(?i)(?-u:\b)chmod\s+-[a-z]*r[a-z]*\s+(777|000)(?-u:\b)",
        "recursive blanket chmod (777/000)",
    ),
];

static DESTRUCTIVE: LazyLock<Vec<(Regex, &'static str)>> = LazyLock::new(|| {
    DESTRUCTIVE_PATTERNS
        .iter()
        .map(|(re, reason)| (compile(re), *reason))
        .collect()
});

/// The patterns are this file's own and its tests compile every one.
fn compile(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

macro_rules! pattern {
    ($name:ident, $re:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| compile($re));
    };
}

pattern!(ASSIGNMENT, r"^[A-Za-z_][A-Za-z0-9_]*=");
pattern!(SUBSHELL, r"\$\(([^()]*)\)|`([^`]*)`");
pattern!(SHELL_FLAG, r"(?i)^-[a-z]*c[a-z]*$");
pattern!(MKFS, r"^mkfs(\.(?-u:\w)+)?$");
pattern!(DRIVE, r"(?i)^[a-z]:\\?$");
pattern!(IN_PLACE, r"\s-i(?-u:\b)");
pattern!(AWK_IN_PLACE, r"(?i)(?-u:\b)inplace(?-u:\b)");
pattern!(
    MASS_EDIT,
    r#"(?-u:\b)d\s*['"]?\s*$|-i[^\s]*\s+[^\n\r\x{2028}\x{2029}]*\*|s/[^/]*/[^/]*/g"#
);
pattern!(DOTDOT, r#"(?:^|[\s"'=(/])\.\.(?:/|\\|$|\s)"#);
pattern!(
    HOME,
    r"(?:^|\s)~/|(?i:\$HOME(?-u:\b)|\$\{HOME\}|%USERPROFILE%)"
);
pattern!(REDIRECT, r#"(>>?)\s*((?:[A-Za-z]:)?/?[^\s"';|&]+)"#);
pattern!(READ_ONLY_SPLIT, r"&&|\|\||\||;");
pattern!(
    UNSAFE_FLAG,
    r"^-(o|O|-output|-pre|-exec|-ext-diff|-textconv)(=|$)"
);

/// Commands that run the command after them, with their own flags that take a value.
fn wrapper_flags(name: &str) -> Option<&'static [&'static str]> {
    Some(match name {
        "sudo" => &[
            "-u",
            "-g",
            "-C",
            "-D",
            "-h",
            "-p",
            "-r",
            "-t",
            "-U",
            "-T",
            "--user",
            "--group",
            "--chdir",
            "--host",
            "--prompt",
            "--role",
            "--type",
            "--other-user",
            "--close-from",
            "--command-timeout",
        ],
        "doas" => &["-u", "-C"],
        "env" => &["-u", "-C", "--unset", "--chdir"],
        "time" => &["-f", "-o", "--format", "--output"],
        "nice" => &["-n", "--adjustment"],
        "ionice" => &["-c", "-n", "--class", "--classdata"],
        "timeout" => &["-s", "-k", "--signal", "--kill-after"],
        "stdbuf" => &["-i", "-o", "-e"],
        "xargs" => &[
            "-a",
            "-d",
            "-E",
            "-I",
            "-L",
            "-n",
            "-P",
            "-s",
            "--arg-file",
            "--delimiter",
            "--max-args",
            "--max-lines",
            "--max-procs",
        ],
        "wsl" => &["-d", "-u", "--distribution", "--user", "--cd"],
        "watch" => &["-n", "--interval"],
        "runas" | "nohup" | "command" | "builtin" | "setsid" | "busybox" => &[],
        _ => return None,
    })
}

const PRIVILEGE_WRAPPERS: &[&str] = &["sudo", "doas", "runas"];
const SHELLS: &[&str] = &["bash", "sh", "zsh", "fish", "dash", "ksh", "ash"];
const MAX_SHELL_DEPTH: usize = 3;

const SYSTEM_PATHS: &[&str] = &[
    "/etc/", "/usr/", "/var/", "/boot/", "/sys/", "/proc/", "/dev/", "/sbin/", "/bin/", "/lib/",
    "/lib64/", "/opt/", "/root/",
];

/// What writes files or changes the computer, for a command that names a system path.
const CHANGING_COMMANDS: &[&str] = &[
    "cp",
    "mv",
    "rm",
    "mkdir",
    "rmdir",
    "touch",
    "chmod",
    "chown",
    "chgrp",
    "ln",
    "install",
    "tee",
    "truncate",
    "shred",
    "mkfifo",
    "mknod",
    "dd",
    "copy",
    "move",
    "ren",
    "rename",
    "md",
    "rd",
    "del",
    "erase",
    "new-item",
    "set-content",
    "add-content",
    "remove-item",
    "out-file",
    "apt",
    "apt-get",
    "yum",
    "dnf",
    "pacman",
    "brew",
    "pip",
    "pip3",
    "npm",
    "yarn",
    "pnpm",
    "bun",
    "cargo",
    "gem",
    "go",
    "rustup",
    "winget",
    "choco",
    "scoop",
    "docker",
    "systemctl",
    "service",
    "mount",
    "umount",
    "kill",
    "pkill",
    "killall",
    "reboot",
    "shutdown",
    "halt",
    "poweroff",
    "stop-process",
    "stop-service",
    "useradd",
    "userdel",
    "usermod",
    "groupadd",
    "groupdel",
    "crontab",
    "at",
    "schtasks",
];

const AUTO_READ_ONLY: &[&str] = &[
    "ls",
    "cat",
    "head",
    "tail",
    "wc",
    "grep",
    "egrep",
    "fgrep",
    "which",
    "whereis",
    "file",
    "stat",
    "du",
    "df",
    "pwd",
    "tree",
    "diff",
    "cmp",
    "basename",
    "dirname",
    "realpath",
    "readlink",
    "echo",
    "uname",
    "whoami",
    "hostname",
    "date",
    "md5sum",
    "sha256sum",
    "sha1sum",
    "get-childitem",
    "get-content",
    "get-item",
    "get-location",
    "select-string",
    "test-path",
    "resolve-path",
    "get-command",
    "dir",
    "type",
    "where",
    "where.exe",
    "gci",
    "gc",
    "sls",
];

const AUTO_GIT_READ_ONLY: &[&str] = &[
    "status",
    "log",
    "diff",
    "show",
    "ls-files",
    "ls-tree",
    "cat-file",
    "rev-parse",
    "describe",
    "shortlog",
    "blame",
    "--version",
    "version",
];

/// JavaScript's whitespace (`\s`, `trim`).
pub(super) fn is_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

pub(super) fn trim(s: &str) -> &str {
    s.trim_matches(is_space)
}

/// The words of a command line, as the shell passes them on: quoted text is part of its word.
fn words_of(command: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut word: Option<String> = None;
    let mut rest = command.chars();
    while let Some(ch) = rest.next() {
        if ch == '\'' || ch == '"' {
            let text = rest.as_str();
            let end = text.find(ch).unwrap_or(text.len());
            word.get_or_insert_default().push_str(&text[..end]);
            rest = text[(end + 1).min(text.len())..].chars();
        } else if is_space(ch) || matches!(ch, ';' | '|' | '&') {
            words.extend(word.take());
        } else {
            word.get_or_insert_default().push(ch);
        }
    }
    words.extend(word);
    words
}

/// The commands of a line, not cut where a `;` or a `|` is inside quotes.
pub(super) fn split_outside_quotes(command: &str) -> Vec<String> {
    let mut parts = vec![String::new()];
    let mut quote = None;
    for ch in command.chars() {
        match quote {
            Some(q) if q == ch => quote = None,
            None if ch == '"' || ch == '\'' => quote = Some(ch),
            None if matches!(ch, ';' | '&' | '|' | '\n') => {
                parts.push(String::new());
                continue;
            }
            _ => {}
        }
        if let Some(part) = parts.last_mut() {
            part.push(ch);
        }
    }
    parts
}

/// The name a command word runs: without quotes, folder or Windows extension, in lower case.
pub(super) fn command_name(word: &str) -> String {
    let unquoted = word.replace(['"', '\''], "");
    let base = unquoted.rsplit(['\\', '/']).next().unwrap_or_default();
    let name = base.to_lowercase();
    for ext in [".exe", ".cmd", ".bat", ".ps1", ".com"] {
        if let Some(stem) = name.strip_suffix(ext) {
            return stem.to_string();
        }
    }
    name
}

struct Resolved {
    words: Vec<String>,
    wrappers: Vec<String>,
}

impl Resolved {
    fn name(&self) -> String {
        command_name(self.words.first().map_or("", String::as_str))
    }
}

/// What a segment runs, past variable assignments and wrappers (`sudo -n`, `env X=1`, `nohup`…).
fn resolve(segment: &str) -> Resolved {
    let mut words = words_of(segment);
    let mut wrappers = Vec::new();
    let mut i = 0;
    let mut last_wrapper = None;
    while i < words.len() {
        while i < words.len() && ASSIGNMENT.is_match(&words[i]) {
            i += 1;
        }
        let name = command_name(words.get(i).map_or("", String::as_str));
        let Some(valued) = wrapper_flags(&name) else {
            break;
        };
        // `command -v x` only looks x up.
        if name == "command" && matches!(words.get(i + 1).map(String::as_str), Some("-v" | "-V")) {
            break;
        }
        last_wrapper = Some(i);
        i += 1;
        while i < words.len()
            && (words[i].starts_with('-') || (name == "runas" && words[i].starts_with('/')))
        {
            if valued.contains(&words[i].as_str()) {
                i += 1;
            }
            i += 1;
        }
        if name == "timeout"
            && words
                .get(i)
                .is_some_and(|w| w.starts_with(|c: char| c.is_ascii_digit()))
        {
            i += 1;
        }
        wrappers.push(name);
    }
    // A wrapper with nothing after it (`env`, `time`) is the command itself.
    let start = match last_wrapper {
        Some(at) if i >= words.len() => {
            wrappers.pop();
            at
        }
        _ => i.min(words.len()),
    };
    Resolved {
        words: words.split_off(start),
        wrappers,
    }
}

/// A segment as the command it runs: its bare name, then its arguments.
pub(super) fn normalize_segment(segment: &str) -> String {
    let r = resolve(segment);
    let mut out = r.name();
    for word in r.words.iter().skip(1) {
        out.push(' ');
        out.push_str(word);
    }
    trim(&out).to_string()
}

/// What PowerShell's `-EncodedCommand` hides: UTF-16 text in base64.
fn decode_powershell(text: &str) -> Option<String> {
    use base64::engine::{DecodePaddingMode, GeneralPurpose, GeneralPurposeConfig};
    use base64::Engine;
    // As JavaScript's `atob`, which doesn't look at what the last bits of a short end hold.
    const LENIENT: GeneralPurpose = GeneralPurpose::new(
        &base64::alphabet::STANDARD,
        GeneralPurposeConfig::new()
            .with_decode_allow_trailing_bits(true)
            .with_decode_padding_mode(DecodePaddingMode::Indifferent),
    );
    let bytes = LENIENT.decode(text.trim_end_matches('=')).ok()?;
    let units: Vec<u16> = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|b| u16::from_le_bytes(*b))
        .collect();
    Some(String::from_utf16_lossy(&units)).filter(|t| !t.is_empty())
}

/// Whether a word is PowerShell's `-EncodedCommand`, which it takes cut short too (`-enc`, `-e`).
fn is_encoded_flag(word: &str) -> bool {
    let w = word.to_ascii_lowercase();
    w == "-ec" || (w.len() > 1 && "-encodedcommand".starts_with(&w))
}

/// The command lines a segment hands to something that runs them: another shell (`bash -c "…"`,
/// `cmd /c …`, `powershell -Command …`), `eval`, `Start-Process`, `find -exec`.
fn inner_commands(words: &[String]) -> Vec<String> {
    let name = command_name(words.first().map_or("", String::as_str));
    let rest = words.get(1..).unwrap_or_default();
    let after = |at: Option<usize>| match at {
        Some(at) if at + 1 < rest.len() => vec![rest[at + 1..].join(" ")],
        _ => Vec::new(),
    };
    if SHELLS.contains(&name.as_str()) {
        let at = rest.iter().position(|w| SHELL_FLAG.is_match(w));
        return at
            .and_then(|at| rest.get(at + 1))
            .cloned()
            .into_iter()
            .collect();
    }
    let flag = |names: &[&str]| {
        rest.iter()
            .position(|w| names.iter().any(|n| w.eq_ignore_ascii_case(n)))
    };
    let plain = || {
        let words: Vec<&str> = rest
            .iter()
            .map(String::as_str)
            .filter(|w| !w.starts_with('-') && !w.is_empty())
            .collect();
        vec![words.join(" ")]
    };
    match name.as_str() {
        "cmd" => after(flag(&["/c", "/k"])),
        "eval" | "exec" | "iex" | "invoke-expression" | "start" | "start-process" | "saps" => {
            plain()
        }
        "find" => rest
            .iter()
            .enumerate()
            .filter(|(_, w)| matches!(w.as_str(), "-exec" | "-execdir" | "-ok" | "-okdir"))
            .flat_map(|(i, _)| after(Some(i)))
            .collect(),
        "powershell" | "pwsh" => {
            if let Some(at) = rest.iter().position(|w| is_encoded_flag(w)) {
                return rest
                    .get(at + 1)
                    .and_then(|t| decode_powershell(t))
                    .into_iter()
                    .collect();
            }
            match flag(&["-c", "-command"]) {
                Some(at) => after(Some(at)),
                // Windows PowerShell takes a command by default (pwsh a script file). Which word
                // starts it depends on its flags' values, so every place it could start is checked.
                None if name == "powershell" => rest
                    .iter()
                    .enumerate()
                    .filter(|(_, w)| !w.starts_with('-'))
                    .map(|(i, _)| rest[i..].join(" "))
                    .collect(),
                None => Vec::new(),
            }
        }
        _ => Vec::new(),
    }
}

/// The command lines a segment starts in another shell, past its wrappers.
pub(super) fn commands_inside(segment: &str) -> Vec<String> {
    inner_commands(&resolve(segment).words)
}

/// The words a segment runs, past its wrappers: the program as it was written, then its arguments.
pub(super) fn words_run(segment: &str) -> Vec<String> {
    resolve(segment).words
}

fn segments_of(cmd: &str) -> Vec<String> {
    let outside = SUBSHELL.replace_all(cmd, " ");
    let mut out: Vec<String> = outside
        .split(['\n', ';', '&', '|'])
        .map(trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    out.extend(SUBSHELL.captures_iter(cmd).map(|m| {
        m.get(1)
            .or(m.get(2))
            .map_or(String::new(), |b| b.as_str().to_string())
    }));
    out
}

/// `format D:` or `mkfs…`, as the command itself rather than a word inside another one.
fn formats_disk(words: &[String]) -> bool {
    let name = command_name(words.first().map_or("", String::as_str));
    MKFS.is_match(&name) || (name == "format" && words.iter().skip(1).any(|w| DRIVE.is_match(w)))
}

/// Why a command line is destructive, looking inside the shells it starts too.
fn destructive_reason(cmd: &str, depth: usize) -> Option<&'static str> {
    if let Some((_, reason)) = DESTRUCTIVE.iter().find(|(re, _)| re.is_match(cmd)) {
        return Some(reason);
    }
    for segment in segments_of(cmd) {
        let words = resolve(&segment).words;
        if formats_disk(&words) {
            return Some("filesystem format");
        }
        if depth >= MAX_SHELL_DEPTH {
            continue;
        }
        let inside = inner_commands(&words)
            .iter()
            .find_map(|inner| destructive_reason(inner, depth + 1));
        if inside.is_some() {
            return inside;
        }
    }
    None
}

/// The first command that runs code, the network or with someone else's rights.
fn dangerous_base(segments: &[String]) -> Option<String> {
    segments.iter().find_map(|segment| {
        let r = resolve(segment);
        if let Some(w) = r
            .wrappers
            .iter()
            .find(|w| PRIVILEGE_WRAPPERS.contains(&w.as_str()))
        {
            return Some(w.clone());
        }
        Some(r.name()).filter(|n| DANGEROUS_BASES.contains(&n.as_str()))
    })
}

/// Whether a segment sends its output to a file (`>`, `>>`, but not `2>` nor `>&`).
fn redirects_output(segment: &str) -> bool {
    let chars: Vec<char> = segment.chars().collect();
    chars.iter().enumerate().any(|(i, c)| {
        *c == '>'
            && (i == 0 || !(chars[i - 1].is_ascii_digit() || chars[i - 1] == '>'))
            && chars.get(i + 1) != Some(&'&')
    })
}

fn redirection(segments: &[String]) -> Option<String> {
    segments.iter().find_map(|segment| {
        let norm = segment.replace('\\', "/");
        let found = REDIRECT.captures(&norm)?;
        let target = &found[2];
        if target
            .get(..5)
            .is_some_and(|p| p.eq_ignore_ascii_case("/dev/"))
        {
            return Some("redirect to a device file (/dev/…)".to_string());
        }
        SYSTEM_PATHS
            .iter()
            .any(|p| target.starts_with(p))
            .then(|| format!("redirect overwrites a system path ({target})"))
    })
}

fn in_place_edit(segments: &[String]) -> Option<(Risk, String)> {
    segments.iter().find_map(|segment| {
        let base = resolve(segment).name();
        if (base == "sed" || base == "perl") && IN_PLACE.is_match(segment) {
            return Some(if MASS_EDIT.is_match(segment) {
                (Risk::Destructive, format!("{base} -i mass in-place edit"))
            } else {
                (Risk::Dangerous, format!("{base} -i edits files in place"))
            });
        }
        (base == "awk" && AWK_IN_PLACE.is_match(segment))
            .then(|| (Risk::Dangerous, "awk in-place edit".to_string()))
    })
}

fn outside_paths(cmd: &str, segments: &[String]) -> Vec<(Risk, String)> {
    let mut out = Vec::new();
    if DOTDOT.is_match(cmd) {
        out.push((
            Risk::Dangerous,
            "path traversal with `..` (may escape the workspace)".to_string(),
        ));
    }
    if HOME.is_match(cmd) {
        out.push((
            Risk::Dangerous,
            "references the home directory (outside the workspace)".to_string(),
        ));
    }
    let norm = cmd.replace('\\', "/");
    if SYSTEM_PATHS.iter().any(|p| norm.contains(p))
        && segments.iter().any(|segment| {
            CHANGING_COMMANDS.contains(&resolve(segment).name().as_str())
                || redirects_output(segment)
        })
    {
        out.push((
            Risk::Destructive,
            "writes to a protected system path (/etc, /usr, /var…)".to_string(),
        ));
    }
    out
}

/// What a command can do and why: the worst of what is found in it, the first of those.
pub(crate) fn judge(cmd: &str) -> Judgement {
    let mut found = Judgement {
        risk: Risk::Safe,
        reason: None,
    };
    if trim(cmd).is_empty() {
        return found;
    }
    let segments = segments_of(cmd);
    let mut findings: Vec<(Risk, String)> = Vec::new();
    findings.extend(destructive_reason(cmd, 0).map(|r| (Risk::Destructive, r.to_string())));
    findings.extend(redirection(&segments).map(|r| (Risk::Destructive, r)));
    findings.extend(in_place_edit(&segments));
    findings.extend(outside_paths(cmd, &segments));
    findings.extend(dangerous_base(&segments).map(|b| (Risk::Dangerous, format!("runs {b}"))));
    for (risk, reason) in findings {
        if risk > found.risk {
            found = Judgement {
                risk,
                reason: Some(reason),
            };
        }
    }
    found
}

/// Whether a command destroys something or runs code or the network: what auto mode asks about.
pub(crate) fn runs_code(cmd: &str) -> bool {
    !trim(cmd).is_empty()
        && (destructive_reason(cmd, 0).is_some() || dangerous_base(&segments_of(cmd)).is_some())
}

/// Whether a command only reads, so plainly that it needs no question.
pub(crate) fn only_reads(cmd: &str) -> bool {
    let chars: Vec<char> = cmd.chars().collect();
    let lone_ampersand = |i: usize| {
        chars[i] == '&' && (i == 0 || chars[i - 1] != '&') && chars.get(i + 1) != Some(&'&')
    };
    if trim(cmd).is_empty()
        || cmd.contains(['`', '$', '<', '>', '{', '}', '(', ')', '\n', '\r'])
        || (0..chars.len()).any(lone_ampersand)
    {
        return false;
    }
    READ_ONLY_SPLIT.split(cmd).map(trim).all(|segment| {
        // Words as the shell passes them on, so a flag can't hide behind quotes or a backslash.
        let words = words_of(segment);
        let Some(first) = words.first() else {
            return false;
        };
        if ASSIGNMENT.is_match(first)
            || words
                .iter()
                .any(|w| UNSAFE_FLAG.is_match(&w.replace('\\', "")))
        {
            return false;
        }
        let name = first.to_lowercase();
        let base = name.rsplit(['\\', '/']).next().unwrap_or_default();
        if base == "git" || base == "git.exe" {
            return words
                .get(1)
                .is_some_and(|w| AUTO_GIT_READ_ONLY.contains(&w.as_str()));
        }
        AUTO_READ_ONLY.contains(&base)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Case {
        command: String,
        risk: String,
        reason: Option<String>,
        runs_code: bool,
        only_reads: bool,
    }

    #[derive(Deserialize)]
    struct Cases {
        commands: Vec<Case>,
    }

    /// The same file `src/lib/__tests__/commandSafetyParity.test.ts` holds the interface to.
    #[test]
    fn judges_every_command_as_the_interface_does() {
        let cases: Cases = serde_json::from_str(include_str!(
            "../../../src/lib/__tests__/fixtures/commandSafety.json"
        ))
        .unwrap();
        assert!(cases.commands.len() > 100);
        for c in cases.commands {
            let j = judge(&c.command);
            assert_eq!(
                (
                    j.risk.as_str(),
                    j.reason,
                    runs_code(&c.command),
                    only_reads(&c.command)
                ),
                (c.risk.as_str(), c.reason, c.runs_code, c.only_reads),
                "{:?}",
                c.command
            );
        }
    }

    #[test]
    fn survives_text_that_is_no_command() {
        for odd in [
            "", " ", "'", "\"abc", "&&&", "$(", "`", ">", "ñ\\", "\u{feff}", "env", "sudo -u",
        ] {
            judge(odd);
            only_reads(odd);
            runs_code(odd);
            normalize_segment(odd);
            commands_inside(odd);
        }
    }
}
