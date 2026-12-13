//! The last word on a command before it runs.
//!
//! An agent's command needs a permit: `agent_command_permit` gives one, for that exact text and one
//! run, after checking here what the interface says lets it through (its mode, an "always allow"
//! rule or the user's answer) against the user's `deny` and `ask` rules, read from the settings
//! files, and against what the command does (`command_safety`). When the interface is wrong the
//! answer is "ask", and the user gets the question they would have missed. `check` then runs
//! nothing without a permit, nor what a `deny` rule forbids, whoever allowed it.
//!
//! The agents with a CLI of their own run their commands themselves: they ask the same permit when
//! they ask at all, and `denial` through the hooks and rules Nyxs starts them with.

use std::collections::HashMap;
use std::io::ErrorKind;
use std::path::Path;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use regex::Regex;
use serde::{Deserialize, Serialize};

use super::command_safety::{
    commands_inside, is_space, judge, normalize_segment, only_reads, runs_code,
    split_outside_quotes, trim, Risk,
};
use super::command_scripts::scripts_of;
use super::{skills::main_checkout, vfs};

/// Who a command is from. One that doesn't say is taken for the agent's: a caller that forgets
/// must not open the door.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CommandOrigin {
    /// The app's own (a formatter, a hook the user set up, the preview's server): the rules are
    /// about the agent.
    app: bool,
    /// The folder whose settings the agent works under.
    workspace: Option<String>,
    /// How the interface judged it, to find out where the two differ.
    judged: Option<Judged>,
}

#[cfg(test)]
impl CommandOrigin {
    pub(crate) fn app() -> Self {
        CommandOrigin {
            app: true,
            ..Default::default()
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Judged {
    risk: String,
    runs_code: bool,
    only_reads: bool,
}

/// How long a remote folder's rules are used without reading them again: each read is a trip.
const REMOTE_TTL: Duration = Duration::from_secs(10);
const MAX_SHELL_DEPTH: usize = 3;

/// A settings file's rules that hold commands back.
#[derive(Debug, Default, Clone, PartialEq)]
struct Rules {
    deny: Vec<String>,
    ask: Vec<String>,
}

struct Read {
    at: Instant,
    rules: Rules,
}

static READ: LazyLock<Mutex<HashMap<String, Read>>> = LazyLock::new(Default::default);

/// The rules of one settings file. A file that can't be read or parsed (half written,
/// a comma too many) keeps the rules last read from it: they don't stop counting for that.
fn rules_in(path: &str) -> Rules {
    let mut known = READ.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(read) = known.get(path) {
        if crate::remote::is_remote(path) && read.at.elapsed() < REMOTE_TTL {
            return read.rules.clone();
        }
    }
    // Read without the lock: a remote machine may take a while to answer.
    drop(known);
    let read = match vfs::read_to_string(path) {
        Ok(text) => parse_rules(&text),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Rules::default()),
        Err(e) => Err(e.to_string()),
    };
    known = READ.lock().unwrap_or_else(|e| e.into_inner());
    match read {
        Ok(rules) => {
            let at = Instant::now();
            let now = rules.clone();
            known.insert(path.to_string(), Read { at, rules });
            now
        }
        Err(e) => {
            log::warn!("command rules: couldn't read {path}: {e}");
            known.get(path).map(|r| r.rules.clone()).unwrap_or_default()
        }
    }
}

fn parse_rules(text: &str) -> Result<Rules, String> {
    let text = text.trim_start_matches('\u{feff}');
    if text.trim().is_empty() {
        return Ok(Rules::default());
    }
    let settings: serde_json::Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
    let list = |name: &str| {
        settings["permissions"][name]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|r| r.as_str().map(str::to_string))
            .collect()
    };
    Ok(Rules {
        deny: list("deny"),
        ask: list("ask"),
    })
}

/// The rules that cover a command run for `workspace` from `cwd`, of every file that has any.
fn rules_for(workspace: Option<&str>, cwd: Option<&str>) -> Rules {
    let folders: Vec<&str> = workspace.into_iter().chain(cwd).collect();
    let mut all = Rules::default();
    for file in settings_files(&folders) {
        let rules = rules_in(&file);
        all.deny.extend(rules.deny);
        all.ask.extend(rules.ask);
    }
    all
}

/// Every settings file whose rules cover a command: the user's, and its folders' shared and local
/// ones. A worktree doesn't have the local ones (git ignores them): its main checkout does.
fn settings_files(folders: &[&str]) -> Vec<String> {
    let mut files = Vec::new();
    if let Ok(home) = super::home_dir() {
        files.push(
            home.join(".nyxs")
                .join("settings.json")
                .to_string_lossy()
                .to_string(),
        );
    }
    for folder in folders.iter().filter(|f| !f.is_empty()) {
        let main = main_checkout(Path::new(folder)).map(|p| p.to_string_lossy().to_string());
        for dir in std::iter::once(folder.to_string()).chain(main) {
            let nyxs = vfs::join(&dir, ".nyxs");
            for name in ["settings.json", "settings.local.json"] {
                let file = vfs::join(&nyxs, name);
                if !files.contains(&file) {
                    files.push(file);
                }
            }
        }
    }
    files
}

/// What a rule says about commands: `Bash(npm run:*)` is `Some("npm run:*")`, and one that covers
/// them all (`Bash`, `*`) is `Some("")`. None for a rule about another tool.
fn bash_rule(rule: &str) -> Option<&str> {
    let rule = trim(rule);
    let (tool, content) = match rule.find('(') {
        Some(at) if at > 0 && rule.ends_with(')') && !rule[at..].contains(['\n', '\r']) => {
            (trim(&rule[..at]), &rule[at + 1..rule.len() - 1])
        }
        _ => (rule, ""),
    };
    let covers = tool == "*"
        || tool == "Bash"
        || (tool.len() > 1
            && tool
                .strip_suffix('*')
                .is_some_and(|prefix| "Bash".starts_with(prefix)));
    covers.then_some(content)
}

fn content_matches(pattern: &str, command: &str) -> bool {
    if let Some(prefix) = pattern.strip_suffix(":*") {
        return command
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with(is_space));
    }
    match pattern.strip_suffix('*') {
        Some(prefix) => command.starts_with(prefix),
        None => command == pattern,
    }
}

static SPLIT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[;&|\n`]|\$\(|\{\s").expect("a valid pattern"));
/// Words that come before a command without being one: `then curl x`, `! curl x`.
static KEYWORDS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:(?:!|if|then|elif|else|while|until|do)\s+)+").expect("a valid pattern")
});

/// The variables a command line gives a value itself: `x=curl`, `$x = 'curl'`.
static ASSIGNED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"(?:^|[\s;&|(])\$?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s;&|'"]+))"#,
    )
    .expect("a valid pattern")
});
static VARIABLE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?|%([A-Za-z_][A-Za-z0-9_]*)%")
        .expect("a valid pattern")
});

/// A command line with those variables written out (`x=curl; $x y` is `x=curl; curl y`).
fn with_variables(command: &str) -> String {
    let group = |m: &regex::Captures, from: usize, to: usize| {
        (from..=to)
            .find_map(|i| m.get(i))
            .map_or(String::new(), |g| g.as_str().to_string())
    };
    let values: HashMap<String, String> = ASSIGNED
        .captures_iter(command)
        .map(|m| (m[1].to_string(), group(&m, 2, 4)))
        .collect();
    if values.is_empty() {
        return command.to_string();
    }
    VARIABLE
        .replace_all(command, |m: &regex::Captures| {
            values
                .get(&group(m, 1, 2))
                .cloned()
                .unwrap_or_else(|| m[0].to_string())
        })
        .into_owned()
}

/// A command can be written to have endless forms; past these it is compared with those so far.
const MAX_FORMS: usize = 2000;

/// Every form of a command line a rule is compared with: whole, each of the commands in it, what
/// each really runs (`sudo -n /usr/bin/curl x` is `curl x`), those it gives to something that runs
/// them (`bash -c "curl x"`), and the same without escapes (`c\url`) and with its own variables
/// written out.
#[derive(Default)]
struct Forms {
    all: Vec<String>,
    /// Each command in them as it was written, to find the scripts they run.
    segments: Vec<String>,
}

impl Forms {
    fn of(command: &str) -> Self {
        let mut forms = Forms::default();
        forms.add(command, 0);
        forms
    }

    fn add(&mut self, command: &str, depth: usize) {
        if self.all.len() >= MAX_FORMS {
            return;
        }
        self.all.push(trim(command).to_string());
        self.segments.extend(split_outside_quotes(command));
        for piece in SPLIT.split(command) {
            let piece = piece.trim_matches(|c| is_space(c) || matches!(c, '(' | ')' | '{' | '}'));
            let segment = KEYWORDS.replace(piece, "");
            if segment.is_empty() {
                continue;
            }
            self.all.push(segment.to_string());
            self.all.push(normalize_segment(&segment));
            self.segments.push(segment.to_string());
            if depth < MAX_SHELL_DEPTH {
                for inner in commands_inside(&segment) {
                    self.add(&inner, depth + 1);
                }
            }
        }
        if depth < MAX_SHELL_DEPTH {
            let written = with_variables(command);
            if written != command {
                self.add(&written, depth + 1);
            }
            let bare = command.replace(['\\', '^', '`'], "");
            if bare != command {
                self.add(&bare, depth + 1);
            }
        }
    }
}

/// The first of `rules` that covers a command, as the rules that hold one back do.
fn held_by<'a>(command: &str, rules: &'a [String]) -> Option<&'a str> {
    let about_commands: Vec<(&str, &str)> = rules
        .iter()
        .filter_map(|r| bash_rule(r).map(|content| (r.as_str(), content)))
        .collect();
    if about_commands.is_empty() {
        return None;
    }
    let forms = Forms::of(command);
    about_commands
        .into_iter()
        .find(|(_, content)| {
            content.is_empty() || forms.all.iter().any(|f| content_matches(content, f))
        })
        .map(|(rule, _)| rule)
}

/// The same, looking inside the scripts the command starts too: the rule, and the script it was
/// found in.
fn held_inside<'a>(
    command: &str,
    rules: &'a [String],
    cwd: &str,
    depth: usize,
) -> Option<(&'a str, Option<String>)> {
    if let Some(rule) = held_by(command, rules) {
        return Some((rule, None));
    }
    if depth >= MAX_SHELL_DEPTH || cwd.is_empty() || !rules.iter().any(|r| bash_rule(r).is_some()) {
        return None;
    }
    scripts_of(&Forms::of(command).segments, cwd)
        .into_iter()
        .find_map(|script| {
            let (rule, inner) = held_inside(&script.commands, rules, cwd, depth + 1)?;
            Some((rule, inner.or(Some(script.name))))
        })
}

/// Why a `deny` rule of the user's keeps a command from running, as the agent is told. None when
/// none does.
fn denial(command: &str, workspace: Option<&str>, cwd: Option<&str>) -> Option<String> {
    let rules = rules_for(workspace, cwd);
    let from = cwd.or(workspace).unwrap_or_default();
    let (rule, script) = held_inside(command, &rules.deny, from, 0)?;
    let what = script.map_or("this command".to_string(), |s| {
        format!("a command in {s}, which this one runs")
    });
    Some(format!(
        "Not run: the user's settings forbid {what} (deny rule \"{rule}\"). Don't look for another way to run it; tell the user if the task needs it."
    ))
}

/// How an agent's command is let through, as the interface says.
#[derive(Debug, Deserialize)]
#[serde(tag = "by", rename_all = "camelCase")]
pub enum LetThrough {
    /// The chat's permission mode allows it without asking.
    Mode { mode: String },
    /// An "always allow" rule of the user's.
    Rule { rule: String },
    /// The user, on the permission card.
    User,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "answer", rename_all = "camelCase")]
pub enum PermitAnswer {
    Granted,
    /// The user has to be asked first.
    Ask,
    Denied {
        message: String,
    },
}

/// The command is about to run when its permit is given: one not used by then was for an agent
/// that runs its own commands. The project's snapshot for "Revert" is taken in between, and the
/// first one of a big folder takes minutes.
const PERMIT_TTL: Duration = Duration::from_secs(10 * 60);

static PERMITS: LazyLock<Mutex<HashMap<String, Vec<Instant>>>> = LazyLock::new(Default::default);

fn give_permit(command: &str) {
    let mut permits = PERMITS.lock().unwrap_or_else(|e| e.into_inner());
    permits.retain(|_, given| {
        given.retain(|at| at.elapsed() < PERMIT_TTL);
        !given.is_empty()
    });
    permits
        .entry(command.to_string())
        .or_default()
        .push(Instant::now());
}

fn use_permit(command: &str) -> bool {
    let mut permits = PERMITS.lock().unwrap_or_else(|e| e.into_inner());
    let Some(given) = permits.get_mut(command) else {
        return false;
    };
    given.retain(|at| at.elapsed() < PERMIT_TTL);
    given.pop().is_some()
}

/// The settings files decide what is allowed: the agent changing them asks in every mode.
fn touches_settings(command: &str) -> bool {
    static SETTINGS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?is)\.nyxs.*settings(\.local)?\.json|settings(\.local)?\.json.*\.nyxs")
            .expect("a valid pattern")
    });
    SETTINGS.is_match(command)
}

/// Whether an "always allow" rule covers a command: as it was written, and with nothing chained
/// after the part the rule names.
fn rule_allows(rule: &str, command: &str) -> bool {
    static CHAINING: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"[;&|`<>\r\n]|\$\(").expect("a valid pattern"));
    let Some(content) = bash_rule(rule) else {
        return false;
    };
    let command = trim(command);
    if content.is_empty() {
        return true;
    }
    if !content_matches(content, command) {
        return false;
    }
    let prefix = content
        .strip_suffix(":*")
        .or_else(|| content.strip_suffix('*'));
    prefix.is_none_or(|p| !CHAINING.is_match(&command[p.len()..]))
}

/// Whether the user has to be asked, whatever the interface says. The same decision as
/// `checkPermission`'s for a command.
fn must_ask(command: &str, ask: &[String], how: &LetThrough) -> bool {
    if matches!(how, LetThrough::User) {
        return false;
    }
    if touches_settings(command) {
        return true;
    }
    if matches!(how, LetThrough::Mode { mode } if mode == "skip") {
        return false;
    }
    if judge(command).risk == Risk::Destructive || held_by(command, ask).is_some() {
        return true;
    }
    match how {
        LetThrough::Rule { rule } => !rule_allows(rule, command),
        LetThrough::Mode { mode } => match mode.as_str() {
            "auto" => runs_code(command),
            "acceptEdits" | "plan" => !only_reads(command),
            _ => true,
        },
        LetThrough::User => false,
    }
}

/// Asks to run a command, or to let an agent that runs its own do it.
#[tauri::command(async)]
pub fn agent_command_permit(
    command: String,
    workspace: Option<String>,
    how: LetThrough,
) -> PermitAnswer {
    if let Some(message) = denial(&command, workspace.as_deref(), None) {
        return PermitAnswer::Denied { message };
    }
    let rules = rules_for(workspace.as_deref(), None);
    if must_ask(&command, &rules.ask, &how) {
        return PermitAnswer::Ask;
    }
    give_permit(&command);
    PermitAnswer::Granted
}

/// Why the user's rules forbid a command, for an agent that runs its own without asking.
#[tauri::command(async)]
pub fn agent_command_denied(
    command: String,
    workspace: Option<String>,
    cwd: Option<String>,
) -> Option<String> {
    denial(&command, workspace.as_deref(), cwd.as_deref())
}

/// The first argument that makes Nyxs' executable the check Codex CLI runs before each command.
pub const COMMAND_CHECK_FLAG: &str = "--nyxs-command-check";

/// What Codex gives the hook on its input: the tool call about to run.
#[derive(Deserialize)]
struct HookInput {
    cwd: Option<String>,
    tool_input: HookTool,
}

#[derive(Deserialize)]
struct HookTool {
    command: Option<String>,
}

/// The command line that runs the check for `workspace`, for Codex to start as a hook.
#[tauri::command]
pub fn agent_command_check_line(workspace: String) -> Option<String> {
    let exe = std::env::current_exe().ok()?.to_string_lossy().to_string();
    // Neither can be in a Windows path, and elsewhere they would end the quotes early.
    if [&exe, &workspace]
        .iter()
        .any(|p| p.contains(['"', '$', '`']))
    {
        return None;
    }
    // Codex runs its hooks in PowerShell on Windows, where a quoted program needs the `&`.
    let call = if cfg!(windows) { "& " } else { "" };
    Some(format!(
        r#"{call}"{exe}" {COMMAND_CHECK_FLAG} "{workspace}""#
    ))
}

fn hook_answer(input: &str, workspace: Option<&str>) -> String {
    let denied = match serde_json::from_str::<HookInput>(input) {
        Ok(HookInput {
            cwd,
            tool_input: HookTool {
                command: Some(command),
            },
        }) => denial(&command, workspace, cwd.as_deref()),
        // Codex lets a command through when its hook fails: what can't be read is refused.
        _ => Some("Not run: Nyxs couldn't check this command against the user's rules.".into()),
    };
    denied.map_or(String::new(), |reason| {
        serde_json::json!({ "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": reason,
        }})
        .to_string()
    })
}

/// `--nyxs-command-check <workspace>`: reads a tool call and answers whether it may run.
pub fn command_check_main(workspace: &str) -> i32 {
    use std::io::{Read as _, Write as _};
    let mut input = String::new();
    let _ = std::io::stdin().read_to_string(&mut input);
    let answer = hook_answer(&input, Some(workspace).filter(|w| !w.is_empty()));
    let mut out = std::io::stdout();
    let _ = out.write_all(answer.as_bytes());
    let _ = out.flush();
    0
}

/// Whether a command may run here. `Err` is what the agent is told when it may not.
pub(super) fn check(
    command: &str,
    cwd: Option<&str>,
    origin: Option<&CommandOrigin>,
) -> Result<(), String> {
    if origin.is_some_and(|o| o.app) {
        return Ok(());
    }
    if let Some(judged) = origin.and_then(|o| o.judged.as_ref()) {
        compare(command, judged);
    }
    // Used up even if it isn't enough: a permit is for one try.
    let permitted = use_permit(command);
    let workspace = origin.and_then(|o| o.workspace.as_deref());
    if let Some(message) = denial(command, workspace, cwd) {
        return Err(message);
    }
    if !permitted {
        log::warn!("command rules: a command came to run without a permit");
        return Err("Not run: nobody allowed this command.".into());
    }
    Ok(())
}

/// Logs where the interface and this judge a command differently, without the command: logs are
/// shared in reports.
fn compare(command: &str, judged: &Judged) {
    let ours = judge(command);
    let (code, reads) = (runs_code(command), only_reads(command));
    if ours.risk.as_str() != judged.risk || code != judged.runs_code || reads != judged.only_reads {
        log::warn!(
            "command safety: judged differently: interface {}/{}/{}, backend {}/{code}/{reads}",
            judged.risk,
            judged.runs_code,
            judged.only_reads,
            ours.risk.as_str()
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Deserialize)]
    struct RuleCase {
        deny: Vec<String>,
        command: String,
        denied: bool,
    }

    #[derive(Deserialize)]
    struct Cases {
        rules: Vec<RuleCase>,
    }

    /// The same file `src/lib/__tests__/commandSafetyParity.test.ts` holds the interface to.
    #[test]
    fn holds_back_what_the_interface_does() {
        let cases: Cases = serde_json::from_str(include_str!(
            "../../../src/lib/__tests__/fixtures/commandSafety.json"
        ))
        .unwrap();
        assert!(cases.rules.len() > 30);
        for c in cases.rules {
            assert_eq!(
                held_by(&c.command, &c.deny).is_some(),
                c.denied,
                "{:?} with {:?}",
                c.command,
                c.deny
            );
        }
    }

    struct Project(std::path::PathBuf);

    impl Project {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("nyxs-gate-{name}-{}", std::process::id()));
            std::fs::create_dir_all(dir.join(".nyxs")).unwrap();
            Project(dir)
        }

        fn save(&self, file: &str, text: &str) {
            std::fs::write(self.0.join(".nyxs").join(file), text).unwrap();
        }

        fn path(&self) -> &str {
            self.0.to_str().unwrap()
        }
    }

    impl Drop for Project {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    const DENY_PUBLISH: &str = r#"{"permissions":{"deny":["Bash(nyxs-publish:*)"]}}"#;

    fn agent(workspace: &str) -> CommandOrigin {
        CommandOrigin {
            workspace: Some(workspace.to_string()),
            ..Default::default()
        }
    }

    fn by_mode(mode: &str) -> LetThrough {
        LetThrough::Mode { mode: mode.into() }
    }

    fn denied(command: &str, folder: &str) -> Option<String> {
        denial(command, Some(folder), None)
    }

    fn permit(command: &str, folder: &str, how: LetThrough) -> PermitAnswer {
        agent_command_permit(command.into(), Some(folder.into()), how)
    }

    #[test]
    fn a_deny_rule_stops_the_agent_whoever_allowed_it_and_not_the_app() {
        let p = Project::new("project");
        p.save("settings.local.json", DENY_PUBLISH);
        let command = "cd x && nyxs-publish --now";
        for how in [LetThrough::User, by_mode("skip")] {
            let PermitAnswer::Denied { message } = permit(command, p.path(), how) else {
                panic!("let through");
            };
            assert!(message.contains("Bash(nyxs-publish:*)"), "{message}");
        }
        assert!(check(command, None, Some(&agent(p.path()))).is_err());
        assert!(check("nyxs-publish", Some(p.path()), Some(&CommandOrigin::app())).is_ok());
    }

    #[test]
    fn rules_still_count_while_their_file_cannot_be_read() {
        let p = Project::new("broken");
        p.save("settings.json", DENY_PUBLISH);
        assert!(denied("nyxs-publish", p.path()).is_some());
        p.save("settings.json", "{ \"permissions\": ");
        assert!(denied("nyxs-publish", p.path()).is_some());
        p.save("settings.json", "{}");
        assert!(denied("nyxs-publish", p.path()).is_none());
    }

    #[test]
    fn a_worktree_follows_its_main_checkouts_local_rules() {
        let p = Project::new("main");
        p.save("settings.local.json", DENY_PUBLISH);
        let git = p.0.join(".git").join("worktrees").join("w");
        std::fs::create_dir_all(&git).unwrap();
        let tree = Project::new("tree");
        std::fs::write(
            tree.0.join(".git"),
            format!("gitdir: {}\n", git.to_string_lossy()),
        )
        .unwrap();
        assert!(denied("nyxs-publish", tree.path()).is_some());
    }

    #[test]
    fn looks_inside_the_scripts_a_command_starts() {
        let p = Project::new("scripts");
        p.save("settings.json", DENY_PUBLISH);
        let write = |name: &str, text: &str| std::fs::write(p.0.join(name), text).unwrap();
        write("go.sh", "#!/bin/sh\n# nyxs-publish\necho hi\n");
        write("bad.sh", "echo hi\nnyxs-publish --now\n");
        write("outer.sh", "./bad.sh\n");
        write(
            "bad.py",
            "import subprocess\nsubprocess.run(['nyxs-publish', x])\n",
        );
        write("says.py", "print('nyxs-publish x')\n");
        write(
            "package.json",
            r#"{"scripts":{"build":"tsc","postbuild":"nyxs-publish","test":"vitest"}}"#,
        );
        std::fs::create_dir_all(p.0.join("sub")).unwrap();
        write("sub/deep.ps1", "nyxs-publish\n");
        for bad in [
            "bash bad.sh",
            "./bad.sh",
            "echo a && bash ./outer.sh",
            "python bad.py",
            "npm run build",
            "yarn build",
            "cd sub && ./deep.ps1",
            "powershell -File sub/deep.ps1",
            "python -c \"import os; os.system('nyxs-publish')\"",
        ] {
            assert!(denied(bad, p.path()).is_some(), "{bad}");
        }
        for fine in [
            "bash go.sh",
            "python says.py",
            "npm test",
            "npm run nothing",
            "cat bad.sh",
            "bash missing.sh",
        ] {
            assert!(denied(fine, p.path()).is_none(), "{fine}");
        }
        let said = denied("bash outer.sh", p.path()).unwrap();
        assert!(said.contains("bad.sh"), "{said}");
    }

    #[test]
    fn asks_when_the_interface_should_have() {
        let p = Project::new("ask");
        p.save(
            "settings.json",
            r#"{"permissions":{"ask":["Bash(nyxs-deploy:*)"]}}"#,
        );
        let answer = |command: &str, how| permit(command, p.path(), how);
        let rule = |rule: &str| LetThrough::Rule { rule: rule.into() };
        let asks = |command: &str, how| {
            assert_eq!(answer(command, how), PermitAnswer::Ask, "{command}");
        };
        asks("nyxs-deploy", by_mode("auto"));
        asks("rm -rf x", by_mode("auto"));
        asks("node x.js", by_mode("auto"));
        asks("ls", by_mode("ask"));
        asks("npm test", by_mode("acceptEdits"));
        asks("ls", by_mode("no such mode"));
        asks("npm run a && curl x", rule("Bash(npm run:*)"));
        asks("rm -rf x", rule("Bash(rm:*)"));
        asks("npm test", rule("Read"));
        asks("echo {} > .nyxs/settings.json", by_mode("skip"));
        let granted = |command: &str, how| {
            assert_eq!(answer(command, how), PermitAnswer::Granted, "{command}");
        };
        granted("npm test", by_mode("auto"));
        granted("ls", by_mode("plan"));
        granted("rm -rf x", by_mode("skip"));
        granted("npm run a", rule("Bash(npm run:*)"));
        granted("rm -rf x", LetThrough::User);
    }

    #[test]
    fn a_permit_is_for_one_run_of_that_very_command() {
        let p = Project::new("permit");
        let run = |command: &str| check(command, None, Some(&agent(p.path())));
        assert!(run("echo permit-test").is_err());
        permit("echo permit-test", p.path(), LetThrough::User);
        assert!(run("echo permit-test; rm x").is_err());
        assert!(run("echo permit-test").is_ok());
        assert!(run("echo permit-test").is_err());
    }

    #[test]
    fn codex_is_told_no_when_a_rule_forbids_it_or_it_cannot_be_checked() {
        let p = Project::new("codex");
        p.save("settings.json", DENY_PUBLISH);
        let call = |command: &str| {
            serde_json::json!({ "tool_name": "Bash", "cwd": p.path(), "tool_input": { "command": command } })
                .to_string()
        };
        assert_eq!(hook_answer(&call("echo hi"), None), "");
        assert!(hook_answer(&call("nyxs-publish"), None).contains(r#""permissionDecision":"deny""#));
        assert!(hook_answer("{}", None).contains("deny"));
    }

    #[test]
    fn what_a_rule_forbids_never_starts() {
        let p = Project::new("run");
        let run = |command: &str, origin: Option<CommandOrigin>| {
            tauri::async_runtime::block_on(crate::agent::agent_run(
                command.into(),
                Some(p.path().into()),
                Some(60_000),
                // With variables of its own it runs in a shell apart from the other tests'.
                Some(Default::default()),
                None,
                None,
                None,
                None,
                None,
                None,
                origin,
            ))
        };
        let made = || p.0.join("made").exists();
        assert!(run("mkdir made", Some(agent(p.path()))).is_err());
        // One that doesn't say who it is from is the agent's.
        assert!(run("mkdir made", None).is_err());
        assert!(!made());
        permit("mkdir made", p.path(), LetThrough::User);
        p.save(
            "settings.json",
            r#"{"permissions":{"deny":["Bash(mkdir:*)"]}}"#,
        );
        assert!(run("mkdir made", Some(agent(p.path()))).is_err());
        assert!(!made());
        p.save("settings.json", "{}");
        permit("mkdir made", p.path(), LetThrough::User);
        assert!(run("mkdir made", Some(agent(p.path()))).is_ok());
        assert!(made());
    }
}
